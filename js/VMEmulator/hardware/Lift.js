const { BaseHardwareUnit } = require('../js/BaseHardwareUnit.js');
const { LIFT_CONSTANTS, COMMON_CONSTANTS } = require('../js/constants.js');
const { peekValueInRange } = require('../js/utils/emuUtils.js');

/**
 * Эмулятор подсистемы лифта (Lift) поверх ProxyChannelStub.
 */
class Lift extends BaseHardwareUnit {
    /**
     * @param {object} params
     * @param {import('../../../tests/helpers/ProxyChannelStub.js').ProxyChannelStub} params.proxy
     * @param {import('../../srvSpiralSection/js/srvSpiralSectionLift.js').TypeSpiralSectionLiftChannels} params.channels
     */
    constructor({ proxy, channels }) {
        super({ proxy, channels, currentSamples: 5, voltageSamples: 4 });

        this.CURR = {
            idle: peekValueInRange(LIFT_CONSTANTS.CURRENT_RANGE.IDLE),
            workOk: peekValueInRange(LIFT_CONSTANTS.CURRENT_RANGE.WORK_OK),
            overload: peekValueInRange(LIFT_CONSTANTS.CURRENT_RANGE.OVERLOAD),
            short: peekValueInRange(LIFT_CONSTANTS.CURRENT_RANGE.SHORT),
        };

        this.motorListenerOff = null;
        this.level = 0;
        this.stepIntervalMs = LIFT_CONSTANTS.ELEVATE_NEXT_AVG_TIME;
        this.hasPower = true;
        this.isShorted = false;
        this.stuckOnStop = false;
        this.suppressLevelSensor = false;
        this.elevating = false;
        this._moveController = null;
    }

    _cancelMove() {
        this._moveController?.abort();
        this._moveController = null;
    }

    setPower(enabled = true) {
        this.hasPower = Boolean(enabled);
        if (!this.hasPower) {
            this.elevating = false;
            this.setCurrent(this.CURR.idle);
        }
        return this;
    }

    setShortCircuit(enabled = true) {
        this.isShorted = Boolean(enabled);
        if (this.isShorted) {
            this.elevating = false;
        }
        return this;
    }

    setStuckOnStop(enabled = true) {
        this.stuckOnStop = Boolean(enabled);
        return this;
    }

    setSuppressLevelSensor(enabled = true) {
        this.suppressLevelSensor = Boolean(enabled);
        return this;
    }

    setLevel(level) {
        this.level = Math.max(0, Number(level) || 0);
        if (this.proxy && this.channels?.liftBottomTamper) {
            this.setBottomTamper(this.level === 0, { emit: false });
        }
        return this;
    }

    setTimings({ stepIntervalMs } = {}) {
        if (typeof stepIntervalMs === 'number') this.stepIntervalMs = stepIntervalMs;
        return this;
    }

    isLiftMoving(expectedCmd) {
        const currentCmd = this.proxy.GetValue(this.channels.liftMotorCtrl);
        const cmdMatches = expectedCmd ? currentCmd === expectedCmd : currentCmd !== 'STOP';
        return this.elevating && this.hasPower && !this.isShorted && cmdMatches;
    }

    /**
     * Начальная инициализация каналов лифта (по умолчанию на 0-м уровне, мотор выключен, ток IDLE, 24V).
     * @param {{ atBottom?: boolean }} [opts]
     */
    seedDefaultHardware({ atBottom = true } = {}) {
        const initial = {};
        if (this.channels?.liftMotorCtrl) {
            initial[this.channels.liftMotorCtrl] = 'STOP';
        }
        if (this.channels?.liftBottomTamper) {
            initial[this.channels.liftBottomTamper] = atBottom
                ? LIFT_CONSTANTS.LIFT_BOTTOM_TAMPER_ON
                : LIFT_CONSTANTS.LIFT_BOTTOM_TAMPER_OFF;
        }
        if (this.channels?.liftTopTamper) {
            initial[this.channels.liftTopTamper] = LIFT_CONSTANTS.LIFT_BOTTOM_TAMPER_OFF;
        }
        if (this.channels?.liftLevelSensor) {
            initial[this.channels.liftLevelSensor] = LIFT_CONSTANTS.LIFT_LEVEL_OFF;
        }
        if (this.channels?.current) {
            initial[this.channels.current] = this.CURR.idle;
        }
        if (this.channels?.voltage) {
            initial[this.channels.voltage] = LIFT_CONSTANTS.WORK_VOLTAGE;
        }
        if (this.channels?.short) {
            initial[this.channels.short] = 0;
        }
        if (this.channels?.psuWork) {
            initial[this.channels.psuWork] = 1;
        }
        this.proxy.seed(initial);
    }

