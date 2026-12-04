const { EventEmitter2 } = require("eventemitter2");
const { isWithinTolerance } = require("../../../srvSpiralSection/js/srvUtils");
let sleep = require('timers/promises').setTimeout;
const { default: BaseSectionState } = require("../../../srvStatesController/js/srvBaseSectionState");

// const mqtt = require('mqtt');

const STATE = {
    IDLE: 'IDLE',
    LOW_PORT_UP: 'LOW_PORT_UP',
    HIGH_PORT_UP: 'HIGH_PORT_UP',
    HIGH_PORT_DOWN: 'HIGH_PORT_DOWN',
    LOW_PORT_DOWN: 'LOW_PORT_DOWN',
    OPEN: 'OPEN',
    WARN: 'WARN',
    ERROR: 'ERROR'
}

const to = 25;

class ClassPostomatSection {
    static STATE = STATE;
    #_LocalCellStatus;
    #_TimeOuts = [];
    #_TamperListeners = [];
    #_CellOpts = {};
    /** @type {BaseSectionState} */
    #_SectionState = null;
    #_Channels = {};
    #_ProxyCh;
    #_Logger;
    #_Events;
    _Target;
    #_Context = { 
        order: null,
        currentTask: null
    };
    
    constructor({ channels, advOpts, Prox, Log, sectionState, target }) {
        this.#_ProxyCh = Prox;
        this.#_Logger = Log;
        this.#_Channels = channels;
        this._Target = target;
        this.#_Events = new EventEmitter2();
        this.#_CellOpts = advOpts.cellOpts;
        this.#_SectionState = sectionState;
        this.#_SectionState.Status = 'IDLE';
        this.#_SectionState.IsAvailable = 'YES'
        this.Init();
    }

    get Events() {
        // TODO: return proxy
        return this.#_Events;
    }

    Init() {
        this.#_SectionState.Status = 'IDLE';
        for (let i = 0; i < this.#_CellOpts.size.rows * this.#_CellOpts.size.cols; i++) {
            this.#_SectionState.Cells[i].Status = 'OK';
            this.#_SectionState.Cells[i].Action = 'IDLE';
        }
        this.#_Channels.storageChannels.tamperChannels.forEach((tamper, i) => {
            const handler = (val) => {
                let {row, col} = this.IndexToPos(i);
                if (this.#_SectionState.Cells[i].Action == 'IDLE' && val.Value == 0) {
                    this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: i});
                    this.#_SectionState.Cells[i].Status = 'ERR_TAMPER';
                }
                else if (this.#_SectionState.Cells[i].Action == 'OPEN' && val.Value == 0) {
                    this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'on', Num: i});
                }
                else if (val.Value == 1) {// this.#_LocalCellStatus[row][col] == ClassPostomatSection.STATE.OPEN && 
                    this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'off', Num: i});
                    clearTimeout(this.#_TimeOuts[i]);
                    this.#_SectionState.Cells[i].Status = 'OK';
                    this.#_SectionState.Cells[i].Action = 'IDLE';
                }
            };
            const eventName = `${tamper}-value`;
            this.#_TamperListeners.push({ eventName, handler });
            this.#_ProxyCh.Events.on(eventName, handler);
        });
        this.#_Events.on('dispense', (result, error) => this.OnResult(result, error));
    }

    OnResult(cell, errorMessage='') {
        const { ID } = this.#_Context?.order ?? {};
        if (ID) {
            if (errorMessage) {
                this.#_Logger.Log({level: 'E', msg: errorMessage});
            }
            this.RouteResult({
                Response: {
                    ID: crypto.randomUUID(),
                    ParentID: ID,			        // идентификатор транзакции, на которую отвечаем
                    Timestamp: new Date().getTime(),
                    Target: this._Target,
                    Cell: cell,
                    Result: errorMessage ? 'FAIL' : 'OK',           
                    Message: errorMessage ? errorMessage : 'Операция выполнена успешно'
                }  
            });
        };
    }

    RouteResult(msg) {
        this.#_Events.emit('response', msg);
    }

    async PerformTransaction(transaction, param0) {
        const { mock } = param0 ?? {}; 
        const { ID, Cells } = transaction;
        this.#_Context.order = { ID, Cells };
        return this.ProcessCell(Cells);
    }

    /**
     * Converts a linear index to row and column indices.
     * 
     * @param {number} index The linear index (0-based).
     * @param {number} width The number of columns in the grid.
     * @returns {{row: number, column: number}} An object containing the row and column.
     */
    IndexToPos( index ) {
        let width = this.#_CellOpts.size.cols;
        
        return { row: Math.floor(index / width), col: index % width };
    }

    /**
     * Converts a linear index to row and column indices.
     * 
     * @param {number} index The linear index (0-based).
     * @param {number} width The number of columns in the grid.
     * @returns {{row: number, column: number}} An object containing the row and column.
     */
    PosToIndex ( row, col ) {
        let width = this.#_CellOpts.size.cols;
        
        return row * width + col;
    }

    async ProcessCell ( _Cells ) {
        let arrOpen = [];
        if (this.#_SectionState.Status == 'BLOCKED') {
            this.#_Logger.Log({level: 'E', msg: `Section is blocked. Cannot complete transaction`});
            return;
        }
        for (let i = 0; i < _Cells.length; i++) {
            let cell = _Cells[i];
            let Ic_Old, Ic_Curr, V_Curr;
            let port_low, port_high;
            let w = 0;
            let idx = this.PosToIndex(cell.row, cell.column);

            this.#_Logger.Log({level: 'I', msg: `Opening cell: ${idx}`});
            this.#_SectionState.Status = 'DISPENSE';

            if (this.#_SectionState.Cells[idx].Status != 'OK' &&
                this.#_SectionState.Cells[idx].Status != 'OVERLOAD_I' &&
                this.#_SectionState.Cells[idx].Status != 'OVERLOAD_V' &&
                this.#_SectionState.Cells[idx].Status != 'ERR_TAMPER') {
                this.#_Events.emit('dispense', cell, `Cell[${cell.row},${cell.column}] is unavailable`);
                this.#_SectionState.Status = 'IDLE';
                continue;
            }

            if (this.#_ProxyCh.GetValue(this.#_Channels.storageChannels.tamperChannels[idx]) == 0) {
                this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});

                 this.#_SectionState.Cells[idx].Status = 'ERR_TAMPER';

                this.#_Events.emit('dispense', cell, `Cell[${cell.row},${cell.column}] is currently open or its tamper broken`);
                this.#_SectionState.Status = 'IDLE';
                continue;
            }

            port_low = this.#_CellOpts.row.channels[cell.row];
            port_high = this.#_CellOpts.col.channels[cell.column];

            this.#_SectionState.Cells[idx].Action = 'ACTION';

            this.#_TimeOuts[idx] = setTimeout(() => {
                if (this.#_ProxyCh.GetValue(this.#_Channels.storageChannels.tamperChannels[idx]) == 0) {
                    this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'warn', Num: idx});
                    this.#_SectionState.Cells[idx].Action = 'NOT_CLOSED';
                    this.#_TimeOuts[idx] = setTimeout (() => {
                        this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});
                        this.#_SectionState.Cells[idx].Status = 'ERROR';
                    }, 150000);
                }
                else {
                    this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'off', Num: idx});
                    this.#_SectionState.Cells[idx].Status = 'OK';
                    this.#_SectionState.Cells[idx].Action = 'IDLE';
                }
            }, 15000)

            Ic_Old = this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr);

            this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_low], 1);
            await sleep(to*2);

            Ic_Curr = this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr);

            if (Ic_Old - Ic_Curr > 0.05) {              
                this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_low], 0);
                clearTimeout(this.#_TimeOuts[idx]);

                this.#_SectionState.Cells[idx].Status = 'ACTUATOR_SHORT_CIRCUIT';
                this.#_SectionState.Cells[idx].Action = 'IDLE';

                this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});
                this.#_Events.emit('dispense', cell, `Cell[${idx}]. Stopped at "Connecting Ground". Reason: ${ this.#_SectionState.Cells[idx].Status}`);

                await sleep(to*12);
                this.#_SectionState.Status = 'IDLE';
                continue;
            }
            Ic_Old = Ic_Curr;

            this.#_SectionState.Cells[idx].Action = 'OPEN';
            this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_high], 1);         

            while (w < 18 && this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr) < 1.3) {
                await sleep(to);
                w++;
            }            
            Ic_Curr = this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr);
            V_Curr = this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.volt);

            arrOpen.push(idx);

            if (Ic_Curr - Ic_Old > 4.50) {
                this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_low], 0);
                this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_high], 0);
                clearTimeout(this.#_TimeOuts[idx]);

                this.#_SectionState.Cells[idx].Status = 'OVERLOAD_I';
                this.#_SectionState.Cells[idx].Action = 'IDLE';

                this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});
                this.#_Events.emit('dispense', cell, `Cell[${idx}]. Stopped at "Connecting Plus". Reason: ${ this.#_SectionState.Cells[idx].Status}`);

                await sleep(to*12);
                this.#_SectionState.Status = 'IDLE';
                continue;
            }

            if (V_Curr < 5.0) {
                this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_low], 0);
                this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_high], 0);
                clearTimeout(this.#_TimeOuts[idx]);

                this.#_SectionState.Cells[idx].Status = 'ACTUATOR_SHORT_CIRCUIT';
                this.#_SectionState.Cells[idx].Action = 'IDLE';

                this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});
                this.#_Events.emit('dispense', cell, `Cell[${idx}]. Stopped at "Connecting Plus". Reason: ${ this.#_SectionState.Cells[idx].Status}`);

                //this.#_ProxyCh.SetValue(this.#_Channels.electroChannels.out, 0);
                //await sleep(to*8);
                //this.#_ProxyCh.SetValue(this.#_Channels.electroChannels.out, 1);
                this.#_SectionState.Status = 'BLOCKED';
                
                w = 0;
                while (w < 100 && this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.volt) > 10.5) {
                    await sleep(to);
                    w++;
                }
                if (w == 100) {
                    this.#_Logger.Log({level: 'E', msg: 'No power on Bus 4. Stopping dispence'});
                    return;
                }
                this.#_SectionState.Status = 'IDLE';
                continue;
            }            

            Ic_Old = Ic_Curr;
            w = 0;

            this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_low], 0);

            while (w < 18 && this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr) > 1.5) {
                await sleep(to);
                w++;
            }

            Ic_Curr = this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr);

            if (Ic_Old - Ic_Curr > 4.50) {
                this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_high], 0);
                clearTimeout(this.#_TimeOuts[idx]);

                this.#_SectionState.Cells[idx].Status = 'ACTUATOR_SHORT_CIRCUIT';
                this.#_SectionState.Cells[idx].Action = 'IDLE';

                this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});
                this.#_Events.emit('dispense', cell, `Cell[${idx}]. Stopped at "Disonnecting Ground". Reason: ${ this.#_SectionState.Cells[idx].Status}`);

                await sleep(to*12);
                this.#_SectionState.Status = 'IDLE';
                continue;
            }

            Ic_Old = Ic_Curr;

            this.#_ProxyCh.SetValue(this.#_Channels.storageChannels.portChannels[port_high], 0);

            await sleep(to*2);

            Ic_Curr = this.#_ProxyCh.GetValue(this.#_Channels.electroChannels.curr);

            if (Ic_Old - Ic_Curr > 0.05) {
                clearTimeout(this.#_TimeOuts[idx]);

                this.#_SectionState.Cells[idx].Status = 'ACTUATOR_SHORT_CIRCUIT';
                this.#_SectionState.Cells[idx].Action = 'IDLE';

                this.#_ProxyCh.SetValue(this.#_Channels.ledChannels.ledCtrl, {target: 'error', Num: idx});
                this.#_Events.emit('dispense', cell, `Cell[${idx}]. Stopped at "Disonnecting PLus". Reason: ${ this.#_SectionState.Cells[idx].Status}`);

                await sleep(to*12);
                this.#_SectionState.Status = 'IDLE';
                continue;
            }

            this.#_Events.emit('dispense', cell, false);
            this.#_SectionState.Status = 'IDLE';
            await sleep(to*12);
        }

        if (this.#_Channels.moto) {
            this.#_ProxyCh.SetValue(this.#_Channels.moto, arrOpen);
        }
    }

    Reset() {
        for (const t of this.#_TimeOuts) {
            if (t) clearTimeout(t);
        }
        this.#_TimeOuts = [];
        for (const { eventName, handler } of this.#_TamperListeners) {
            this.#_ProxyCh.Events?.off?.(eventName, handler);
        }
        this.#_TamperListeners = [];
        this.#_Events.removeAllListeners();
    }

    SetCellState ( _index, _state ) {
        this.#_SectionState.Cells[_index] = _state;
        // publish MQTT
    }

    /**
     * @method
     * @param {number} index
     * @param {object} param0
     * @param {number} param0.step
     * 
     * @returns {Promise<boolean>}
     */
    async On(index, { step }) {
        /*let { col, row } = this.IndexToPos(index);

        let sourceIO = this.sourceIsRow ? this.#_MatrixCtrl.row : this.#_MatrixCtrl.col;
        let groundIO = this.sourceIsRow ? this.#_MatrixCtrl.col : this.#_MatrixCtrl.row;

        let srcSwChNum = this.sourceIsRow ? this.#_MatrixOpts.row.channels[row] : this.#_MatrixOpts.col.channels[col];
        let gndSwChNum = this.sourceIsRow ? this.#_MatrixOpts.col.channels[col] : this.#_MatrixOpts.row.channels[row];

        switch (step) {
            case 1:
                return await this.Switch(groundIO, gndSwChNum, MOTOR_ON);
            case 2:
                return await this.Switch(sourceIO, srcSwChNum, MOTOR_ON);
            default:
                return Promise.reject(`Invaild request: step must be specified and be in range 1..2`);
        }*/
    }

    /**
     * @method
     * @param {number} index
     * @param {object} param0
     * @param {number} param0.step
     * 
     * @returns {Promise<boolean>}
     */
    async Off(index, { step }) {
        /*let { col, row } = this.IndexToPos(index);

        let sourceIO = this.sourceIsRow ? this.#_MatrixCtrl.row : this.#_MatrixCtrl.col;
        let groundIO = this.sourceIsRow ? this.#_MatrixCtrl.col : this.#_MatrixCtrl.row;
        /*if (!source ?? !ground)
            return Promise.reject(`No element [${row}][${col}]`);

        let srcSwChNum = this.sourceIsRow ? this.#_MatrixOpts.row.channels[row] : this.#_MatrixOpts.col.channels[col];
        let gndSwChNum = this.sourceIsRow ? this.#_MatrixOpts.col.channels[col] : this.#_MatrixOpts.row.channels[row];

        switch (step) {
            case 1:
                return await this.Switch(sourceIO, srcSwChNum, MOTOR_OFF);
            case 2:
                return await this.Switch(groundIO, gndSwChNum, MOTOR_OFF);
            default:
                return Promise.reject(`Invaild request: step must be specified and be in range 1..2`);
        }*/
    }

    async OffEmergency() {

    }
    /**
     * 
     * @param {KC868} io 
     * @param {number} value 
     */
    async Switch(io, chNum, value) {
        io.SetValue(chNum, value);

        await io.Events.waitFor(`${chNum}-value`, {
            timeout: 50, //TODO add const
            filter: (Value) => Value == value
        }).catch(() => {
            throw new Error(`Element [$${io.addr}:${chNum}] error: no response from switch "${chNum}"`);
        });
    }

}

class KC868 {
    Events = new EventEmitter2()
    /**
     * 
     * @param {MatrixCtrlGroupConfig} opts 
     */
    constructor(opts) {
        this.addr = opts.mbID;
    }
    SetValue(chNum, value) {
        setTimeout(() => {
            mqttC.publish(`/Emulator/KC868/${this.addr}/${chNum}/`, value);
            this.OnSetValue(chNum, value);
            this.Events.emit(`${chNum}-value`, value);
        }, 20);
    }
    OnSetValue(chNum, value) {

    }
}

// let a = new ClassSpiralSectionStorage({advOpts: {rows:12, cols: 8}});
module.exports = ClassPostomatSection;