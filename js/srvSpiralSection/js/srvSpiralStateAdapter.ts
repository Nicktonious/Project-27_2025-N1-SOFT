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

import { SpiralSectionState } from './srvSpiralSectionStates';
import type { BaseSectionState as IBaseSectionState } from '../../srvStatesController/ts/IBaseSectionStates';
import type { BusState } from '../../srvStatesController/ts/IGlobalStates';
import type {
    SpiralSectionState as ISpiralSectionState,
    LiftState,
    DeliveryBoxState,
} from '../../srvStatesController/ts/ISpiralSectionStates';

type SpiralCellStatus = NonNullable<NonNullable<ISpiralSectionState['Cells']>[number]['Status']>;
type CellAction = IBaseSectionState['Cells'][number]['Action'];
type AvailableState = IBaseSectionState['IsAvailable'];
type DoorState = NonNullable<IBaseSectionState['Door']>;
type SectionStatus = IBaseSectionState['Status'];
type SectionAction = NonNullable<IBaseSectionState['Action']>;

// @ts-ignore
import { FAULTS } from './SpiralSectionConstants';

// Маппинг числовых кодов ошибок в статусы цифрового двойника лифта
const FAULT_TO_LIFT_STATUS: Record<number, LiftState['Status']> = {
    [FAULTS.BOTTOM_TAMPER_FAIL]: 'ERR_TAMPER',
    [FAULTS.IO_DRIVER_ERR]: 'BLOCKED',
    [FAULTS.IO_PORT_ERR]: 'BLOCKED',
    [FAULTS.LEVEL_SENSOR_FAIL]: 'ERR_LEVEL',
    [FAULTS.LIFT_NO_POWER]: 'NO_POWER',
    [FAULTS.LIFT_SHORT_CIRCUIT]: 'SHORT_CIRCUIT',
    [FAULTS.LIFT_OVERLOAD]: 'OVERLOAD',
    [FAULTS.LIFT_CTRL_UNDEFINED]: 'BLOCKED',
    [FAULTS.TAMPER_BAD_POS]: 'ERR_TAMPER',
};

// Маппинг числовых кодов ошибок в статусы люка выдачи
const FAULT_TO_BOX_STATUS: Record<number, DeliveryBoxState['Status']> = {
    [FAULTS.IO_DRIVER_ERR]: 'BLOCKED',
    [FAULTS.IO_PORT_ERR]: 'BLOCKED',
    [FAULTS.ERR_TAMPER]: 'ERR_MECHANICAL',
};

// Маппинг числовых кодов ошибок в статусы ячеек матрицы
const FAULT_TO_CELL_STATUS: Record<number, SpiralCellStatus> = {
    [FAULTS.ACTUATOR_SHORT_CIRCUIT]: 'ACTUATOR_SHORT_CIRCUIT',
    [FAULTS.ACTUATOR_NO_POWER]: 'ACTUATOR_NO_POWER',
    [FAULTS.ERR_TAMPER]: 'ERR_TAMPER',
    [FAULTS.TAMPER_BAD_POS]: 'ERR_TAMPER_BAD_POS',
    [FAULTS.IO_DRIVER_ERR]: 'BLOCKED',
    [FAULTS.IO_PORT_ERR]: 'BLOCKED',
    [FAULTS.IO_TIMEOUT]: 'BLOCKED',
};

interface ICellLocalState {
    Status: SpiralCellStatus;
    Action: CellAction;
    Resource: AvailableState;
}

export class SpiralStateAdapter {
    readonly #_State: SpiralSectionState | null;
    readonly #_BusGetter: (() => BusState | null) | null = null;

    // Локальное плоское хранилище для автономного режима (когда state == null)
    #_LiftStatus: LiftState['Status'] = 'OK';
    #_LiftAction: LiftState['Action'] = 'IDLE';
    #_LiftResource: AvailableState = 'YES';

    #_BoxStatus: DeliveryBoxState['Status'] = 'OK';
    #_BoxAction: DeliveryBoxState['Action'] = 'CLOSED';
    #_BoxResource: AvailableState = 'YES';

