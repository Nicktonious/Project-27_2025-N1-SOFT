#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const $RefParser = require('@apidevtools/json-schema-ref-parser');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const WORKLOG_DIR = path.join(ROOT_DIR, 'worklog');

const PATHS = {
    configJson: path.join(ROOT_DIR, 'res', 'DigitalTwin_Spec', 'Appendix', 'MachineConfig.example.json'),
    configSchema: path.join(__dirname, 'MachineConfig', 'machine_config.schema.json'),
    monitoringSchema: path.join(__dirname, 'MachineMonitoring', 'global_monitoring.schema.json'),
    statesSchema: path.join(__dirname, 'MachineState', 'global_states.schema.json'),
};

/**
 * Находит последний сгенерированный файл worklog/machine-config-*.json.
 * @returns {string}
 */
function findLatestMqttJson() {
    const files = fs.readdirSync(WORKLOG_DIR)
        .filter(f => /^machine-config-\d{12}\.json$/.test(f))
        .sort()
        .reverse();

    if (files.length === 0) {
        throw new Error(`Не найдены файлы machine-config-*.json в ${WORKLOG_DIR}`);
    }
    return path.join(WORKLOG_DIR, files[0]);
}

/**
 * Адаптирует MQTT-JSON дерево (Monitoring / States) под JSON Schema:
 * - словари по ID преобразует в массивы при schemaNode.type === 'array';
 * - листовые массивы значений разворачивает в скаляр (data[0]) для Ajv;
 * - при наличии schemaNode.enum выполняет двустороннюю сверку значений.
 *
 * @param {any} data
 * @param {object | undefined} schemaNode
 * @param {string} pathAcc
 * @param {Array<{ path: string, message: string }>} enumMismatches
 * @returns {any}
 */
function adaptMqttForSchema(data, schemaNode, pathAcc, enumMismatches) {
    if (Array.isArray(data)) {
        if (schemaNode && Array.isArray(schemaNode.enum)) {
            const missingInSchema = data.filter(v => !schemaNode.enum.includes(v));
            const missingInSpec = schemaNode.enum.filter(v => !data.includes(v));
            if (missingInSchema.length > 0) {
                enumMismatches.push({
                    path: pathAcc,
                    message: `значения из спецификации отсутствуют в schema.enum: [${missingInSchema.join(', ')}]`,
                });
            }
            if (missingInSpec.length > 0) {
                enumMismatches.push({
                    path: pathAcc,
                    message: `значения из schema.enum отсутствуют в спецификации: [${missingInSpec.join(', ')}]`,
                });
            }
        }
        return data[0];
    }

    if (data !== null && typeof data === 'object') {
        if (schemaNode?.type === 'array') {
            const itemSchema = schemaNode.items;
            return Object.entries(data).map(([key, item]) =>
                adaptMqttForSchema(item, itemSchema, `${pathAcc}/${key}`, enumMismatches)
            );
        }

        const branchSchemas = [
            ...(Array.isArray(schemaNode?.anyOf) ? schemaNode.anyOf : []),
            ...(Array.isArray(schemaNode?.oneOf) ? schemaNode.oneOf : []),
        ];

        const resolvePropSchema = key => {
            if (schemaNode?.properties?.[key]) return schemaNode.properties[key];
            for (const branch of branchSchemas) {
                if (branch?.properties?.[key]) return branch.properties[key];
            }
            if (typeof schemaNode?.additionalProperties === 'object') {
                return schemaNode.additionalProperties;
            }
            return undefined;
        };

        const out = {};
        for (const [key, val] of Object.entries(data)) {
            out[key] = adaptMqttForSchema(val, resolvePropSchema(key), `${pathAcc}/${key}`, enumMismatches);
        }
        return out;
    }

    return data;
}

/**
 * Печатает отчёт по одной проверке и возвращает количество ошибок.
 * @param {string} label
 * @param {Array<{ instancePath?: string, path?: string, message?: string, params?: object }>} errors
 * @returns {number}
 */
function printReport(label, errors) {
    if (errors.length === 0) {
        console.log(`[OK] ${label}: расхождений не обнаружено.`);
        return 0;
    }

    console.log(`[FAIL] ${label}: обнаружено расхождений — ${errors.length}:`);
    for (const err of errors) {
        const loc = err.instancePath || err.path || '/';
        const extra = err.params && Object.keys(err.params).length > 0
            ? ` (${JSON.stringify(err.params)})`
            : '';
        console.log(`  - ${loc}: ${err.message}${extra}`);
    }
    return errors.length;
}

async function main() {
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);

    let totalErrors = 0;

    // 1. Config: MachineConfig.example.json <-> machine_config.schema.json
    const configSchema = await $RefParser.dereference(PATHS.configSchema);
    const configData = JSON.parse(fs.readFileSync(PATHS.configJson, 'utf8'));
    const validateConfig = ajv.compile(configSchema);
    const configOk = validateConfig(configData);
    totalErrors += printReport(
        `Config (${path.relative(ROOT_DIR, PATHS.configJson)})`,
        configOk ? [] : (validateConfig.errors ?? [])
    );

    // 2. Monitoring & States: последний worklog/machine-config-*.json
    const mqttPath = findLatestMqttJson();
    const mqttJson = JSON.parse(fs.readFileSync(mqttPath, 'utf8'));
    const machineEntries = Object.entries(mqttJson?.mqtt?.Machine ?? {});
    if (machineEntries.length === 0) {
        throw new Error(`В ${mqttPath} отсутствует mqtt.Machine`);
    }
    const [machineId, machineTree] = machineEntries[0];
    const relMqtt = path.relative(ROOT_DIR, mqttPath);

    // 2a. Monitoring
    const monitoringSchema = await $RefParser.dereference(PATHS.monitoringSchema);
    const monEnumMismatches = [];
    const adaptedMonitoring = adaptMqttForSchema(
        machineTree.Monitoring,
        monitoringSchema,
        `/Monitoring`,
        monEnumMismatches
    );
    const validateMonitoring = ajv.compile(monitoringSchema);
    const monOk = validateMonitoring(adaptedMonitoring);
    const monErrors = [...(monOk ? [] : (validateMonitoring.errors ?? [])), ...monEnumMismatches];
    totalErrors += printReport(`Monitoring (${relMqtt} -> ${machineId})`, monErrors);

    // 2b. States
    const statesSchema = await $RefParser.dereference(PATHS.statesSchema);
    const statesEnumMismatches = [];
    const adaptedStates = adaptMqttForSchema(
        machineTree.States,
        statesSchema,
        `/States`,
        statesEnumMismatches
    );
    const validateStates = ajv.compile(statesSchema);
    const statesOk = validateStates(adaptedStates);
    const statesErrors = [...(statesOk ? [] : (validateStates.errors ?? [])), ...statesEnumMismatches];
    totalErrors += printReport(`States (${relMqtt} -> ${machineId})`, statesErrors);

    if (totalErrors > 0) {
        console.log(`\nИтого расхождений: ${totalErrors}`);
        process.exit(1);
    }
    console.log('\nВсе схемы соответствуют спецификации и примеру конфигурации.');
}

main().catch(err => {
    console.error('[ERROR]', err);
    process.exit(1);
});
