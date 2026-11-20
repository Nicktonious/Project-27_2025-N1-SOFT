'use strict';
// srvSectionStateController.ts
import EventEmitter2 from "eventemitter2";
import BaseSectionState from "./srvBaseSectionState";
import {
    GlobalStates,
    MACHINE_STATUS,
    GLOBAL_MACHINE_STATE,
    RESOURCE_STATE,
    GLOBAL_ACTION,
    BUS_CURRENT_STATE,
    MEAS_STATE,
    NET_SUMMARY_STATE,
    NET_DEVICE_STATE,
    NET_LINK_STATE,
    NET_POE_STATE,
    NET_CAMERA_SERVICE_STATE,
    NET_NTP_STATE,
    NET_DNS_STATE,
    NET_MQTT_STATE,
    NET_DB_SERVICE_STATE,
    NET_NODERED_STATE,
    NET_GRAYLOG_STATE,
    AVAILABLE_STATE
} from "../ts/IGlobalStates";
import { GlobalMonitoring } from "../ts/IGlobalMonitoring";
import { MachineConfig, SECTION_TYPE, SectionConfig } from "../ts/IMachineConfig";
import { createReactiveState } from "./srvReactiveProxy";

export interface IPortService extends EventEmitter2 {
    Init(): Promise<void>;
    Pub(topic: string, state: string, opts?: object): void;
    Sub(topic: string): void;
    ClearRetained?(): void;
}

export interface IConstructorParams<TSection extends BaseSectionState<any> = BaseSectionState<any>> {
    sections?: TSection[];
    portServices?: IPortService[];
}

export interface IEventStateUpdate {
    path: string[];
    topic?: string;
    state: any;
    init?: boolean;
}

export interface IRootState<TSection extends BaseSectionState<any> = BaseSectionState<any>> {
    States: Omit<GlobalStates, 'Sections'> & {
        Sections: TSection[];
    };
    Monitoring: GlobalMonitoring;
    Config: MachineConfig;
}

export type IConfig = MachineConfig;

class StatesController<TSection extends BaseSectionState<any> = BaseSectionState<any>> extends EventEmitter2 {

    // Единое дерево состояния, обернутое в реактивный прокси
    public Machine: IRootState<TSection>;
    private portServices: IPortService[];
    // Флаг для предотвращения бесконечных циклов (эхо) при обновлении извне
    private _isApplyingExternal: boolean = false;
    readonly rootTopic: string = 'Machine';

