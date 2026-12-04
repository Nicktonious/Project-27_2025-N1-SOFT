const { BaseHardwareUnit } = require('../BaseHardwareUnit.js');
const { LIFT_CONSTANTS, STORAGE_CONSTANTS, COMMON_CONSTANTS } = require('../constants.js');
const { peekValueInRange } = require('../utils/emuUtils.js');

const NOMINAL_VOLTAGE = LIFT_CONSTANTS.WORK_VOLTAGE ?? 24;

/**
 * Эмулятор спирального хранилища (Storage) поверх ProxyChannelStub.
 */
class SpiralSection extends BaseHardwareUnit {
    /**
     * @param {object} params
     * @param {import('../../../../tests/helpers/ProxyChannelStub.js').ProxyChannelStub} params.proxy
     * @param {import('../../../srvSpiralSection/js/srvSpiralSectionStorage.js').TypeSpiralSectionStorageChannels} params.channels
     * @param {{ rows: number, cols: number }} [params.size={ rows: 8, cols: 12 }]
     */
    constructor({ proxy, channels, size = { rows: 8, cols: 12 } }) {
        super({ proxy, channels, currentSamples: 2, voltageSamples: 3 });
        this.size = size;

        this.CURR = {
            idle: peekValueInRange(STORAGE_CONSTANTS.CURRENT_RANGE.IDLE),
            workOk: peekValueInRange(STORAGE_CONSTANTS.CURRENT_RANGE.WORK_OK),
            overload: peekValueInRange(STORAGE_CONSTANTS.CURRENT_RANGE.OVERLOAD),
            short: peekValueInRange(STORAGE_CONSTANTS.CURRENT_RANGE.SHORT),
        };

        this.matrixListenerOff = null;
        this.firstPulseDelayMs = 300 + STORAGE_CONSTANTS.TAMPER_DEBOUNCE + 80;
        this.hasPower = true;
        this.isShorted = false;
        this.silentAck = false;
        this.driverError = null;
        this.suppressTamperPulse = false;
        this.keyLeakOnGnd = false;
        this.keyStuckOnOff = false;
        this.noPowerTargets = new Set();
        this.shortTargets = new Set();
        this.runningTargets = new Set();
        this._voltageDropped = false;
    }

    /**
     * Включает или отключает питание всей матрицы моторов секции (моделирует `ACTUATOR_NO_POWER` на Step 2).
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setPower(enabled = true) {
        this.hasPower = Boolean(enabled);
        return this;
    }

    /**
     * Включает или отключает глобальное короткое замыкание на Step 1 для всех моторов матрицы.
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setShortCircuit(enabled = true) {
        this.isShorted = Boolean(enabled);
        return this;
    }

    /**
     * Устанавливает или снимает обрыв питания для конкретной ячейки по её линейному индексу (`ACTUATOR_NO_POWER`).
     * @param {number} target Линейный индекс ячейки
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setCellNoPower(target, enabled = true) {
        if (enabled) this.noPowerTargets.add(target);
        else this.noPowerTargets.delete(target);
        return this;
    }

    /**
     * Задаёт список линейных индексов ячеек с обрывом питания мотора (`ACTUATOR_NO_POWER`).
     * @param {number[]} [targets=[]]
     * @returns {this}
     */
    setNoPowerTargets(targets = []) {
        this.noPowerTargets = new Set(Array.isArray(targets) ? targets : []);
        return this;
    }

    /**
     * Устанавливает или снимает короткое замыкание для конкретной ячейки по её линейному индексу (`ACTUATOR_SHORT_CIRCUIT`).
     * @param {number} target Линейный индекс ячейки
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setCellShortCircuit(target, enabled = true) {
        if (enabled) this.shortTargets.add(target);
        else this.shortTargets.delete(target);
        return this;
    }

    /**
     * Задаёт список линейных индексов ячеек с коротким замыканием на Step 1 (`ACTUATOR_SHORT_CIRCUIT`).
     * @param {number[]} [targets=[]]
     * @returns {this}
     */
    setShortTargets(targets = []) {
        this.shortTargets = new Set(Array.isArray(targets) ? targets : []);
        return this;
    }

    /**
     * Эмулирует пробой верхнего ключа матрицы: появление рабочего тока `CURR.workOk` уже на Step 1 (только GND, `IO_PORT_ERR`).
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setKeyLeakOnGnd(enabled = true) {
        this.keyLeakOnGnd = Boolean(enabled);
        return this;
    }

    /**
     * Эмулирует пробой нижнего ключа при отключении мотора: сохранение рабочего тока `CURR.workOk` после `Off(step: 1)` (`ACTUATOR_SHORT_CIRCUIT`).
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setKeyStuckOnOff(enabled = true) {
        this.keyStuckOnOff = Boolean(enabled);
        return this;
    }

    /**
     * Подавляет подтверждение команд драйвера матрицы в `${matrixCtrlChannel}-value` (моделирует `IO_TIMEOUT`).
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setSilentAck(enabled = true) {
        this.silentAck = Boolean(enabled);
        return this;
    }

    /**
     * Задаёт текст ошибки драйвера матрицы, возвращаемый в поле `error` ответа (`IO_DRIVER_ERR`).
     * @param {string|null} [error=null]
     * @returns {this}
     */
    setDriverError(error = null) {
        this.driverError = error;
        return this;
    }

