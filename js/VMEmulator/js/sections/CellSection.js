const { EventEmitter2 } = require('eventemitter2');
const { BaseHardwareUnit } = require('../BaseHardwareUnit.js');
const { CELL_CONSTANTS } = require('./CellSectionConstants.js');
const { peekValueInRange } = require('../utils/emuUtils.js');

/**
 * Эмулятор постаматной секции ячеек (CellSection), реализующий единый матричный интерфейс `IMatrixCtrlDevice`.
 */
class CellSection extends BaseHardwareUnit {
    /**
     * @param {object} params
     * @param {import('../../../../tests/helpers/ProxyChannelStub.js').ProxyChannelStub} params.proxy
     * @param {object} params.channels
     * @param {{ rows: number, cols: number }} [params.size={ rows: 10, cols: 5 }]
     * @param {object} [params.advOpts]
     * @param {EventEmitter2} [params.events]
     * @param {Function} [params.log=console.log]
     */
    constructor({ proxy, channels, size = { rows: 10, cols: 5 }, advOpts = {}, events, log = console.log }) {
        const normalizedChannels = {
            ...channels,
            current: channels?.electroChannels?.curr ?? channels?.current,
            voltage: channels?.electroChannels?.voltage ?? channels?.voltage,
        };
        super({ proxy, channels: normalizedChannels, currentSamples: 2, voltageSamples: 3 });

        this.size = size;
        this.advOpts = advOpts;
        this.events = events ?? new EventEmitter2();
        this.log = log;

        this.CURR = {
            idle: peekValueInRange(CELL_CONSTANTS.CURRENT_RANGE.IDLE),
            workOk: peekValueInRange(CELL_CONSTANTS.CURRENT_RANGE.WORK_OK),
            overload: peekValueInRange(CELL_CONSTANTS.CURRENT_RANGE.OVERLOAD),
            short: peekValueInRange(CELL_CONSTANTS.CURRENT_RANGE.SHORT),
        };

        this.portListenersOff = [];
        this.ledListenerOff = null;
        this.lastLedCommand = null;
        this.activePortValues = new Map();

        // ООП-состояние матрицы (IMatrixCtrlDevice)
        this.hasPower = true;
        this.isShorted = false;
        this.keyLeakOnGnd = false;
        this.keyStuckOnOff = false;
        this.noPowerTargets = new Set();
        this.shortTargets = new Set();

        // Постаматная специфика
        this.autoUnlockDoor = true;
        this.unlockDelayMs = CELL_CONSTANTS.UNLOCK_TIMEOUT ?? 50;
        this.autoCloseAfterMs = null;
    }

    /**
     * Преобразование линейного индекса ячейки в `{ row, col }`.
     * @param {number} index
     * @returns {{ row: number, col: number }}
     */
    IndexToPos(index) {
        const width = this.size?.cols ?? 5;
        return { row: Math.floor(index / width), col: index % width };
    }

    /**
     * Преобразование координат `{ row, col }` в линейный индекс.
     * @param {number} row
     * @param {number} col
     * @returns {number}
     */
    PosToIndex(row, col) {
        const width = this.size?.cols ?? 5;
        return row * width + col;
    }

    // --- Единый интерфейс управления сбоями матрицы (IMatrixCtrlDevice) ---

    setPower(enabled = true) {
        this.hasPower = Boolean(enabled);
        return this;
    }

    setShortCircuit(enabled = true) {
        this.isShorted = Boolean(enabled);
        return this;
    }

    setCellNoPower(target, enabled = true) {
        if (enabled) this.noPowerTargets.add(target);
        else this.noPowerTargets.delete(target);
        return this;
    }

    setNoPowerTargets(targets = []) {
        this.noPowerTargets = new Set(Array.isArray(targets) ? targets : []);
        return this;
    }

    setCellShortCircuit(target, enabled = true) {
        if (enabled) this.shortTargets.add(target);
        else this.shortTargets.delete(target);
        return this;
    }

    setShortTargets(targets = []) {
        this.shortTargets = new Set(Array.isArray(targets) ? targets : []);
        return this;
    }

    setKeyLeakOnGnd(enabled = true) {
        this.keyLeakOnGnd = Boolean(enabled);
        return this;
    }

    setKeyStuckOnOff(enabled = true) {
        this.keyStuckOnOff = Boolean(enabled);
        return this;
    }

    isCellShorted(target) {
        return this.isShorted || this.shortTargets.has(target);
    }

    isCellPowered(target) {
        return this.hasPower && !this.noPowerTargets.has(target);
    }