    constructor(opts: IConstructorParams<TSection>, config: MachineConfig) {
        super();
        this.portServices = opts.portServices ?? [];

        for (const service of this.portServices) {
            service.Init().catch(err => console.error('[StatesController] PortService Init Error:', err));
            // Подписываемся на все вложенные топики корневого топика (MQTT wildcard '#')
            service.Sub(`${this.rootTopic}/#`);
            // Слушаем события 'message' и применяем их к нашему реактивному состоянию
            service.on('message', ({ topic, payload }) => {
                this.ApplyExternalState(topic, payload);
            });
        }

        // Формирование начального дерева состояний (States), мониторинга (Monitoring) и конфигурации (Config)
        const rawState: IRootState<TSection> = {
            States: {
                Global: {
                    Name: config.Global?.ID || config.Global?.Model || 'Unknown',
                    StartDate: config.Global?.StartDate || '',
                    Action: GLOBAL_ACTION.IDLE,
                    Status: MACHINE_STATUS.OK,
                    Mode: GLOBAL_MACHINE_STATE.RUNNING,
                    MainsVoltage: MEAS_STATE.OK,
                    Env: {
                        Temp: MEAS_STATE.OK,
                        Hum: MEAS_STATE.OK
                    },
                    Resource: RESOURCE_STATE.OK
                },
                Hub: {
                    Low: { Temp: MEAS_STATE.OK },
                    Mid: { Temp: MEAS_STATE.OK },
                    High: { Temp: MEAS_STATE.OK }
                },
                Bus: (config.Power?.Bus || []).map(() => ({
                    Voltage: MEAS_STATE.OK,
                    Current: BUS_CURRENT_STATE.OK
                })),
                UPS: (config.Power?.UPS || []).map(() => ({
                    VoltageIn: MEAS_STATE.OK,
                    VoltageOut: MEAS_STATE.OK,
                    CurrentOut: BUS_CURRENT_STATE.OK,
                    Temp: MEAS_STATE.OK,
                    ShortCircuit: AVAILABLE_STATE.NO,
                    Enabled: AVAILABLE_STATE.YES,
                    Resource: AVAILABLE_STATE.YES
                })),
                PSU: (config.Power?.PSU || []).map(() => ({
                    VoltageIn: MEAS_STATE.OK,
                    VoltageOut: MEAS_STATE.OK,
                    CurrentOut: BUS_CURRENT_STATE.OK,
                    Temp: MEAS_STATE.OK,
                    ShortCircuit: AVAILABLE_STATE.NO,
                    Enabled: AVAILABLE_STATE.YES,
                    Resource: AVAILABLE_STATE.YES
                })),
                Net: {
                    Summary: {
                        Machine: NET_SUMMARY_STATE.UNKNOWN,
                        LAN: NET_SUMMARY_STATE.UNKNOWN,
                        WAN: NET_SUMMARY_STATE.UNKNOWN,
                        Services: NET_SUMMARY_STATE.UNKNOWN,
                        Hubs: NET_SUMMARY_STATE.UNKNOWN,
                        Cameras: NET_SUMMARY_STATE.UNKNOWN,
                        Logging: NET_SUMMARY_STATE.UNKNOWN
                    },
                    Device: {
                        Router: NET_DEVICE_STATE.UNKNOWN,
                        SW_PoE: NET_DEVICE_STATE.UNKNOWN,
                        HubLow: NET_DEVICE_STATE.UNKNOWN,
                        HubMid: NET_DEVICE_STATE.UNKNOWN,
                        HubHigh: NET_DEVICE_STATE.UNKNOWN,
                        Cam1: NET_DEVICE_STATE.UNKNOWN,
                        Cam2: NET_DEVICE_STATE.UNKNOWN
                    },
                    Link: {
                        Router_HubLow: NET_LINK_STATE.UNKNOWN,
                        Router_HubMid: NET_LINK_STATE.UNKNOWN,
                        Router_HubHigh: NET_LINK_STATE.UNKNOWN,
                        Router_SW_PoE: NET_LINK_STATE.UNKNOWN,
                        SW_PoE_Cam1: NET_LINK_STATE.UNKNOWN,
                        SW_PoE_Cam2: NET_LINK_STATE.UNKNOWN
                    },
                    PoE: {
                        SW_PoE: NET_POE_STATE.UNKNOWN,
                        Cam1: NET_POE_STATE.UNKNOWN,
                        Cam2: NET_POE_STATE.UNKNOWN
                    },
                    Camera: {
                        Cam1_HTTP: NET_CAMERA_SERVICE_STATE.UNKNOWN,
                        Cam2_HTTP: NET_CAMERA_SERVICE_STATE.UNKNOWN,
                        Cam1_RTSP: NET_CAMERA_SERVICE_STATE.UNKNOWN,
                        Cam2_RTSP: NET_CAMERA_SERVICE_STATE.UNKNOWN
                    },
                    Service: {
                        NTP: {
                            Status: NET_NTP_STATE.UNKNOWN,
                            HubLow: NET_NTP_STATE.UNKNOWN,
                            HubMid: NET_NTP_STATE.UNKNOWN,
                            HubHigh: NET_NTP_STATE.UNKNOWN,
                            Cameras: NET_NTP_STATE.UNKNOWN
                        },
                        DNS: NET_DNS_STATE.UNKNOWN,
                        MQTT: NET_MQTT_STATE.UNKNOWN,
                        Redis: NET_DB_SERVICE_STATE.UNKNOWN,
                        MongoDB: NET_DB_SERVICE_STATE.UNKNOWN,
                        NodeRED: {
                            HubLow: NET_NODERED_STATE.UNKNOWN,
                            HubMid: NET_NODERED_STATE.UNKNOWN,
                            HubHigh: NET_NODERED_STATE.UNKNOWN
                        }
                    },
                    Logging: {
                        Graylog: NET_GRAYLOG_STATE.UNKNOWN
                    }
                },
                Sections: (opts.sections ?? []),
            },
            Monitoring: {
                Global: {
                    Uptime: {
                        Hours: 0,
                        PowerOn: 1
                    },
                    Power: {
                        MainsVoltage: config.Power?.Mains?.Voltage ?? 230,
                        Consumption: 0
                    },
                    Energy: {
                        Day: 0,
                        Week: 0,
                        Month: 0
                    },
                    Env: {
                        Temp: -1,
                        Hum: -1
                    }
                },
                Hub: {
                    Low: { Temp: 0 },
                    Mid: { Temp: 0 },
                    High: { Temp: 0 }
                },
                UPS: ((config.Power as any)?.UPS || []).map((u: any) => ({
                    VoltageIn: u?.VoltageIn ?? 230,
                    VoltageOut: u?.VoltageOut ?? 24,
                    CurrentOut: 0,
                    Temp: 0,
                    Uptime: {
                        Hours: 0,
                        HoursMax: 50000,
                        OVCcount: 0,
                        OVTcount: 0,
                        Battery: {
                            Hours: 0,
                            HoursMax: 10000,
                            NumTransfers: 0,
                            RuntimeTotal: 0
                        }
                    }
                })),
                Bus: (config.Power?.Bus || []).map((b: any) => ({
                    Voltage: typeof b.Voltage === 'number' ? b.Voltage : parseFloat(String(b.Voltage)) || 0,
                    Current: 0
                })),
                PSU: (config.Power?.PSU || []).map((p) => ({
                    VoltageIn: p.VoltageIn ?? 230,
                    VoltageOut: p.VoltageOut ?? 0,
                    CurrentOut: 0,
                    Temp: 0,
                    Uptime: {
                        Hours: 0,
                        HoursMax: 50000,
                        OVCcount: 0,
                        OVTcount: 0
                    }
                })),
                Sections: (config.Sections ?? []).map((sec) => ({
                    Uptime: { Light: 0, LightMax: 50000 },
                    Cells: Array.from({ length: sec.Rows * sec.Cols || 0 }, () => ({
                        Uptime: {
                            Cell: 0,
                            CellMax: 100000,
                            Door: 0,
                            DoorMax: 100000,
                            Light: 0,
                            LightMax: 50000
                        }
                    })),
                    Lift: sec.Type == SECTION_TYPE.SPIRAL ? {
                        Uptime: {
                            Lift: 0,
                            LiftMax: 100000,
                            Motor: 0,
                            MotorMax: 100000,
                            Reducer: 0,
                            ReducerMax: 100000,
                            Drive: 0,
                            DriveMax: 100000
                        }
                    } : undefined,
                    DeliveryBox: sec.Type == SECTION_TYPE.SPIRAL ? {
                        Uptime: {
                            Lock: 0,
                            LockMax: 100000,
                            Door: 0,
                            DoorMax: 100000
                        }
                    } : undefined
                }))
            },
            Config: config
        };

        // Подписываемся на события обновления от Proxy
        this.on('update', (event: IEventStateUpdate) => {
            // Если изменение пришло извне (applyExternalState), не отправляем его обратно в брокеры
            if (this._isApplyingExternal) return;

            const topic = event.topic || event.path.join('/');
            this.onUpdate({ prop: topic, state: event.state });
        });

        // Пропускаем весь корневой объект через фабрику
        this.Machine = createReactiveState(rawState, this);

        // Рекурсивно генерируем события update с init = true
        this.emitInitialTree(rawState);
    }

