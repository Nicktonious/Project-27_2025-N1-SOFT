import type { EventEmitter2 } from 'eventemitter2';
import type StatesController from '../../srvStatesController/js/srvSectionStateController.ts';
import type { ProxyChannelStub } from '../../../tests/helpers/ProxyChannelStub.js';

export interface FacadeProxyLogger {
    TransactionID?: string;
    Log(entry: { level: string; msg: string }): void;
}

export interface VendingSectionFacadeParams {
    sectionId: string | number;
    ProxyCh: ProxyChannelStub;
    StatesController: StatesController;
    ProxyLogger?: FacadeProxyLogger;
}

export default class ClassVendingSectionFacade {
    Events: EventEmitter2;
    Section: {
        Box: { unlockTimeout: number };
        Abort(): void;
        on(event: string, listener: (...args: any[]) => void): void;
    };
    constructor(params: VendingSectionFacadeParams);
    PerformTransaction(tx: Record<string, unknown>): Promise<unknown>;
    Reset(): void;
}