    // --- Постаматные настройки и сенсорика ---

    setAutoUnlockDoor(enabled = true) {
        this.autoUnlockDoor = Boolean(enabled);
        return this;
    }

    setTimings({ unlockDelayMs, autoCloseAfterMs } = {}) {
        if (typeof unlockDelayMs === 'number') this.unlockDelayMs = unlockDelayMs;
        if (autoCloseAfterMs === null || typeof autoCloseAfterMs === 'number') {
            this.autoCloseAfterMs = autoCloseAfterMs;
        }
        return this;
    }

    _getTamperChannels() {
        return this.channels?.storageChannels?.tamperChannels ?? [];
    }

    _getPortChannels() {
        return this.channels?.storageChannels?.portChannels ?? [];
    }

    _getLedChannel() {
        return this.channels?.ledChannels?.ledCtrl;
    }

    _getRowPortChannel(row) {
        const portChannels = this._getPortChannels();
        const rowChannels = this.advOpts?.row?.channels ?? this.advOpts?.cellOpts?.row?.channels;
        if (rowChannels && rowChannels[row] !== undefined) {
            const portIdx = rowChannels[row];
            return portChannels[portIdx] ?? portIdx;
        }
        return portChannels[row];
    }

    _getColPortChannel(col) {
        const portChannels = this._getPortChannels();
        const colChannels = this.advOpts?.col?.channels ?? this.advOpts?.cellOpts?.col?.channels;
        if (colChannels && colChannels[col] !== undefined) {
            const portIdx = colChannels[col];
            return portChannels[portIdx] ?? portIdx;
        }
        const offset = this.size?.rows ?? 10;
        return portChannels[offset + col];
    }

    /**
     * Инициализация штатных начальных показаний датчиков постамата в покое.
     * @param {{ allClosed?: boolean }} [opts]
     */
    seedDefaultHardware({ allClosed = true } = {}) {
        if (!this.proxy) return;

        const initial = {};
        const tampers = this._getTamperChannels();
        const ports = this._getPortChannels();
        const currCh = this.channels?.current;
        const voltCh = this.channels?.voltage;
        const ledCh = this._getLedChannel();

        const totalCells = tampers.length || ((this.size?.rows ?? 10) * (this.size?.cols ?? 5));
        const tamperVal = allClosed ? CELL_CONSTANTS.TAMPER_ON : CELL_CONSTANTS.TAMPER_OFF;

        for (let i = 0; i < totalCells; i++) {
            if (tampers[i]) initial[tampers[i]] = tamperVal;
        }
        for (let i = 0; i < ports.length; i++) {
            if (ports[i]) initial[ports[i]] = 0;
        }

        if (currCh) initial[currCh] = this.CURR.idle;
        if (voltCh) initial[voltCh] = CELL_CONSTANTS.SUPPLY_VOLTAGE ?? 12.0;
        if (ledCh) initial[ledCh] = { target: 'off', Num: null };

        this.proxy.seed(initial);
    }

    setCellTamper(index, isClosed, { emit = true } = {}) {
        const chName = this._getTamperChannels()[index];
        if (!chName || !this.proxy) return;
        const val = isClosed ? CELL_CONSTANTS.TAMPER_ON : CELL_CONSTANTS.TAMPER_OFF;
        this.proxy.inject(chName, val, { emit });
    }

    openCell(index, { emit = true } = {}) {
        this.setCellTamper(index, false, { emit });
    }

    closeCell(index, { emit = true } = {}) {
        this.setCellTamper(index, true, { emit });
    }

    async pulseCellTamper(index, pulseOpenMs = 100) {
        this.openCell(index, { emit: true });
        if (pulseOpenMs > 0) {
            await this._delay(pulseOpenMs);
        }
        this.closeCell(index, { emit: true });
    }

    /**
     * Подключает реакцию на дискретные порты матрицы, опираясь на ООП-состояние экземпляра.
     * @param {{ onUnlock?: Function | null }} [opts]
     */
    attachPortBehavior({ onUnlock = null } = {}) {
        this._detachPortListeners();
        if (!this.proxy) return () => {};

        const ports = this._getPortChannels();
        this.activePortValues.clear();

        for (const portCh of ports) {
            if (!portCh) continue;
            this.activePortValues.set(portCh, this.proxy.GetValue(portCh) ?? 0);

            const off = this.proxy.onSet(portCh, (val) => {
                this.activePortValues.set(portCh, Number(val));
                queueMicrotask(() => this._recalcActiveMatrix({ onUnlock }));
            });
            this.portListenersOff.push(off);
        }

        const ledCh = this._getLedChannel();
        if (ledCh) {
            this.ledListenerOff = this.proxy.onSet(ledCh, (payload) => {
                this.lastLedCommand = payload;
            });
        }

        return () => this._detachPortListeners();
    }