    /**
     * Применяет изменения, полученные от внешних брокеров (MQTT/Redis).
     * Безопасно парсит путь и обновляет реактивное дерево.
     * 
     * @param topic - Путь в формате 'path/to/prop' (возможно с rootTopic)
     * @param payload - Новое значение
     */
    public ApplyExternalState(topic: string, payload: any) {
        // Убираем корневой префикс, чтобы получить путь внутри объекта state
        const relativePath = topic.replace(`${this.rootTopic}`, '');
        const keys = relativePath.startsWith('/') ? relativePath.slice(1).split('/') : relativePath.split('/');

        let current: any = this.Machine;

        // Итеративно спускаемся по дереву объекта
        for (let i = 0; i < keys.length - 1; i++) {
            const key = keys[i];
            if (current[key] === undefined) {
                return;
            }
            current = current[key];
        }

        const lastKey = keys[keys.length - 1];

        let parsedValue: any = payload;
        if (!isNaN(Number(payload))) parsedValue = Number(payload);
        if (payload === 'true') parsedValue = true;
        if (payload === 'false') parsedValue = false;

        // Проверяем существование поля перед записью, чтобы избежать засорения стейта
        if (current && (current.hasOwnProperty(lastKey) || current[lastKey] !== undefined)) {
            current[lastKey] = parsedValue;
        }
    }

    /**
     * Рекурсивно обходит дерево состояния и вызывает событие 'update' 
     * с флагом init: true для всех листовых свойств.
     */
    private emitInitialTree(obj: any, basePath: string[] = []) {
        if (obj === null || typeof obj !== 'object') {
            return;
        }

        for (const key of Object.keys(obj)) {
            // Пропускаем служебные поля
            if (key.startsWith('_')) continue;

            const value = obj[key];
            // Пропускаем методы
            if (typeof value === 'function') continue;

            const currentPath = [...basePath, key];

            if (typeof value === 'object' && value !== null) {
                this.emitInitialTree(value, currentPath);
            } else {
                // Генерируем событие для скалярного значения (листа)
                this.emit('update', {
                    path: currentPath,
                    topic: currentPath.join('/'),
                    state: value,
                    init: true
                } as IEventStateUpdate);
            }
        }
    }

    private onUpdate({ prop, state }: { prop: string, state: any }) {
        const fullTopic = `${this.rootTopic}/${prop}`;
        for (const service of this.portServices) {
            service.Pub(fullTopic, String(state));
        }
    }

    Destroy() {
        this.removeAllListeners('update');
    }

    Reset() {
        for (let section of Object.values(this.Machine.States.Sections)) {
            section.Reset();
        }
        for (let port of this.portServices) {
            port.ClearRetained?.();
        }
    }
}

export default StatesController;
