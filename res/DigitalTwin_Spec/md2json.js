#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SPEC_DIR = __dirname;
const CHAPTERS_DIR = path.join(SPEC_DIR, 'Chapters');

/**
 * Убирает обрамляющие бэктики и лишнюю Markdown-разметку из текста.
 * @param {string} text
 * @returns {string}
 */
function cleanText(text) {
    return (text ?? '')
        .replace(/<br\s*\/?>/gi, ', ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Разбивает строку Markdown-таблицы на ячейки.
 * @param {string} line
 * @returns {string[]}
 */
function splitTableRow(line) {
    const trimmed = line.trim();
    const inner = trimmed.slice(trimmed.startsWith('|') ? 1 : 0, trimmed.endsWith('|') ? -1 : undefined);
    return inner.split('|').map(cell => cell.trim());
}

/**
 * Проверяет, является ли строка разделителем заголовка Markdown-таблицы.
 * @param {string} line
 * @returns {boolean}
 */
function isSeparatorRow(line) {
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every(c => /^:?-{2,}:?$/.test(c));
}

/**
 * Парсит все Markdown-таблицы файла с привязкой к последнему заголовку и префиксу топика.
 * @param {string} content
 * @returns {Array<{ heading: string, subheading: string, prefix: string | null, headers: string[], rows: string[][] }>}
 */
function extractTables(content) {
    const lines = content.split(/\r?\n/);
    const tables = [];
    let heading = '';
    let subheading = '';
    let prefix = null;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        const h2 = line.match(/^##\s+(.+?)(?:\s+\{#[^}]+\})?\s*$/);
        if (h2) {
            heading = cleanText(h2[1]);
            subheading = '';
            continue;
        }
        const h3 = line.match(/^###\s+(.+?)(?:\s+\{#[^}]+\})?\s*$/);
        if (h3) {
            subheading = cleanText(h3[1]);
            continue;
        }

        const prefixMatch = line.match(/>\s*\*\*Префикс топика:\*\*\s*`([^`]+)`/);
        if (prefixMatch) {
            prefix = prefixMatch[1].trim();
            continue;
        }

        if (line.trim().startsWith('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
            const headers = splitTableRow(line).map(h => cleanText(h));
            const rows = [];
            i += 2;
            while (i < lines.length && lines[i].trim().startsWith('|')) {
                rows.push(splitTableRow(lines[i]));
                i++;
            }
            i--;
            tables.push({ heading, subheading, prefix, headers, rows });
        }
    }

    return tables;
}

/**
 * Парсит метаданные секции document из index.md.
 * @param {string} indexPath
 * @returns {object}
 */
function parseIndexMetadata(indexPath) {
    const content = fs.readFileSync(indexPath, 'utf8');
    const extractField = label => {
        const re = new RegExp(`<b>${label}:?<\\/b>\\s*([^<\\r\\n]+)`, 'i');
        const m = content.match(re);
        return m ? m[1].trim() : null;
    };

    const companyRaw = content.match(/<b>Компания:\s*([^<\r\n]+)<\/b>/i);
    const titleMatch = content.match(/^#\s+(.+?)\s*$/m);

    let description = null;
    if (titleMatch) {
        const afterTitle = content.slice(titleMatch.index + titleMatch[0].length);
        const para = afterTitle.split(/\r?\n\r?\n/).map(p => p.trim()).find(p => p && !p.startsWith('#'));
        if (para) description = cleanText(para);
    }

    return {
        title: titleMatch ? cleanText(titleMatch[1]) : null,
        description,
        company: companyRaw ? companyRaw[1].trim() : null,
        project: extractField('Проект'),
        revision: extractField('Ревизия'),
        version: extractField('Версия'),
        date: extractField('Дата'),
    };
}

/**
 * Преобразует строковое представление значения из таблицы конфигурации в типизированное (number/boolean/string).
 * @param {string} raw
 * @returns {string | number | boolean}
 */
function parseScalarValue(raw) {
    const cleaned = cleanText(raw);
    if (cleaned === 'true') return true;
    if (cleaned === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
    return cleaned;
}

/**
 * Записывает конечное значение и описание в соответствующие деревья mqtt и descriptions.
 * @param {object} mqttRoot
 * @param {object} descRoot
 * @param {string[]} segments
 * @param {any} mqttValue
 * @param {any} descValue
 */
function setTreeValue(mqttRoot, descRoot, segments, mqttValue, descValue) {
    let mNode = mqttRoot;
    let dNode = descRoot;
    for (let i = 0; i < segments.length - 1; i++) {
        const seg = segments[i];
        if (!mNode[seg] || typeof mNode[seg] !== 'object' || Array.isArray(mNode[seg])) {
            mNode[seg] = {};
        }
        if (!dNode[seg] || typeof dNode[seg] !== 'object' || Array.isArray(dNode[seg])) {
            dNode[seg] = {};
        }
        mNode = mNode[seg];
        dNode = dNode[seg];
    }
    const leaf = segments[segments.length - 1];
    mNode[leaf] = mqttValue;
    dNode[leaf] = descValue;
}

/**
 * Парсит 01__Конфигурация.md: возвращает дерево Config (для mqtt и descriptions) и состав оборудования.
 * @param {string} configMdPath
 */
function parseActualConfig(configMdPath) {
    const content = fs.readFileSync(configMdPath, 'utf8');
    const tables = extractTables(content);

    const configMqtt = {};
    const configDesc = {};
    const hw = {
        machineId: 'Machine-1',
        busIds: [],
        psuIds: [],
        upsIds: [],
        ioIds: [],
        sections: [],
    };

    const putConfig = (segments, val) => {
        if (Array.isArray(val)) {
            setTreeValue(configMqtt, configDesc, segments, val, val.map(() => ''));
        } else {
            setTreeValue(configMqtt, configDesc, segments, [val], ['']);
        }
    };

    for (const table of tables) {
        const h = table.heading;
        const sub = table.subheading;

        if (h.startsWith('1. Глобальная конфигурация')) {
            for (const row of table.rows) {
                const key = cleanText(row[0]);
                const val = parseScalarValue(row[1]);
                if (key === 'ID') hw.machineId = String(val);
                putConfig(['Global', key], val);
            }
        } else if (h.startsWith('2. Параметры фонового мониторинга')) {
            for (const row of table.rows) {
                putConfig(['Monitoring', cleanText(row[0])], parseScalarValue(row[1]));
            }
        } else if (h.startsWith('3. Освещение')) {
            for (const row of table.rows) {
                putConfig(['Light', 'Channels', cleanText(row[0])], parseScalarValue(row[1]));
            }
        } else if (h.startsWith('4. Подсистема электропитания')) {
            if (sub.startsWith('4.1.')) {
                for (const row of table.rows) {
                    putConfig(['Power', 'Mains', cleanText(row[0])], parseScalarValue(row[1]));
                }
            } else if (sub.startsWith('4.2.')) {
                for (const row of table.rows) {
                    const id = cleanText(row[0]);
                    hw.busIds.push(id);
                    putConfig(['Power', 'Bus', id, 'ID'], id);
                    putConfig(['Power', 'Bus', id, 'Voltage'], parseScalarValue(row[1]));
                    putConfig(['Power', 'Bus', id, 'PSU'], cleanText(row[2]));
                    const upsRaw = cleanText(row[3]);
                    const upsList = upsRaw === '—' || !upsRaw ? [] : upsRaw.split(',').map(s => s.trim()).filter(Boolean);
                    putConfig(['Power', 'Bus', id, 'UPS'], upsList);
                }
            } else if (sub.startsWith('4.3.')) {
                for (const row of table.rows) {
                    const id = cleanText(row[0]);
                    hw.psuIds.push(id);
                    putConfig(['Power', 'PSU', id, 'ID'], id);
                    putConfig(['Power', 'PSU', id, 'Model'], cleanText(row[1]));
                    putConfig(['Power', 'PSU', id, 'VoltageIn'], parseScalarValue(row[2]));
                    putConfig(['Power', 'PSU', id, 'VoltageOut'], parseScalarValue(row[3]));
                    putConfig(['Power', 'PSU', id, 'CurrentMax'], parseScalarValue(row[4]));
                }
            } else if (sub.startsWith('4.4.')) {
                for (const row of table.rows) {
                    const id = cleanText(row[0]);
                    hw.upsIds.push(id);
                    putConfig(['Power', 'UPS', id, 'ID'], id);
                    putConfig(['Power', 'UPS', id, 'Model'], cleanText(row[1]));
                    putConfig(['Power', 'UPS', id, 'VoltageIn'], parseScalarValue(row[2]));
                    putConfig(['Power', 'UPS', id, 'VoltageOut'], parseScalarValue(row[3]));
                    putConfig(['Power', 'UPS', id, 'CurrentMax'], parseScalarValue(row[4]));
                }
            }
        } else if (h.startsWith('5. Климатический контроль')) {
            for (const row of table.rows) {
                const id = cleanText(row[0]);
                const model = cleanText(row[1]);
                const chName = cleanText(row[3]);
                putConfig(['Env', id, 'ID'], id);
                putConfig(['Env', id, 'Model'], model);
                putConfig(['Env', id, 'Channels', chName, 'Name'], cleanText(row[4]));
                putConfig(['Env', id, 'Channels', chName, 'Min'], parseScalarValue(row[5]));
                putConfig(['Env', id, 'Channels', chName, 'Max'], parseScalarValue(row[6]));
            }
        } else if (h.startsWith('6. Сетевая инфраструктура')) {
            if (sub.startsWith('6.1.')) {
                for (const row of table.rows) {
                    const section = cleanText(row[0]).split('.');
                    const param = cleanText(row[1]);
                    const val = cleanText(row[2]);
                    if (!param.includes('/') && !val.includes('/')) {
                        putConfig(['Net', ...section, param], parseScalarValue(val));
                    }
                }
            } else if (sub.startsWith('6.2.')) {
                for (const row of table.rows) {
                    const tier = cleanText(row[0]);
                    const svc = cleanText(row[1]);
                    const ip = cleanText(row[2]);
                    putConfig(['Net', 'SW', tier, svc, 'IP'], ip);
                }
            }
        } else if (h.startsWith('7. Полевые шины')) {
            if (sub.startsWith('7.1.')) {
                for (const row of table.rows) {
                    const id = cleanText(row[0]);
                    putConfig(['Field', 'Gateways', id, 'ID'], id);
                    putConfig(['Field', 'Gateways', id, 'Model'], cleanText(row[1]));
                    putConfig(['Field', 'Gateways', id, 'IP'], cleanText(row[2]));
                }
            } else if (sub.startsWith('7.2.')) {
                for (const row of table.rows) {
                    const id = cleanText(row[0]);
                    putConfig(['Field', 'RS485', id, 'ID'], id);
                    putConfig(['Field', 'RS485', id, 'Master'], cleanText(row[1]));
                    putConfig(['Field', 'RS485', id, 'Port'], cleanText(row[2]));
                    putConfig(['Field', 'RS485', id, 'Baud'], parseScalarValue(row[3]));
                }
            }
        } else if (h.startsWith('8. Модули ввода-вывода')) {
            for (const row of table.rows) {
                const id = cleanText(row[0]);
                hw.ioIds.push(id);
                putConfig(['IO', id, 'ID'], id);
                putConfig(['IO', id, 'Model'], cleanText(row[1]));
                putConfig(['IO', id, 'Control', 'Protocol'], cleanText(row[2]));
                putConfig(['IO', id, 'Control', 'Bus'], cleanText(row[3]));
                putConfig(['IO', id, 'Control', 'Address'], parseScalarValue(row[4]));
                putConfig(['IO', id, 'WEB_URL'], cleanText(row[5]));
            }
        } else if (h.startsWith('10. Вендинговые секции')) {
            if (sub.startsWith('10.1.')) {
                for (const row of table.rows) {
                    const id = cleanText(row[0]);
                    const name = cleanText(row[1]);
                    const type = cleanText(row[2]);
                    const rowsCount = Number(cleanText(row[3]));
                    const colsCount = Number(cleanText(row[4]));
                    const powerBus = cleanText(row[5]);
                    const ioList = cleanText(row[6]).split(',').map(s => s.trim()).filter(Boolean);

                    hw.sections.push({ id, name, type, rows: rowsCount, cols: colsCount, ioList });

                    putConfig(['Sections', id, 'ID'], id);
                    putConfig(['Sections', id, 'Name'], name);
                    putConfig(['Sections', id, 'Type'], type);
                    putConfig(['Sections', id, 'Rows'], rowsCount);
                    putConfig(['Sections', id, 'Cols'], colsCount);
                    putConfig(['Sections', id, 'PowerBus'], powerBus);
                    putConfig(['Sections', id, 'IOList'], ioList);
                }
            } else if (sub.startsWith('10.2.') || sub.startsWith('10.3.')) {
                const secMatch = sub.match(/секции\s+`?([^`\s(]+)`?/i);
                const secId = secMatch ? cleanText(secMatch[1]) : '0';
                for (const row of table.rows) {
                    const channelPath = cleanText(row[0]).split('.');
                    putConfig(['Sections', secId, 'Channels', ...channelPath], cleanText(row[1]));
                }
            }
        }
    }

    return { configMqtt, configDesc, hw };
}

/**
 * Преобразует строковое значение/тип из колонки ЗНАЧЕНИЕ в массив JSON-значений.
 * @param {string} rawVal
 * @returns {{ isType: boolean, value: any }}
 */
function parseTopicCellValue(rawVal) {
    const val = cleanText(rawVal);
    if (val === 'number') return { isType: true, value: 0 };
    if (val === 'string' || val === 'date') return { isType: true, value: '' };
    if (/^-?\d+(\.\d+)?$/.test(val)) return { isType: false, value: Number(val) };
    if (val === 'true') return { isType: false, value: true };
    if (val === 'false') return { isType: false, value: false };
    return { isType: false, value: val };
}

/**
 * Парсит таблицы Monitoring и States в список записей топиков.
 * @param {string} mdPath
 * @returns {Array<{ prefix: string, topic: string, values: any[], descriptions: string[] }>}
 */
function parseTopicChapter(mdPath) {
    const content = fs.readFileSync(mdPath, 'utf8');
    const tables = extractTables(content);
    const entries = [];

    for (const table of tables) {
        if (!table.prefix) continue;
        const hasTopicCol = table.headers.some(h => h.toUpperCase() === 'ТОПИК');
        if (!hasTopicCol) continue;

        let currentEntry = null;
        for (const row of table.rows) {
            const rawTopic = (row[0] ?? '').trim();
            const rawValue = (row[1] ?? '').trim();
            const rawDesc = cleanText(row[2] ?? '');

            if (rawTopic) {
                if (currentEntry) entries.push(currentEntry);
                const parsed = parseTopicCellValue(rawValue);
                currentEntry = {
                    prefix: table.prefix,
                    topic: cleanText(rawTopic),
                    values: [parsed.value],
                    descriptions: [rawDesc],
                };
            } else if (currentEntry && rawValue) {
                const parsed = parseTopicCellValue(rawValue);
                currentEntry.values.push(parsed.value);
                currentEntry.descriptions.push(rawDesc);
            }
        }
        if (currentEntry) entries.push(currentEntry);
    }

    return entries;
}

/**
 * Парсит командные топики из 05__Команды.md (значение в mqtt = null).
 * @param {string} cmdMdPath
 * @returns {Array<{ fullPath: string, description: string }>}
 */
function parseCommandsChapter(cmdMdPath) {
    const content = fs.readFileSync(cmdMdPath, 'utf8');
    const result = [];
    const pubMatches = [...content.matchAll(/>\s*\*\*Топик публикации:\*\*\s*`([^`]+)`/g)];
    for (const m of pubMatches) {
        result.push({ fullPath: m[1].trim(), description: '' });
    }

    for (const table of extractTables(content)) {
        if (table.headers[0]?.toUpperCase() !== 'ТОПИК') continue;
        for (const row of table.rows) {
            const topic = cleanText(row[0] ?? '');
            const desc = cleanText(row[2] ?? '');
            if (topic) result.push({ fullPath: topic, description: desc });
        }
    }

    return result;
}

/**
 * Разворачивает шаблонные переменные пути ({machineId}, {sectionId}, {cellId}, {busId}, {psuId}, {upsId}, {ioId}, {index})
 * в массив конкретных массивов сегментов пути.
 * @param {string} templatePath
 * @param {object} hw
 * @returns {string[][]}
 */
function expandTopicPath(templatePath, hw) {
    let paths = [templatePath.replace(/\{machineId\}/g, hw.machineId)];

    const expandPlaceholder = (currentPaths, placeholder, values) => {
        const next = [];
        for (const p of currentPaths) {
            if (!p.includes(placeholder)) {
                next.push(p);
                continue;
            }
            for (const v of values) {
                next.push(p.replaceAll(placeholder, String(v)));
            }
        }
        return next;
    };

    paths = expandPlaceholder(paths, '{busId}', hw.busIds);
    paths = expandPlaceholder(paths, '{psuId}', hw.psuIds);
    paths = expandPlaceholder(paths, '{upsId}', hw.upsIds);

    // Секции и зависимые от секции {cellId} / {ioId}
    const sectionExpanded = [];
    for (const p of paths) {
        if (!p.includes('{sectionId}')) {
            sectionExpanded.push(p);
            continue;
        }
        for (const sec of hw.sections) {
            let sp = p.replaceAll('{sectionId}', sec.id);
            if (sp.includes('{cellId}')) {
                const totalCells = sec.rows * sec.cols;
                for (let c = 1; c <= totalCells; c++) {
                    sectionExpanded.push(sp.replaceAll('{cellId}', String(c)));
                }
            } else if (sp.includes('{rowId}')) {
                for (let r = 0; r < sec.rows; r++) {
                    sectionExpanded.push(sp.replaceAll('{rowId}', String(r)));
                }
            } else if (sp.includes('{colId}')) {
                for (let c = 0; c < sec.cols; c++) {
                    sectionExpanded.push(sp.replaceAll('{colId}', String(c)));
                }
            } else if (sp.includes('{ioId}')) {
                const ios = sec.ioList.length > 0 ? sec.ioList : hw.ioIds;
                for (const io of ios) {
                    sectionExpanded.push(sp.replaceAll('{ioId}', io));
                }
            } else {
                sectionExpanded.push(sp);
            }
        }
    }

    let finalPaths = expandPlaceholder(sectionExpanded, '{ioId}', hw.ioIds);
    finalPaths = expandPlaceholder(finalPaths, '{index}', Array.from({ length: 16 }, (_, i) => i + 1));

    return finalPaths.map(p => p.split('/').filter(Boolean));
}

/**
 * Сериализует JSON с отступом ровно 2 пробела и однострочными массивами.
 * @param {any} value
 * @param {number} [indent=0]
 * @returns {string}
 */
function formatJsonTwoSpaces(value, indent = 0) {
    if (Array.isArray(value)) {
        return `[${value.map(v => JSON.stringify(v)).join(', ')}]`;
    }
    if (value !== null && typeof value === 'object') {
        const entries = Object.entries(value);
        if (entries.length === 0) return '{}';
        const pad = ' '.repeat(indent + 2);
        const closePad = ' '.repeat(indent);
        const lines = entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${formatJsonTwoSpaces(v, indent + 2)}`);
        return `{\n${lines.join(',\n')}\n${closePad}}`;
    }
    return JSON.stringify(value);
}