    /**
     * Подавляет генерацию импульсов тампера при вращении мотора (моделирует заклинивание спирали `ERR_TAMPER`).
     * @param {boolean} [enabled=true]
     * @returns {this}
     */
    setSuppressTamperPulse(enabled = true) {
        this.suppressTamperPulse = Boolean(enabled);
        return this;
    }

    /**
     * Настраивает тайминги вращения спирали.
     * @param {{ firstPulseDelayMs?: number }} [opts]
     * @returns {this}
     */
    setTimings({ firstPulseDelayMs } = {}) {
        if (typeof firstPulseDelayMs === 'number') this.firstPulseDelayMs = firstPulseDelayMs;
        return this;
    }

    /**
     * Проверяет, активно ли короткое замыкание для указанной ячейки `target`.
     * @param {number} target Линейный индекс ячейки
     * @returns {boolean}
     */
    isCellShorted(target) {
        return this.isShorted || this.shortTargets.has(target);
    }

    /**
     * Проверяет, подано ли питание на мотор указанной ячейки `target`.
     * @param {number} target Линейный индекс ячейки
     * @returns {boolean}
     */
    isCellPowered(target) {
        return this.hasPower && !this.noPowerTargets.has(target);
    }

    /**
     * Проверяет, вращается ли мотор ячейки `target` с генерацией импульсов тампера.
     * @param {number} target Линейный индекс ячейки
     * @returns {boolean}
     */
    isCellRunning(target) {
        return this.runningTargets.has(target) && !this.suppressTamperPulse;
    }

    /**
     * Инициализация штатных начальных показаний датчиков спирального хранилища в покое (IDLE)
     * и подключение базового авто-ACK для канала управления матрицей `matrixCtrlChannel`.
     */
    seedDefaultHardware() {
        const tamperChannels = this.channels?.spiralTamperChannels ?? [];
        const rowsCount = tamperChannels.length || (this.size?.rows ?? 8);

        const initial = {};
        if (this.channels?.current) initial[this.channels.current] = this.CURR.idle;
        if (this.channels?.voltage) initial[this.channels.voltage] = NOMINAL_VOLTAGE;
        if (this.channels?.short) initial[this.channels.short] = 0;
        if (this.channels?.psuWork) initial[this.channels.psuWork] = 1;
        if (this.channels?.monSpirals) initial[this.channels.monSpirals] = null;

        for (let r = 0; r < rowsCount; r++) {
            const chName = tamperChannels[r];
            if (chName) {
                initial[chName] = STORAGE_CONSTANTS.TAMPER_ON;
            }
        }

        this.proxy.seed(initial);

        if (this.channels?.matrixCtrlChannel && !this.matrixListenerOff) {
            this.attachMatrixBehavior();
        }
    }

    /**
     * Устанавливает состояние концевика тампера для указанного ряда (`TAMPER_ON = 0`, `TAMPER_OFF = 1`).
     * @param {number} row Индекс ряда (0-based)
     * @param {boolean} isOn `true` — спираль в исходном положении (`TAMPER_ON`), `false` — разомкнут (`TAMPER_OFF`)
     * @param {{ emit?: boolean }} [opts]
     */
    setRowTamper(row, isOn, { emit = true } = {}) {
        const val = isOn ? STORAGE_CONSTANTS.TAMPER_ON : STORAGE_CONSTANTS.TAMPER_OFF;
        this.proxy.inject(this.channels.spiralTamperChannels[row], val, { emit });
    }

    /**
     * Генерирует одиночный импульс оборота спирали (`TAMPER_OFF` -> пауза `pulseOffMs` -> `TAMPER_ON`).
     * @param {number} row Индекс ряда (0-based)
     * @param {number} [pulseOffMs=15] Длительность размыкания концевика в мс
     * @returns {Promise<void>}
     */
    async pulseRowTamper(row, pulseOffMs = 15) {
        this.setRowTamper(row, false, { emit: true });
        if (pulseOffMs > 0) {
            await this._delay(pulseOffMs);
        }
        this.setRowTamper(row, true, { emit: true });
    }

    /**
     * Настраивает реакцию драйвера матрицы `matrixCtrlChannel` на вызовы `MotorStep` с учётом ООП-состояния.
     * @param {{ onMotorFullStart?: ((target: number) => void) | null }} [opts]
     * @returns {() => void} Функция отписки слушателя канала
     */
    attachMatrixBehavior({ onMotorFullStart = null } = {}) {
        if (this.matrixListenerOff) {
            this.matrixListenerOff();
            this.matrixListenerOff = null;
        }

        this.matrixListenerOff = this.proxy.onSet(this.channels.matrixCtrlChannel, (payload) => {
            if (this.silentAck) return;

            queueMicrotask(() => {
                if (this.driverError) {
                    this.proxy.emitChannelValue(this.channels.matrixCtrlChannel, { error: this.driverError });
                    return;
                }

                this.proxy.emitChannelValue(this.channels.matrixCtrlChannel, { ok: true, cmd: payload });
                this._handleMatrixCommand(payload, onMotorFullStart);
            });
        });

        return this.matrixListenerOff;
    }