    #_DoorState: DoorState | undefined = undefined;
    #_SectionStatus: SectionStatus = 'OK';
    #_SectionAction: SectionAction = 'IDLE';
    #_SectionAvailable: AvailableState = 'YES';

    #_Cells: Map<number, ICellLocalState> = new Map();

    constructor(
        state?: SpiralSectionState | null,
        { getBusState, busState }: { getBusState?: () => BusState | null; busState?: BusState | null } = {}
    ) {
        this.#_State = state ?? null;
        if (typeof getBusState === 'function') {
            this.#_BusGetter = getBusState;
        } else if (busState) {
            this.#_BusGetter = () => busState;
        }
    }

    // =========================================================================
    // ЛИФТ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================

    public get IsLiftAvailable(): boolean {
        const status = this.#_GetLiftStatus();
        return status !== 'SHORT_CIRCUIT' && status !== 'OVERLOAD';
    }

    public get IsLiftOk(): boolean {
        return this.#_GetLiftStatus() === 'OK';
    }

    public get HasLiftLevelError(): boolean {
        return this.#_GetLiftStatus() === 'ERR_LEVEL';
    }

    #_GetLiftStatus(): LiftState['Status'] {
        return this.#_State ? this.#_State.Lift.Status : this.#_LiftStatus;
    }

    // =========================================================================
    // ЛИФТ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================

    public SetLiftMoving(direction: 'UP' | 'DOWN'): void {
        const action = direction === 'UP' ? 'MOVING_UP' : 'MOVING_DOWN';
        this.#_LiftAction = action;
        if (this.#_State) {
            this.#_State.Lift.Action = action;
        }
    }

    public SetLiftIdle(): void {
        this.#_LiftAction = 'IDLE';
        if (this.#_State) {
            this.#_State.Lift.Action = 'IDLE';
        }
    }

    public SetLiftFault(faultCode: number): void {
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

    public SetLiftReady(): void {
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

    public get IsDoorClosed(): boolean {
        const door = this.#_State ? this.#_State.Door : this.#_DoorState;
        return door === 'CLOSED' || door === undefined;
    }

    public get IsBoxClosed(): boolean {
        const action = this.#_State ? this.#_State.DeliveryBox.Action : this.#_BoxAction;
        return action === 'CLOSED';
    }

    // =========================================================================
    // СЕРВИСНАЯ ДВЕРЬ И ЛЮК ВЫДАЧИ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================

    public SetDoor(isClosed: boolean): void {
        const door = isClosed ? 'CLOSED' : 'OPEN';
        this.#_DoorState = door;
        if (this.#_State) {
            this.#_State.Door = door;
        }
    }

    public SetBoxOpen(): void {
        this.#_BoxAction = 'OPEN';
        if (this.#_State) {
            this.#_State.DeliveryBox.Action = 'OPEN';
        }
    }

    public SetBoxClose(): void {
        this.#_BoxAction = 'CLOSED';
        if (this.#_State) {
            this.#_State.DeliveryBox.Action = 'CLOSED';
        }
    }

    public SetBoxFault(faultCode: number): void {
        const mappedStatus = FAULT_TO_BOX_STATUS[faultCode];
        if (mappedStatus) {
            this.#_BoxStatus = mappedStatus;
            if (this.#_State) {
                this.#_State.DeliveryBox.Status = mappedStatus;
            }
        }
    }

    public SetBoxReady(): void {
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

    public IsBusOk(): boolean {
        if (!this.#_BusGetter) return true;
        const bus = this.#_BusGetter();
        if (!bus) return true;
        return bus.Voltage === 'OK' && bus.Current === 'OK';
    }

    // =========================================================================
    // СЕКЦИЯ: БУЛЕВЫ ГЕТТЕРЫ (QUERIES)
    // =========================================================================

    public get IsSectionBlocked(): boolean {
        const status = this.#_State ? this.#_State.Status : this.#_SectionStatus;
        return status === 'BLOCKED';
    }

    public get IsSectionAvailable(): boolean {
        const avail = this.#_State ? this.#_State.IsAvailable : this.#_SectionAvailable;
        return avail === 'YES' && this.IsBusOk();
    }

    // =========================================================================
    // СЕКЦИЯ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================

    public SetSectionDispense(): void {
        this.#_SectionStatus = 'DISPENSE';
        this.#_SectionAction = 'DISPENSE';
        this.#_SectionAvailable = 'NO';
        if (this.#_State) {
            this.#_State.Status = 'DISPENSE';
            this.#_State.Action = 'DISPENSE';
            this.#_State.IsAvailable = 'NO';
        }
    }

    public SetSectionDelivery(): void {
        this.#_SectionStatus = 'DELIVERY';
        if (this.#_State) {
            this.#_State.Status = 'DELIVERY';
        }
    }

    public SetSectionBlocked(): void {
        this.#_SectionStatus = 'BLOCKED';
        this.#_SectionAvailable = 'NO';
        if (this.#_State) {
            this.#_State.Status = 'BLOCKED';
            this.#_State.IsAvailable = 'NO';
        }
    }

    public SetSectionIdle(): void {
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

    #_GetCellStatus(index: number): SpiralCellStatus {
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            return (this.#_State.Cells[index].Status as SpiralCellStatus) ?? 'OK';
        }
        return this.#_Cells.get(index)?.Status ?? 'OK';
    }

    public IsCellAvailable(index: number): boolean {
        const status = this.#_GetCellStatus(index);
        return (
            status === 'OK' ||
            status === 'ERR_TAMPER' ||
            status === 'ACTUATOR_NO_POWER'
        );
    }

    public IsCellCheckable(index: number): boolean {
        const status = this.#_GetCellStatus(index);
        return (
            status === 'OK' ||
            status === 'ERR_TAMPER_BAD_POS' ||
            status === 'ACTUATOR_NO_POWER'
        );
    }

    public IsCellShorted(index: number): boolean {
        return this.#_GetCellStatus(index) === 'ACTUATOR_SHORT_CIRCUIT';
    }

    public IsCellOk(index: number): boolean {
        return this.#_GetCellStatus(index) === 'OK';
    }

    public HasCellNoPower(index: number): boolean {
        return this.#_GetCellStatus(index) === 'ACTUATOR_NO_POWER';
    }

    public HasCellOverload(index: number): boolean {
        const status = this.#_GetCellStatus(index);
        return status === 'OVERLOAD_I' || status === 'OVERLOAD_V';
    }

    // =========================================================================
    // ЯЧЕЙКИ: МЕТОДЫ-МУТАЦИИ (COMMANDS)
    // =========================================================================

    #_GetOrCreateLocalCell(index: number): ICellLocalState {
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

    public SetCellDispenseStart(index: number): void {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Action = 'ACTION';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Action = 'ACTION';
        }
    }

    public SetCellDispenseEnd(index: number): void {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Action = 'IDLE';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Action = 'IDLE';
        }
    }

    public SetCellFault(index: number, faultCode: number): void {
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

    public SetCellOk(index: number): void {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Status = 'OK';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Status = 'OK';
        }
    }

    public SetCellOverload(index: number): void {
        const cell = this.#_GetOrCreateLocalCell(index);
        cell.Status = 'OVERLOAD_I';
        if (this.#_State && this.#_State.Cells && this.#_State.Cells[index]) {
            this.#_State.Cells[index].Status = 'OVERLOAD_I';
        }
    }

    public ClearCellsOverload(): void {
        // Сброс перегрузки в локальном хранилище
        for (const cell of this.#_Cells.values()) {
            if (cell.Status === 'OVERLOAD_I') {
                cell.Status = 'OK';
            }
        }
        // Сброс перегрузки в инжектированном состоянии
        if (this.#_State && this.#_State.Cells) {
            for (const cell of this.#_State.Cells) {
                if (cell && (cell.Status as SpiralCellStatus) === 'OVERLOAD_I') {
                    cell.Status = 'OK';
                }
            }
        }
    }

    public SetCellReady(index: number): void {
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

    public Reset(): void {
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

export default SpiralStateAdapter;
