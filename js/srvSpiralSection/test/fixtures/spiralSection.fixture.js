'use strict';

const { SpiralSectionState } = require('../../js/srvSpiralSectionStates');
const { BOX_CONSTANTS, STORAGE_CONSTANTS } = require('../../js/SpiralSectionConstants');

/**
 * @typedef {import('../../../srvStatesController/ts/IMachineConfig').MachineConfig} MachineConfig
 * @typedef {import('../../../srvStatesController/ts/IMachineConfig').SectionConfig} SectionConfig
 */

/**
 * Фабрика конфигурации каналов лифта для модульных тестов ClassSpiralSectionLift.
 *
 * @param {object} [overrides]
 */
function createLiftChannelsFixture(overrides = {}) {
    return {
        liftMotorCtrl: 'lift-motor-ctrl',
        liftBottomTamper: 'lift-bottom',
        liftTopTamper: 'lift-top',
        liftLevelSensor: 'lift-level',
        current: 'psu-current',
        voltage: 'psu-voltage',
        short: 'psu-short',
        psuWork: 'psu-work',
        ...overrides,
    };
}

/**
 * Фабрика конфигурации каналов хранилища для модульных тестов ClassSpiralSectionStorage.
 *
 * @param {object} [opts]
 * @param {number} [opts.rows=4]
 * @param {object} [opts.overrides]
 */
function createStorageChannelsFixture({ rows = 4, overrides = {} } = {}) {
    return {
        matrixCtrlChannel: 'matrix-ctrl',
        spiralTamperChannels: Array.from({ length: rows }, (_, i) => `tamper-row-${i}`),
        current: 'psu-current',
        voltage: 'psu-voltage',
        short: 'psu-short',
        psuWork: 'psu-work',
        ...overrides,
    };
}

/**
 * Создает валидный объект MachineConfig для тестирования спиральной секции
 * в соответствии с актуальной JSON-схемой.
 *
 * @param {object} [opts]
 * @param {string} [opts.id='1']
 * @param {number} [opts.rows=4]
 * @param {number} [opts.cols=4]
 * @param {string} [opts.powerBus='BUS-1']
 * @returns {MachineConfig}
 */
function createSpiralMachineConfig({ id = '1', rows = 4, cols = 4, powerBus = 'BUS-1' } = {}) {
    const liftCh = createLiftChannelsFixture();
    const storageCh = createStorageChannelsFixture({ rows });

    return /** @type {MachineConfig} */ (/** @type {unknown} */ ({
        Global: {
            ID: 'TestMachine',
            Model: 'SpiralModel',
            StartDate: '2026-11-11',
        },
        Power: {
            Bus: [
                {
                    ID: powerBus,
                    Voltage: 24,
                    PSU: 'PWR3',
                    UPS: [],
                },
            ],
            PSU: [],
            UPS: [],
        },
        Sections: [
            {
                ID: id,
                Name: `Machine-${id}-spiral`,
                Type: 'SPIRAL',
                Rows: rows,
                Cols: cols,
                PowerBus: powerBus,
                Channels: {
                    Door: { Sensor: 'door-channel' },
                    DeliveryBox: {
                        Lock: 'box-lock',
                        Optic: 'box-optic',
                        Monitoring: 'mon-box',
                    },
                    Storage: {
                        MatrixCtrl: storageCh.matrixCtrlChannel,
                        Tamper: storageCh.spiralTamperChannels,
                        Monitoring: 'mon-spirals',
                    },
                    Lift: {
                        MotorCtrl: liftCh.liftMotorCtrl,
                        LevelSensor: liftCh.liftLevelSensor,
                        BottomTamper: liftCh.liftBottomTamper,
                        TopTamper: liftCh.liftTopTamper,
                        Monitoring: 'mon-lift',
                    },
                    Power: {
                        Current: liftCh.current,
                        Voltage: liftCh.voltage,
                        PsuWork: liftCh.psuWork,
                        Short: liftCh.short,
                    },
                },
            },
        ],
    }));
}

/**
 * Фабрика цифрового двойника SpiralSectionState для модульных тестов.
 *
 * @param {object} [opts]
 * @param {string} [opts.name='spiral-test']
 * @param {string} [opts.type='SPIRAL']
 * @param {number} [opts.rows=4]
 * @param {number} [opts.cols=4]
 * @returns {SpiralSectionState}
 */
function createMockSectionState({ name = 'spiral-test', type = 'SPIRAL', rows = 4, cols = 4 } = {}) {
    return new SpiralSectionState({
        Name: name,
        Type: type,
        Rows: rows,
        Cols: cols,
        IOList: [],
    });
}

/**
 * Генерирует словарь начальных значений каналов для ProxyChannelStub.
 *
 * @param {MachineConfig} config
 * @param {Record<string, unknown>} [overrides]
 * @returns {Record<string, unknown>}
 */
function createInitialChannelsState(config, overrides = {}) {
    /** @type {SectionConfig} */
    const sec = config.Sections[0];
    const ch = /** @type {NonNullable<SectionConfig['Channels']>} */ (sec.Channels);

    /** @type {Record<string, unknown>} */
    const initial = {
        [ch.Door.Sensor]: BOX_CONSTANTS.DOOR_CLOSED,
        [ch.DeliveryBox.Optic]: BOX_CONSTANTS.BOX_CLOSED,
        [ch.DeliveryBox.Lock]: BOX_CONSTANTS.UNLOCK_OFF,
        [ch.DeliveryBox.Monitoring]: 0,
        [ch.Storage.Monitoring]: null,
        [ch.Lift.Monitoring]: null,
        [ch.Lift.MotorCtrl]: 'STOP',
        [ch.Lift.BottomTamper]: 1,
        [ch.Lift.TopTamper]: 0,
        [ch.Lift.LevelSensor]: 0,
        [ch.Power.Current]: 0,
        [ch.Power.Voltage]: 24,
        [ch.Power.PsuWork]: 1,
        [ch.Power.Short]: 0,
        ...overrides,
    };

    for (const tamper of ch.Storage.Tamper) {
        if (initial[tamper] === undefined) {
            initial[tamper] = STORAGE_CONSTANTS.TAMPER_ON;
        }
    }

    return initial;
}

module.exports = {
    createSpiralMachineConfig,
    createLiftChannelsFixture,
    createStorageChannelsFixture,
    createMockSectionState,
    createInitialChannelsState,
};
