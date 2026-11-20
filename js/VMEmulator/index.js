const { DeviceEmulator } = require('./js/DeviceEmulator.js');
const { BaseHardwareUnit } = require('./js/BaseHardwareUnit.js');
const { Lift } = require('./hardware/Lift.js');
const { Matrix } = require('./hardware/Matrix.js');
const { SpiralSection } = require('./js/sections/SpiralSection.js');
const { CellSection } = require('./js/sections/CellSection.js');
const { BitMask } = require('./js/utils/BitMask.js');
const {
    peekValueInRange,
    getRangeAbove,
    getRangeBelow,
} = require('./js/utils/emuUtils.js');
const {
    LIFT_CONSTANTS,
    STORAGE_CONSTANTS,
    COMMON_CONSTANTS,
    FAULTS,
    CELL_CONSTANTS,
    CELL_FAULTS,
    BOX_CONSTANTS,
} = require('./js/constants.js');

module.exports = {
    // Фасад и база
    DeviceEmulator,
    BaseHardwareUnit,

    // Hardware
    Lift,
    Matrix,

    // Sections
    SpiralSection,
    CellSection,

    // Utils
    BitMask,
    peekValueInRange,
    getRangeAbove,
    getRangeBelow,

    // Constants
    LIFT_CONSTANTS,
    STORAGE_CONSTANTS,
    COMMON_CONSTANTS,
    FAULTS,
    CELL_CONSTANTS,
    CELL_FAULTS,
    BOX_CONSTANTS,
};