    _recalcActiveMatrix({ onUnlock = null } = {}) {
        const rows = this.size?.rows ?? 10;
        const cols = this.size?.cols ?? 5;

        let activeRow = -1;
        let activeCol = -1;
        let activeRowsCount = 0;
        let activeColsCount = 0;

        for (let r = 0; r < rows; r++) {
            const ch = this._getRowPortChannel(r);
            if (this.activePortValues.get(ch) === 1) {
                activeRow = r;
                activeRowsCount++;
            }
        }
        for (let c = 0; c < cols; c++) {
            const ch = this._getColPortChannel(c);
            if (this.activePortValues.get(ch) === 1) {
                activeCol = c;
                activeColsCount++;
            }
        }

        // Step 1: Замкнута только строка (LOW_PORT_UP)
        if (activeRowsCount > 0 && activeColsCount === 0) {
            this.setCurrent(this.keyLeakOnGnd ? this.CURR.idle + 0.15 : this.CURR.idle);
            return;
        }

        // Step 2: Замкнуты и строка, и столбец (HIGH_PORT_UP — соленоид запитан)
        if (activeRowsCount > 0 && activeColsCount > 0) {
            const cellIndex = activeRow >= 0 && activeCol >= 0 ? this.PosToIndex(activeRow, activeCol) : -1;
            if (this.isCellShorted(cellIndex)) {
                this.setCurrent(5.2);
                return;
            }
            if (!this.isCellPowered(cellIndex)) {
                this.setCurrent(this.CURR.idle);
                return;
            }

            this.setCurrent(this.CURR.workOk);
            if (this.autoUnlockDoor && cellIndex >= 0) {
                this._delay(this.unlockDelayMs).then(() => {
                    this.openCell(cellIndex, { emit: true });
                    this.events.emit('UNLOCKED', { row: activeRow, col: activeCol, index: cellIndex });
                    onUnlock?.({ row: activeRow, col: activeCol, index: cellIndex });

                    if (Number.isFinite(this.autoCloseAfterMs) && this.autoCloseAfterMs > 0) {
                        this._delay(this.autoCloseAfterMs).then(() => {
                            this.closeCell(cellIndex, { emit: true });
                        });
                    }
                });
            }
            return;
        }

        // Step 3: Строка отключена, столбец ещё включён (LOW_PORT_DOWN)
        if (activeRowsCount === 0 && activeColsCount > 0) {
            this.setCurrent(this.keyStuckOnOff ? this.CURR.workOk : this.CURR.idle);
            return;
        }

        // Step 4: Оба отключены (HIGH_PORT_DOWN)
        if (activeRowsCount === 0 && activeColsCount === 0) {
            this.setCurrent(this.keyStuckOnOff ? this.CURR.idle + 0.1 : this.CURR.idle);
        }
    }

    /**
     * Запускает реактивную симуляцию отпирания ячеек с учётом ООП-состояния.
     * @param {{ autoCloseAfterMs?: number | null, unlockDelayMs?: number }} [opts]
     */
    simulateUnlock({ autoCloseAfterMs, unlockDelayMs } = {}) {
        if (autoCloseAfterMs !== undefined || unlockDelayMs !== undefined) {
            this.setTimings({ autoCloseAfterMs, unlockDelayMs });
        }
        return this.attachPortBehavior();
    }

    /**
     * Единый полиморфный метод запуска симуляции (`IMatrixCtrlDevice`).
     */
    simulate(opts) {
        return this.simulateUnlock(opts);
    }

    _detachPortListeners() {
        for (const off of this.portListenersOff) {
            if (typeof off === 'function') off();
        }
        this.portListenersOff = [];

        if (typeof this.ledListenerOff === 'function') {
            this.ledListenerOff();
            this.ledListenerOff = null;
        }
    }

    getState() {
        return {
            current: this.proxy?.GetValue(this.channels?.current),
            voltage: this.proxy?.GetValue(this.channels?.voltage),
            lastLed: this.lastLedCommand,
        };
    }

    cleanup() {
        this._detachPortListeners();
        this.activePortValues.clear();
        super.cleanup();
    }

    reset() {
        this.cleanup();
        this.lastLedCommand = null;
    }
}

module.exports = { CellSection };
