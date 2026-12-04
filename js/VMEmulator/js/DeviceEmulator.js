const { BOX_CONSTANTS, LIFT_CONSTANTS } = require('./constants.js');
const { Lift } = require('../hardware/Lift.js');
const { SpiralSection } = require('./sections/SpiralSection.js');
const { CellSection } = require('./sections/CellSection.js');

/**
 * Приводит вложенный формат MachineConfig.Sections[i].Channels (PascalCase)
 * к внутреннему формату подсистем эмулятора, сохраняя совместимость с camelCase.
 * @param {Record<string, any>} channels
 */
function normalizeChannels(channels) {
    if (!channels || (!channels.Door && !channels.Lift && !channels.Storage && !channels.DeliveryBox)) {
        return channels;
    }
    const power = channels.Power ?? {};
    return {
        door: channels.Door?.Sensor,
        boxChannels: channels.DeliveryBox
            ? { lock: channels.DeliveryBox.Lock, optic: channels.DeliveryBox.Optic }
            : undefined,
        storageChannels: channels.Storage
            ? {
                  matrixCtrlChannel: channels.Storage.MatrixCtrl,
                  spiralTamperChannels: channels.Storage.Tamper,
                  current: power.Current,
                  voltage: power.Voltage,
                  short: power.Short,
                  psuWork: power.PsuWork,
              }
            : undefined,
        liftChannels: channels.Lift
            ? {
                  liftMotorCtrl: channels.Lift.MotorCtrl,
                  liftLevelSensor: channels.Lift.LevelSensor,
                  liftBottomTamper: channels.Lift.BottomTamper,
                  liftTopTamper: channels.Lift.TopTamper,
                  current: power.Current,
                  voltage: power.Voltage,
                  short: power.Short,
                  psuWork: power.PsuWork,
              }
            : undefined,
    };
}

const DEFAULT_SIM_FLAGS = {
    liftStepIntervalMs: LIFT_CONSTANTS.ELEVATE_NEXT_AVG_TIME,
    spiralFirstPulseDelayMs: 880,
    boxOpenDelayMs: 60,
    boxHoldOpenMs: 360,
    silentAck: false,
    driverError: null,
    liftNoPower: false,
    liftShortOnStart: false,
    spiralNoPower: false,
    spiralNoPowerTargets: [],
    spiralShortOnStep1: false,
    spiralShortTargets: [],
    suppressLevelSensor: false,
    suppressTamperPulse: false,
    suppressBoxOpen: false,
    initialLiftLevel: 0,
    keyLeakOnGnd: false,
    keyStuckOnOff: false,
    autoUnlockDoor: true,
    cellUnlockDelayMs: 50,
    cellAutoCloseAfterMs: null,
};

/**
 * Единая точка входа эмулятора вендингового аппарата поверх ProxyChannelStub.
 */
class DeviceEmulator {
    /**
     * @param {object} params
     * @param {import('../../../tests/helpers/ProxyChannelStub.js').ProxyChannelStub} params.ProxyCh
     * @param {Record<string, any>} params.channels
     * @param {{ rows: number, cols: number }} [params.size={ rows: 8, cols: 12 }]
     */
    constructor({ ProxyCh, channels, size = { rows: 8, cols: 12 }, advOpts = {} }) {
        this.proxy = ProxyCh;
        const normalized = normalizeChannels(channels);
        this.ch = normalized;
        this.size = size;
        this.flags = { ...DEFAULT_SIM_FLAGS };
        this._simTimers = new Set();
        this._boxListenerOff = null;

        if (normalized?.liftChannels) {
            this.lift = new Lift({
                proxy: this.proxy,
                channels: normalized.liftChannels,
            });
        }

        if (normalized?.storageChannels) {
            this.spiralSection = new SpiralSection({
                proxy: this.proxy,
                channels: normalized.storageChannels,
                size: this.size,
            });
        }

        if (normalized?.cellChannels) {
            this.cellSection = new CellSection({
                proxy: this.proxy,
                channels: normalized.cellChannels,
                size: this.size,
                advOpts,
            });
        }
    }

    /**
     * Активное матричное устройство секции (`SpiralSection` или `CellSection`), реализующее `IMatrixCtrlDevice`.
     */
    get matrixDevice() {
        return this.spiralSection ?? this.cellSection ?? null;
    }

    _delay(ms) {
        return new Promise((res) => {
            const t = setTimeout(() => {
                this._simTimers.delete(t);
                res();
            }, ms);
            this._simTimers.add(t);
        });
    }

