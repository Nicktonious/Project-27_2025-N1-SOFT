import type { EventEmitter2 } from 'eventemitter2';

export interface ChannelEventRecord {
    channel: string;
    value: unknown;
}

export declare class ProxyChannelStub {
    Events: EventEmitter2;
    GetValue(channel: string): unknown;
    SetValue(channel: string, value: unknown, opts?: { autoAck?: boolean }): void;
    inject(channel: string, value: unknown, opts?: { emit?: boolean }): this;
    seed(valuesMap: Record<string, unknown>, opts?: { emit?: boolean }): this;
    onSet(channel: string, handler: (value: unknown) => void): () => void;
    getSetHistory(channel?: string): ChannelEventRecord[];
    getGetHistory(channel?: string): ChannelEventRecord[];
    clearHistory(): this;
    reset(opts?: { removeListeners?: boolean }): this;
}
