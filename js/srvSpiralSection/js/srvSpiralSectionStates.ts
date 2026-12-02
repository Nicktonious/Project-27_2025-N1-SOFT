import { BaseSectionState, ISectionParams } from "../../srvStatesController/js/srvBaseSectionState";
import type {
    SpiralSectionState as ISpiralSectionState,
    LiftState,
    DeliveryBoxState,
} from "../../srvStatesController/ts/ISpiralSectionStates";

type SpiralCellStatus = NonNullable<NonNullable<ISpiralSectionState['Cells']>[number]['Status']>;

export type { LiftState, DeliveryBoxState };

export class SpiralSectionState extends BaseSectionState<SpiralCellStatus> {
    public Lift: LiftState;
    public DeliveryBox: DeliveryBoxState;

    constructor(config: ISectionParams) {
        super(config);
        this.Lift = {
            Status: 'OK',
            Action: 'IDLE',
            Resource: 'YES',
        };
        this.DeliveryBox = {
            Status: 'OK',
            Action: 'CLOSED',
            Resource: 'YES',
        };
    }

    public override Reset(): void {
        super.Reset();
        this.Lift = {
            Status: 'OK',
            Action: 'IDLE',
            Resource: 'YES',
        };
        this.DeliveryBox = {
            Status: 'OK',
            Action: 'CLOSED',
            Resource: 'YES',
        };
    }
}

export default SpiralSectionState;
