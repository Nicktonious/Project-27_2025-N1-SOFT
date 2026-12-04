const ClassPostomatSection = require('./srvPostomatSection');

/**
 * Преобразует каналы постаматной секции из канонического формата `MachineConfig.Sections[i].Channels`
 * (`Storage.{Rows, Cols, Tamper, Monitoring}`, `Power.{Current, Voltage}`, `Led.Ctrl`)
 * в структуру `{ storageChannels, electroChannels, ledChannels }` и `advOpts` для `ClassPostomatSection` и `CellSection`.
 * @param {object} sectionConfig
 */
function buildPostomatParams(sectionConfig) {
    const rows = sectionConfig.Rows ?? 10;
    const cols = sectionConfig.Cols ?? 5;
    const ch = sectionConfig.Channels ?? {};

    const rowPorts = ch.Storage?.Rows;
    const colPorts = ch.Storage?.Cols;
    const tamperChannels = ch.Storage?.Tamper;
    const curr = ch.Power?.Current;
    const volt = ch.Power?.Voltage;
    const ledCtrl = ch.Led?.Ctrl;

    if (!Array.isArray(rowPorts) || !Array.isArray(colPorts) || !Array.isArray(tamperChannels)) {
        throw new Error(`Секция POST "${sectionConfig.ID ?? sectionConfig.Name}": отсутствуют обязательные каналы Storage.Rows / Storage.Cols / Storage.Tamper.`);
    }
    if (!curr || !volt) {
        throw new Error(`Секция POST "${sectionConfig.ID ?? sectionConfig.Name}": отсутствуют обязательные каналы Power.Current / Power.Voltage.`);
    }

    const channels = {
        storageChannels: {
            portChannels: [...rowPorts, ...colPorts],
            tamperChannels,
        },
        electroChannels: { curr, volt },
        ledChannels: { ledCtrl },
        moto: ch.Storage?.Monitoring,
    };

    const advOpts = {
        cellOpts: {
            size: { rows, cols },
            row: { channels: Array.from({ length: rows }, (_, r) => r) },
            col: { channels: Array.from({ length: cols }, (_, c) => rows + c) },
        },
    };

    return { channels, advOpts, size: { rows, cols } };
}

/**
 * Утилитарный адаптер для запуска `ClassPostomatSection` со стандартной конфигурацией `StatesController.Config`.
 */
class PostomatSectionAdapter {
    /**
     * @param {object} params
     * @param {object} params.sectionConfig Элемент `MachineConfig.Sections[i]`
     * @param {object} params.ProxyCh Экземпляр `ProxyChannelStub` / `ProxyCh`
     * @param {object} params.ProxyLogger Логгер `{ Log(entry) }`
     * @param {object} params.sectionState Экземпляр `BaseSectionState`
     * @param {string} [params.target]
     */
    constructor({ sectionConfig, ProxyCh, ProxyLogger, sectionState, target }) {
        const { channels, advOpts, size } = buildPostomatParams(sectionConfig);
        this.channels = channels;
        this.advOpts = advOpts;
        this.size = size;
        this.section = new ClassPostomatSection({
            channels,
            advOpts,
            Prox: ProxyCh,
            Log: ProxyLogger,
            sectionState,
            target: target ?? `Postomat-${sectionConfig.ID ?? sectionConfig.Name ?? '0'}`,
        });
    }

    get Events() {
        return this.section.Events;
    }

    PerformTransaction(transaction, opts) {
        return this.section.PerformTransaction(transaction, opts);
    }

    Reset() {
        this.section.Reset();
    }
}

module.exports = { PostomatSectionAdapter, buildPostomatParams };