    /**
     * Диспетчеризует команду драйвера матрицы по типу операции (`On` / `Off`).
     * @param {{ target?: number, cmd?: string, args?: Array<{ step?: number }> }} payload
     * @param {((target: number) => void) | null} onMotorFullStart
     */
    _handleMatrixCommand(payload, onMotorFullStart) {
        if (!payload || typeof payload !== 'object') return;
        const { target, cmd, args } = payload;
        const step = args?.[0]?.step;

        if (cmd === 'On') {
            this._handleMotorOn(target, step, onMotorFullStart);
        } else if (cmd === 'Off') {
            this._handleMotorOff(target, step);
        }
    }

    /**
     * Обрабатывает двухшаговое включение мотора ячейки (`step: 1` — GND, `step: 2` — V+).
     * @param {number | undefined} target Линейный индекс ячейки
     * @param {number | undefined} step Номер шага коммутации (1 или 2)
     * @param {((target: number) => void) | null} onMotorFullStart
     */
    _handleMotorOn(target, step, onMotorFullStart) {
        if (step === 1) {
            if (this.isCellShorted(target)) {
                this._voltageDropped = true;
                this.setCurrent(this.CURR.short);
                this.setVoltage(COMMON_CONSTANTS.MIN_VOLTAGE - 2);
                return;
            }
            this.setCurrent(this.keyLeakOnGnd ? this.CURR.workOk : this.CURR.idle);
            return;
        }

        if (step === 2) {
            if (!this.isCellPowered(target)) {
                this.runningTargets.delete(target);
                this.setCurrent(this.CURR.idle);
                return;
            }
            this.runningTargets.add(target);
            this.setCurrent(this.CURR.workOk);
            onMotorFullStart?.(target);
        }
    }

    /**
     * Обрабатывает двухшаговое отключение мотора ячейки (`Off`), восстанавливая напряжение ИП после КЗ.
     * @param {number | undefined} target Линейный индекс ячейки
     * @param {number | undefined} step Номер шага отключения (1 или 2)
     */
    _handleMotorOff(target, step) {
        this.runningTargets.delete(target);
        if (this._voltageDropped) {
            this._voltageDropped = false;
            this.setVoltage(NOMINAL_VOLTAGE);
        }
        const nextCurrent = step === 1 && this.keyStuckOnOff ? this.CURR.workOk : this.CURR.idle;
        this.setCurrent(nextCurrent);
    }

    /**
     * Автоматическая симуляция вращения спирали:
     * - если `rotationsCount` задан конечным числом — выполняет до `rotationsCount` оборотов;
     * - если `rotationsCount = Infinity` — генерирует импульсы тампера реактивно, пока мотор ячейки включён (`isCellRunning`).
     * @param {{ cols?: number, rotationsCount?: number, firstPulseDelayMs?: number, betweenPulsesMs?: number }} [opts]
     * @returns {() => void} Функция отписки слушателя канала
     */
    simulateRotations({
        cols = this.size?.cols ?? 12,
        rotationsCount = Infinity,
        firstPulseDelayMs = this.firstPulseDelayMs,
        betweenPulsesMs = 40,
    } = {}) {
        const isFiniteCount = Number.isFinite(rotationsCount);
        return this.attachMatrixBehavior({
            onMotorFullStart: async (unitIndex) => {
                const row = Math.floor(unitIndex / cols);
                await this._delay(firstPulseDelayMs);
                for (let i = 0; i < rotationsCount && this.isCellRunning(unitIndex); i++) {
                    await this.pulseRowTamper(row, 15);
                    if (i < rotationsCount - 1) {
                        await this._delay(isFiniteCount ? betweenPulsesMs : firstPulseDelayMs);
                    }
                }
            },
        });
    }

    /**
     * Единый полиморфный метод запуска симуляции (`IMatrixCtrlDevice`).
     * @param {Parameters<SpiralSection['simulateRotations']>[0]} [opts]
     */
    simulate(opts) {
        return this.simulateRotations(opts);
    }

    /**
     * Возвращает текущие показания каналов тока и напряжения секции.
     * @returns {{ current: unknown, voltage: unknown }}
     */
    getState() {
        return {
            current: this.proxy?.GetValue(this.channels?.current),
            voltage: this.proxy?.GetValue(this.channels?.voltage),
        };
    }

    /**
     * Отписывает слушатель канала матрицы, очищает активные моторы и останавливает все таймеры.
     */
    cleanup() {
        if (this.matrixListenerOff) {
            this.matrixListenerOff();
            this.matrixListenerOff = null;
        }
        this.runningTargets.clear();
        super.cleanup();
    }

    /**
     * Полный сброс состояния и таймеров спиральной секции.
     */
    reset() {
        this.cleanup();
    }
}

module.exports = { SpiralSection };