    /**
     * Инициализирует все подключенные подсистемы штатными показаниями датчиков в состоянии покоя.
     * @param {Record<string, unknown>} [overrides]
     */
    seedDefaults(overrides = {}) {
        this.lift?.seedDefaultHardware();
        this.spiralSection?.seedDefaultHardware();
        this.cellSection?.seedDefaultHardware();

        const boxInitial = {};
        if (this.ch?.door) {
            boxInitial[this.ch.door] = BOX_CONSTANTS.DOOR_CLOSED;
        }
        if (this.ch?.boxChannels?.optic) {
            boxInitial[this.ch.boxChannels.optic] = BOX_CONSTANTS.BOX_CLOSED;
        }
        if (this.ch?.boxChannels?.lock) {
            boxInitial[this.ch.boxChannels.lock] = BOX_CONSTANTS.UNLOCK_OFF;
        }
        this.proxy.seed({ ...boxInitial, ...overrides });
        return this;
    }

    /**
     * Применяет параметры и флаги аварий к ООП-моделям Lift и SpiralSection без переподписки слушателей.
     * @param {Record<string, any>} [patch]
     */
    configure(patch = {}) {
        Object.assign(this.flags, patch);
        const f = this.flags;

        if (this.lift) {
            if ('initialLiftLevel' in patch) {
                this.lift.setLevel(f.initialLiftLevel);
            }
            this.lift
                .setPower(!f.liftNoPower)
                .setShortCircuit(f.liftShortOnStart)
                .setSuppressLevelSensor(f.suppressLevelSensor)
                .setTimings({
                    stepIntervalMs: f.liftStepIntervalMs,
                });
        }

        if (this.matrixDevice) {
            this.matrixDevice
                .setPower(!f.spiralNoPower)
                .setShortCircuit(f.spiralShortOnStep1)
                .setNoPowerTargets(f.spiralNoPowerTargets)
                .setShortTargets(f.spiralShortTargets)
                .setKeyLeakOnGnd(f.keyLeakOnGnd)
                .setKeyStuckOnOff(f.keyStuckOnOff);
        }

        if (this.spiralSection) {
            this.spiralSection
                .setSilentAck(f.silentAck)
                .setDriverError(f.driverError)
                .setSuppressTamperPulse(f.suppressTamperPulse)
                .setTimings({
                    firstPulseDelayMs: f.spiralFirstPulseDelayMs,
                });
        }

        if (this.cellSection) {
            this.cellSection
                .setAutoUnlockDoor(f.autoUnlockDoor)
                .setTimings({
                    unlockDelayMs: f.cellUnlockDelayMs,
                    autoCloseAfterMs: f.cellAutoCloseAfterMs,
                });
        }

        return this;
    }

    /**
     * Подключает непрерывную реактивную симуляцию спиральной секции (Lift + SpiralSection + DeliveryBox).
     * @param {Record<string, any>} [opts]
     */
    attachSectionSimulation(opts = {}) {
        this.flags = { ...DEFAULT_SIM_FLAGS };
        this.configure({ initialLiftLevel: opts.initialLiftLevel ?? 0, ...opts });

        this.lift?.simulateTravel();
        this.matrixDevice?.simulate();

        if (this._boxListenerOff) {
            this._boxListenerOff();
            this._boxListenerOff = null;
        }
        if (this.ch?.boxChannels?.lock && this.ch?.boxChannels?.optic) {
            this._boxListenerOff = this.proxy.onSet(this.ch.boxChannels.lock, (val) => {
                if (val !== BOX_CONSTANTS.UNLOCK_ON || this.flags.suppressBoxOpen) return;
                this._delay(this.flags.boxOpenDelayMs)
                    .then(() => {
                        this.proxy.inject(this.ch.boxChannels.optic, 0, { emit: true });
                        return this._delay(this.flags.boxHoldOpenMs);
                    })
                    .then(() => {
                        this.proxy.inject(this.ch.boxChannels.optic, BOX_CONSTANTS.BOX_CLOSED, { emit: true });
                    });
            });
        }

        return this;
    }

    getState() {
        return {
            lift: this.lift?.getState?.(),
            storage: this.spiralSection?.getState?.(),
            cell: this.cellSection?.getState?.(),
        };
    }

    cleanup() {
        if (this._boxListenerOff) {
            this._boxListenerOff();
            this._boxListenerOff = null;
        }
        for (const t of this._simTimers) {
            clearTimeout(t);
        }
        this._simTimers.clear();
        this.lift?.cleanup();
        this.spiralSection?.cleanup();
        this.cellSection?.cleanup();
    }

    reset() {
        this.cleanup();
        this.cellSection?.reset();
    }
}

module.exports = { DeviceEmulator };
