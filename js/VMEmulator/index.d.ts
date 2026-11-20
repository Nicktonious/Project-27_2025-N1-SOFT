import type { ProxyChannelStub } from '../../tests/helpers/ProxyChannelStub.js';

export declare class DeviceEmulator {
    flags: Record<string, unknown>;
    constructor(params: {
        ProxyCh: ProxyChannelStub;
        channels: Record<string, unknown>;
        size?: { rows: number; cols: number };
    });
    seedDefaults(overrides?: Record<string, unknown>): this;
    configure(patch?: Record<string, unknown>): this;
    attachSectionSimulation(opts?: Record<string, unknown>): this;
    cleanup(): void;
}