    setBottomTamper(isOn, { emit = true } = {}) {
        const val = isOn
            ? LIFT_CONSTANTS.LIFT_BOTTOM_TAMPER_ON
            : LIFT_CONSTANTS.LIFT_BOTTOM_TAMPER_OFF;
        this.proxy.inject(this.channels.liftBottomTamper, val, { emit });
    }

    setLevelSensor(isOn, { emit = true } = {}) {
        const val = isOn
            ? LIFT_CONSTANTS.LIFT_LEVEL_ON
            : LIFT_CONSTANTS.LIFT_LEVEL_OFF;
        this.proxy.inject(this.channels.liftLevelSensor, val, { emit });
    }

    triggerTopTamper() {
        this.proxy.inject(this.channels.liftTopTamper, LIFT_CONSTANTS.LIFT_BOTTOM_TAMPER_ON, { emit: true });
    }

    async pulseLevelSensor(pulseWidthMs = 15, signal) {
        this.setLevelSensor(false, { emit: true });
        this.setLevelSensor(true, { emit: true });
        if (pulseWidthMs > 0) {
            const completed = await this._delay(pulseWidthMs, signal);
            if (!completed) return false;
        }
        this.setLevelSensor(false, { emit: true });
        return true;
    }

    /**
     * Авто-реакция привода лифта на команды `liftMotorCtrl` с учётом ООП-состояния (`hasPower`, `isShorted`, `stuckOnStop`).
     */
    attachMotorBehavior({ onStartMove = null } = {}) {
        if (this.motorListenerOff) {
            this.motorListenerOff();
            this.motorListenerOff = null;
        }

        this.motorListenerOff = this.proxy.onSet(this.channels.liftMotorCtrl, (cmd) => {
            if (cmd === 'UP' || cmd === 'DOWN') {
                this._cancelMove();
                if (cmd === 'UP') {
                    this.setBottomTamper(false, { emit: true });
                }
                if (this.isShorted) {
                    this.elevating = false;
                    this.setCurrent(this.CURR.idle);
                    this.setVoltage(COMMON_CONSTANTS.MIN_VOLTAGE - 2);
                    return;
                }
                if (!this.hasPower) {
                    this.elevating = false;
                    this.setCurrent(this.CURR.idle);
                    return;
                }
                this.elevating = true;
                this.setCurrent(this.CURR.workOk);
                onStartMove?.(cmd);
            } else if (cmd === 'STOP') {
                this._cancelMove();
                this.elevating = false;
                this.setCurrent(this.stuckOnStop ? this.CURR.workOk : this.CURR.idle);
            }
        });

        return this.motorListenerOff;
    }

    /**
     * Симуляция движения лифта:
     * - если `stepsCount` задан конечным числом — проходит ровно `stepsCount` уровней (и при `reachBottom` замыкает нижний концевик);
     * - если `stepsCount = Infinity` — реактивно движется с отслеживанием `this.level` до команды `STOP` или `level === 0`.
     */
    simulateTravel({
        stepsCount = Infinity,
        reachBottom = !Number.isFinite(stepsCount),
        stepIntervalMs = this.stepIntervalMs,
    } = {}) {
        const isReactive = !Number.isFinite(stepsCount);
        return this.attachMotorBehavior({
            onStartMove: async (cmd) => {
                this._cancelMove();
                this._moveController = new AbortController();
                const { signal } = this._moveController;

                for (let i = 0; i < stepsCount && !signal.aborted && this.isLiftMoving(cmd); i++) {
                    if (!(await this._delay(stepIntervalMs, signal))) return;
                    if (signal.aborted || !this.isLiftMoving(cmd)) return;

                    if (!this.suppressLevelSensor) {
                        if (cmd === 'UP') {
                            this.level++;
                            if (!(await this.pulseLevelSensor(10, signal))) return;
                        } else if (cmd === 'DOWN') {
                            this.level = Math.max(0, this.level - 1);
                            if (isReactive && this.level === 0 && reachBottom) {
                                this.setBottomTamper(true, { emit: true });
                                return;
                            }
                            if (!(await this.pulseLevelSensor(10, signal))) return;
                        }
                    }
                }

                if (!isReactive && reachBottom && cmd === 'DOWN' && !signal.aborted && this.isLiftMoving(cmd)) {
                    this.setBottomTamper(true, { emit: true });
                }
            },
        });
    }

    getState() {
        return {
            level: this.level,
            current: this.proxy?.GetValue(this.channels?.current),
            voltage: this.proxy?.GetValue(this.channels?.voltage),
            liftBottomTamper: this.proxy?.GetValue(this.channels?.liftBottomTamper),
            liftLevelSensor: this.proxy?.GetValue(this.channels?.liftLevelSensor),
        };
    }

    cleanup() {
        this._cancelMove();
        if (this.motorListenerOff) {
            this.motorListenerOff();
            this.motorListenerOff = null;
        }
        this.elevating = false;
        super.cleanup();
    }
}

module.exports = { Lift };