/**
 * Рекурсивно проверяет соответствие структуры и длин массивов mqtt и descriptions.
 */
function validateMirror(mqttNode, descNode, pathAcc = '') {
    if (mqttNode === null) return;
    if (Array.isArray(mqttNode)) {
        if (!Array.isArray(descNode) || mqttNode.length !== descNode.length) {
            throw new Error(`Несовпадение массива на узле "${pathAcc}": mqtt=${mqttNode.length}, desc=${Array.isArray(descNode) ? descNode.length : typeof descNode}`);
        }
        return;
    }
    if (typeof mqttNode === 'object') {
        if (!descNode || typeof descNode !== 'object') {
            throw new Error(`Отсутствует узел descriptions для "${pathAcc}"`);
        }
        for (const key of Object.keys(mqttNode)) {
            validateMirror(mqttNode[key], descNode[key], pathAcc ? `${pathAcc}/${key}` : key);
        }
    }
}

function formatTimestampNow() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`;
}

function main() {
    const args = process.argv.slice(2);
    let outputPath = null;
    for (let i = 0; i < args.length; i++) {
        if ((args[i] === '-o' || args[i] === '--output') && args[i + 1]) {
            outputPath = args[++i];
        }
    }

    const docMeta = parseIndexMetadata(path.join(SPEC_DIR, 'index.md'));
    const { configMqtt, configDesc, hw } = parseActualConfig(path.join(CHAPTERS_DIR, '01__Конфигурация.md'));

    const mqttRoot = { Machine: { [hw.machineId]: { Config: configMqtt } } };
    const descRoot = { Machine: { [hw.machineId]: { Config: configDesc } } };

    for (const file of ['02__Мониторинг.md', '03__Состояния.md']) {
        const entries = parseTopicChapter(path.join(CHAPTERS_DIR, file));
        for (const entry of entries) {
            const fullTemplate = `${entry.prefix}${entry.topic}`;
            for (const segments of expandTopicPath(fullTemplate, hw)) {
                setTreeValue(mqttRoot, descRoot, segments, entry.values, entry.descriptions);
            }
        }
    }

    for (const cmd of parseCommandsChapter(path.join(CHAPTERS_DIR, '05__Команды.md'))) {
        for (const segments of expandTopicPath(cmd.fullPath, hw)) {
            setTreeValue(mqttRoot, descRoot, segments, null, cmd.description);
        }
    }

    validateMirror(mqttRoot, descRoot);

    const resultObj = {
        document: docMeta,
        mqtt: mqttRoot,
        descriptions: descRoot,
    };

    const jsonText = formatJsonTwoSpaces(resultObj) + '\n';
    JSON.parse(jsonText);

    const targetPath = outputPath
        ? path.resolve(process.cwd(), outputPath)
        : path.resolve(SPEC_DIR, '..', '..', 'worklog', `machine-config-${formatTimestampNow()}.json`);

    fs.writeFileSync(targetPath, jsonText, 'utf8');
    console.log(`[md2json] Сгенерирован: ${targetPath}`);
}

main();
