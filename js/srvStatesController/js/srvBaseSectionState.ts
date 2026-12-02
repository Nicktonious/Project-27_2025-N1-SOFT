'use strict';
// srvBaseSectionState.ts
import EventEmitter2 from 'eventemitter2';
import type {
    BaseSectionState as IBaseSectionState,
    TYPE_IO,
} from '../ts/IBaseSectionStates';
import type { SectionConfig } from '../ts/IMachineConfig';

export type AVAILABLE_STATE = IBaseSectionState['IsAvailable'];
export type DOOR_STATE = NonNullable<IBaseSectionState['Door']>;
export type SECTION_ACTION = NonNullable<IBaseSectionState['Action']>;
export type SECTION_STATUS = IBaseSectionState['Status'];
export type LINE_STATE = IBaseSectionState['Rows'][number];
export type CELL_STATE = IBaseSectionState['Cells'][number]['Status'];
export type CELL_ACTION = IBaseSectionState['Cells'][number]['Action'];
export type IO_STATE = TYPE_IO['Status'];
export type IO_PORT_STATE = TYPE_IO['DO'][number];

export type { IBaseSectionState, TYPE_IO };
export type ISectionParams = SectionConfig;

export class BaseSectionState<TCellState extends string = CELL_STATE> extends EventEmitter2 implements Omit<IBaseSectionState, 'Cells'> {
    [k: string]: any;
    public ID?: string;
    public Name: string;
    public Type: string;
    public IsAvailable: AVAILABLE_STATE;
    public Door?: DOOR_STATE;
    public Action?: SECTION_ACTION;
    public Status: SECTION_STATUS;
    public Rows: LINE_STATE[];
    public Cols: LINE_STATE[];
    public Cells: { Status: TCellState, Action: CELL_ACTION, Resource: AVAILABLE_STATE }[];
    public IO: Record<string, TYPE_IO>;

    constructor(config: ISectionParams) {
        super();
        this.ID = config.ID;
        this.Name = config.Name;
        this.Type = config.Type;
        this.IsAvailable = 'YES';
        this.Action = 'IDLE';
        this.Status = 'IDLE';
        const rows = config.Rows;
        const cols = config.Cols;
        this.Rows = Array.from({ length: rows }, () => 'OK');
        this.Cols = Array.from({ length: cols }, () => 'OK');
        this.Cells = Array.from({ length: rows * cols },
            () => ({ Status: 'OK' as TCellState, Action: 'IDLE', Resource: 'YES' }));
        this.IO = (config.IOList ?? []).reduce((pr, ioName) => {
            pr[ioName] = {
                Status: 'OK',
                DO: [],
                DI: [],
                Resource: 'YES'
            };
            return pr;
        }, {} as Record<string, TYPE_IO>);
    }

    public Reset(): void {
        const cellCount = this.Cells.length;
        const rowsCount = this.Rows.length;
        const colsCount = this.Cols.length;

        this.IsAvailable = 'YES';
        if (this.Door)
            this.Door = 'CLOSED';
        this.Action = 'IDLE';
        this.Status = 'IDLE';
        this.Rows = Array.from({ length: rowsCount }, () => 'OK');
        this.Cols = Array.from({ length: colsCount }, () => 'OK');

        for (const ioName of Object.keys(this.IO)) {
            this.IO[ioName] = {
                Status: 'OK',
                DO: [],
                DI: [],
                Resource: 'YES'
            };
        }
        this.Cells = Array.from({ length: cellCount }, () => ({ Status: 'OK' as TCellState, Action: 'IDLE', Resource: 'YES' }));
    }
}

export default BaseSectionState;
