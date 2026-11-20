'use strict';

const {
    createSpiralMachineConfig,
    createLiftChannelsFixture,
    createStorageChannelsFixture,
    createMockSectionState,
    createInitialChannelsState,
} = require('../fixtures/spiralSection.fixture');

/**
 * @typedef {import('../../../srvStatesController/ts/IMachineConfig').MachineConfig} MachineConfig
 * @typedef {import('../../../srvStatesController/ts/IMachineConfig').SectionConfig} SectionConfig
 * @typedef {import('../../js/srvSpiralSectionStates').SpiralSectionState} SpiralSectionState
 */

/**
 * Создает mock-объект StatesController с актуальной структурой Config, States и Bus.
 *
 * @param {object} [params]
 * @param {string} [params.sectionId='1']
 * @param {MachineConfig} [params.config]
 * @param {SpiralSectionState} [params.sectionState]
 * @param {{ Voltage: string, Current: string, PSU: string } | null} [params.busState]
 */
function createMockStatesController({ sectionId = '1', config, sectionState, busState = null } = {}) {
    const conf = config ?? createSpiralMachineConfig({ id: sectionId });
    const sec = conf.Sections.find((s) => s.ID == sectionId) ?? conf.Sections[0];

    const secState = sectionState ?? createMockSectionState({
        name: sec.Name,
        type: 'SPIRAL',
        rows: sec.Rows,
        cols: sec.Cols,
    });
    secState.ID = sectionId;

    const defaultBus = busState ?? {
        Voltage: 'OK',
        Current: 'OK',
        PSU: 'OK',
    };

    return {
        Machine: {
            Config: conf,
            States: {
                Sections: [secState],
                Bus: [defaultBus],
            },
            Monitoring: {
                Raw: {
                    Sections: [
                        {
                            ID: sectionId,
                            Name: sec.Name,
                            Type: 'SPIRAL',
                            Box: 0,
                            Lift: 0,
                            Spirals: 0,
                        },
                    ],
                },
            },
        },
    };
}

module.exports = {
    createSpiralMachineConfig,
    createLiftChannelsFixture,
    createStorageChannelsFixture,
    createMockSectionState,
    createInitialChannelsState,
    createMockStatesController,
};
