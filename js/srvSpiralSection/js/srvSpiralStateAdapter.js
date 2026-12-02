"use strict";
/**
 * SpiralStateAdapter.ts
 *
 * Anti-Corruption Layer (ACL) между доменной логикой спиральной секции (srvSpiralSection)
 * и контроллером состояний (srvStatesController).
 *
 * Принципы:
 * 1. Инкапсуляция: код секции оперирует только доменными методами и получает только булевы флаги.
 * 2. Никаких магических строк и приведений `as any`: все поля строго типизированы.
 * 3. Поддержка автономной работы секции при `state == null`.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpiralStateAdapter = void 0;
// @ts-ignore
const SpiralSectionConstants_1 = require("./SpiralSectionConstants");
// Маппинг числовых кодов ошибок в статусы цифрового двойника лифта
const FAULT_TO_LIFT_STATUS = {
    [SpiralSectionConstants_1.FAULTS.BOTTOM_TAMPER_FAIL]: 'ERR_TAMPER',
    [SpiralSectionConstants_1.FAULTS.IO_DRIVER_ERR]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.IO_PORT_ERR]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.LEVEL_SENSOR_FAIL]: 'ERR_LEVEL',
    [SpiralSectionConstants_1.FAULTS.LIFT_NO_POWER]: 'NO_POWER',
    [SpiralSectionConstants_1.FAULTS.LIFT_SHORT_CIRCUIT]: 'SHORT_CIRCUIT',
    [SpiralSectionConstants_1.FAULTS.LIFT_OVERLOAD]: 'OVERLOAD',
    [SpiralSectionConstants_1.FAULTS.LIFT_CTRL_UNDEFINED]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.TAMPER_BAD_POS]: 'ERR_TAMPER',
};
// Маппинг числовых кодов ошибок в статусы люка выдачи
const FAULT_TO_BOX_STATUS = {
    [SpiralSectionConstants_1.FAULTS.IO_DRIVER_ERR]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.IO_PORT_ERR]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.ERR_TAMPER]: 'ERR_MECHANICAL',
};
// Маппинг числовых кодов ошибок в статусы ячеек матрицы
const FAULT_TO_CELL_STATUS = {
    [SpiralSectionConstants_1.FAULTS.ACTUATOR_SHORT_CIRCUIT]: 'ACTUATOR_SHORT_CIRCUIT',
    [SpiralSectionConstants_1.FAULTS.ACTUATOR_NO_POWER]: 'ACTUATOR_NO_POWER',
    [SpiralSectionConstants_1.FAULTS.ERR_TAMPER]: 'ERR_TAMPER',
    [SpiralSectionConstants_1.FAULTS.TAMPER_BAD_POS]: 'ERR_TAMPER_BAD_POS',
    [SpiralSectionConstants_1.FAULTS.IO_DRIVER_ERR]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.IO_PORT_ERR]: 'BLOCKED',
    [SpiralSectionConstants_1.FAULTS.IO_TIMEOUT]: 'BLOCKED',
};
class SpiralStateAdapter {
    #_State;
    #_BusGetter = null;
    // Локальное плоское хранилище для автономного режима (когда state == null)
    #_LiftStatus = 'OK';
    #_LiftAction = 'IDLE';
    #_LiftResource = 'YES';
    #_BoxStatus = 'OK';
    #_BoxAction = 'CLOSED';
    #_BoxResource = 'YES';
    #_DoorState = undefined;
    #_SectionStatus = 'OK';
    #_SectionAction = 'IDLE';
    #_SectionAvailable = 'YES';
    #_Cells = new Map();
    constructor(state, { getBusState, busState } = {}) {
        this.#_State = state ?? null;
        if (typeof getBusState === 'function') {
            this.#_BusGetter = getBusState;
        }
        else if (busState) {
            this.#_BusGetter = () => busState;
        }
    }
    // =========================================================================
    // ЛИФТ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================
    get IsLiftAvailable() {
        const status = this.#_GetLiftStatus();
        return status !== 'SHORT_CIRCUIT' && status !== 'OVERLOAD';
    }
    get IsLiftOk() {
        return this.#_GetLiftStatus() === 'OK';
    }
    get HasLiftLevelError() {
        return this.#_GetLiftStatus() === 'ERR_LEVEL';
    }
    #_GetLiftStatus() {
        return this.#_State ? this.#_State.Lift.Status : this.#_LiftStatus;
    }
    // =========================================================================
    // ЛИФТ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================
    SetLiftMoving(direction) {
        const action = direction === 'UP' ? 'MOVING_UP' : 'MOVING_DOWN';
        this.#_LiftAction = action;
        if (this.#_State) {
            this.#_State.Lift.Action = action;
        }
    }
    SetLiftIdle() {
        this.#_LiftAction = 'IDLE';
        if (this.#_State) {
            this.#_State.Lift.Action = 'IDLE';
        }
    }
    SetLiftFault(faultCode) {
        const mappedStatus = FAULT_TO_LIFT_STATUS[faultCode];
        if (mappedStatus) {
            this.#_LiftStatus = mappedStatus;
            if (mappedStatus === 'SHORT_CIRCUIT' || mappedStatus === 'BLOCKED') {
                this.#_LiftResource = 'NO';
            }
            if (this.#_State) {
                this.#_State.Lift.Status = mappedStatus;
                if (mappedStatus === 'SHORT_CIRCUIT' || mappedStatus === 'BLOCKED') {
                    this.#_State.Lift.Resource = 'NO';
                }
            }
        }
    }
    SetLiftReady() {
        this.#_LiftStatus = 'OK';
        this.#_LiftAction = 'IDLE';
        this.#_LiftResource = 'YES';
        if (this.#_State) {
            this.#_State.Lift.Status = 'OK';
            this.#_State.Lift.Action = 'IDLE';
            this.#_State.Lift.Resource = 'YES';
        }
    }
    // =========================================================================
    // СЕРВИСНАЯ ДВЕРЬ И ЛЮК ВЫДАЧИ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================
    get IsDoorClosed() {
        const door = this.#_State ? this.#_State.Door : this.#_DoorState;
        return door === 'CLOSED' || door === undefined;
    }
    get IsBoxClosed() {
        const action = this.#_State ? this.#_State.DeliveryBox.Action : this.#_BoxAction;
        return action === 'CLOSED';
    }
    // =========================================================================
    // СЕРВИСНАЯ ДВЕРЬ И ЛЮК ВЫДАЧИ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================
    SetDoor(isClosed) {
        const door = isClosed ? 'CLOSED' : 'OPEN';
        this.#_DoorState = door;
        if (this.#_State) {
            this.#_State.Door = door;
        }
    }
    SetBoxOpen() {
        this.#_BoxAction = 'OPEN';
        if (this.#_State) {
            this.#_State.DeliveryBox.Action = 'OPEN';
        }
    }
    SetBoxClose() {
        this.#_BoxAction = 'CLOSED';
        if (this.#_State) {
            this.#_State.DeliveryBox.Action = 'CLOSED';
        }
    }
    SetBoxFault(faultCode) {
        const mappedStatus = FAULT_TO_BOX_STATUS[faultCode];
        if (mappedStatus) {
            this.#_BoxStatus = mappedStatus;
            if (this.#_State) {
                this.#_State.DeliveryBox.Status = mappedStatus;
            }
        }
    }
    SetBoxReady() {
        this.#_BoxStatus = 'OK';
        this.#_BoxAction = 'CLOSED';
        this.#_BoxResource = 'YES';
        if (this.#_State) {
            this.#_State.DeliveryBox.Status = 'OK';
            this.#_State.DeliveryBox.Action = 'CLOSED';
            this.#_State.DeliveryBox.Resource = 'YES';
        }
    }
    // =========================================================================
    // ШИНА ПИТАНИЯ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================
    IsBusOk() {
        if (!this.#_BusGetter)
            return true;
        const bus = this.#_BusGetter();
        if (!bus)
            return true;
        return bus.Voltage === 'OK' && bus.Current === 'OK';
    }
    // =========================================================================
    // СЕКЦИЯ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================
    get IsSectionBlocked() {
        const status = this.#_State ? this.#_State.Status : this.#_SectionStatus;
        return status === 'BLOCKED';
    }
    get IsSectionAvailable() {
        const avail = this.#_State ? this.#_State.IsAvailable : this.#_SectionAvailable;
        return avail === 'YES' && this.IsBusOk();
    }
    // =========================================================================
    // СЕКЦИЯ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================
    SetSectionDispense() {
        this.#_SectionStatus = 'DISPENSE';
        this.#_SectionAction = 'DISPENSE';
        this.#_SectionAvailable = 'NO';
        if (this.#_State) {
            this.#_State.Status = 'DISPENSE';
            this.#_State.Action = 'DISPENSE';
            this.#_State.IsAvailable = 'NO';
        }
    }
    SetSectionDelivery() {
        this.#_SectionStatus = 'DELIVERY';
        if (this.#_State) {
            this.#_State.Status = 'DELIVERY';
        }
    }
    SetSectionBlocked() {
        this.#_SectionStatus = 'BLOCKED';
        this.#_SectionAvailable = 'NO';
        if (this.#_State) {
            this.#_State.Status = 'BLOCKED';
            this.#_State.IsAvailable = 'NO';
        }
    }
    SetSectionIdle() {
        this.#_SectionStatus = 'IDLE';
        this.#_SectionAction = 'IDLE';
        this.#_SectionAvailable = 'YES';
        if (this.#_State) {
            this.#_State.Status = 'IDLE';
            this.#_State.Action = 'IDLE';
            this.#_State.IsAvailable = 'YES';
        }
    }
    // =========================================================================
    // ЯЧЕЙКИ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================
    #_GetCellStatus(index) {
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            return this.#_State.Cells[index].Status ?? 'OK';
        }
        return this.#_Cells.get(index)?.Status ?? 'OK';
    }
    IsCellAvailable(index) {
        const status = this.#_GetCellStatus(index);
        return (status === 'OK' ||
            status === 'ERR_TAMPER' ||
            status === 'ACTUATOR_NO_POWER');
    }
    IsCellCheckable(index) {
        const status = this.#_GetCellStatus(index);
        return (status === 'OK' ||
            status === 'ERR_TAMPER_BAD_POS' ||
            status === 'ACTUATOR_NO_POWER');
    }
    IsCellShorted(index) {
        return this.#_GetCellStatus(index) === 'ACTUATOR_SHORT_CIRCUIT';
    }
    IsCellOk(index) {
        return this.#_GetCellStatus(index) === 'OK';
    }
    HasCellNoPower(index) {
        return this.#_GetCellStatus(index) === 'ACTUATOR_NO_POWER';
    }
    HasCellOverload(index) {
        const status = this.#_GetCellStatus(index);
        return status === 'OVERLOAD_I' || status === 'OVERLOAD_V';
    }
    // =========================================================================
    // ЯЧЕЙКИ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================
    #_GetOrCreateLocalCell(index) {
        let cell = this.#_Cells.get(index);
        if (!cell) {
            cell = {
                Status: 'OK',
                Action: 'IDLE',
                Resource: 'YES',
            };
            this.#_Cells.set(index, cell);
        }
        return cell;
    }
    SetCellDispenseStart(index) {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Action = 'ACTION';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Action = 'ACTION';
        }
    }
    SetCellDispenseEnd(index) {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Action = 'IDLE';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Action = 'IDLE';
        }
    }
    SetCellFault(index, faultCode) {
        const mappedStatus = FAULT_TO_CELL_STATUS[faultCode];
        if (mappedStatus) {
            const cell = this.#_GetOrCreateLocalCell(index);
            cell.Status = mappedStatus;
            if (mappedStatus === 'ACTUATOR_SHORT_CIRCUIT') {
                cell.Resource = 'NO';
            }
            if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
                this.#_State.Cells[index].Status = mappedStatus;
                if (mappedStatus === 'ACTUATOR_SHORT_CIRCUIT') {
                    this.#_State.Cells[index].Resource = 'NO';
                }
            }
        }
    }
    SetCellOk(index) {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Status = 'OK';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Status = 'OK';
        }
    }
    SetCellOverload(index) {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Status = 'OVERLOAD_I';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Status = 'OVERLOAD_I';
        }
    }
    ClearCellsOverload() {
        // Сброс перегрузки в локальном хранилище
        for (const cell of this.#_Cells.values()) {
            if (cell.Status === 'OVERLOAD_I') {
                cell.Status = 'OK';
            }
        }
        // Сброс перегрузки в инжектированном состоянии
        if (this.#_State && this.#_State.Cells) {
            for (const cell of this.#_State.Cells) {
                if (cell && cell.Status === 'OVERLOAD_I') {
                    cell.Status = 'OK';
                }
            }
        }
    }
    SetCellReady(index) {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Status = 'OK';
        cell.Action = 'IDLE';
        cell.Resource = 'YES';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Status = 'OK';
            this.#_State.Cells[index].Action = 'IDLE';
            this.#_State.Cells[index].Resource = 'YES';
        }
    }
    // =========================================================================
    // СБРОС (RESET)
    // =========================================================================
    Reset() {
        this.#_LiftStatus = 'OK';
        this.#_LiftAction = 'IDLE';
        this.#_LiftResource = 'YES';
        this.#_BoxStatus = 'OK';
        this.#_BoxAction = 'CLOSED';
        this.#_BoxResource = 'YES';
        this.#_DoorState = undefined;
        this.#_SectionStatus = 'OK';
        this.#_SectionAction = 'IDLE';
        this.#_SectionAvailable = 'YES';
        this.#_Cells.clear();
        if (this.#_State) {
            this.#_State.Reset();
        }
    }
}
exports.SpiralStateAdapter = SpiralStateAdapter;
exports.default = SpiralStateAdapter;
