/**
 * Базовый класс аппаратного узла эмулятора (Lift, SpiralSection).
 * Инкапсулирует управление таймерами и инъекцию тока/напряжения в буферы каналов.
 */
class BaseHardwareUnit {
    /**
     * @param {object} params
     * @param {import('../../../tests/helpers/ProxyChannelStub.js').ProxyChannelStub} params.proxy
     * @param {Record<string, any>} params.channels
     * @param {number} [params.currentSamples=2]
     * @param {number} [params.voltageSamples=3]
     */
    constructor({ proxy, channels, currentSamples = 2, voltageSamples = 3 }) {
        this.proxy = proxy;
        this.channels = channels;
        this.defaultCurrentSamples = currentSamples;
        this.defaultVoltageSamples = voltageSamples;
        this.pendingTimers = new Set();
    }

    _delay(ms, signal) {
        if (signal?.aborted) return Promise.resolve(false);
        return new Promise((res) => {
            const onAbort = () => {
                clearTimeout(t);
                this.pendingTimers.delete(t);
                res(false);
            };
            const t = setTimeout(() => {
                signal?.removeEventListener('abort', onAbort);
                this.pendingTimers.delete(t);
                res(true);
            }, ms);
            this.pendingTimers.add(t);
            signal?.addEventListener('abort', onAbort, { once: true });
        });
    }

    /**
     * Установка значения датчика тока и прокачка циклического буфера.
     * @param {number} ampValue
     * @param {{ pushToBuffer?: boolean, samples?: number }} [opts]
     */
    setCurrent(ampValue, { pushToBuffer = true, samples = this.defaultCurrentSamples } = {}) {
        if (!this.channels?.current) return this;
        if (pushToBuffer) {
            for (let i = 0; i < samples; i++) {
                this.proxy.inject(this.channels.current, ampValue, { emit: true });
            }
        } else {
            this.proxy.inject(this.channels.current, ampValue, { emit: false });
        }
        return this;
    }

    /**
     * Установка напряжения ИП и прокачка циклического буфера.
     * @param {number} voltValue
     * @param {{ pushToBuffer?: boolean, samples?: number }} [opts]
     */
    setVoltage(voltValue, { pushToBuffer = true, samples = this.defaultVoltageSamples } = {}) {
        if (!this.channels?.voltage) return this;
        if (pushToBuffer) {
            for (let i = 0; i < samples; i++) {
                this.proxy.inject(this.channels.voltage, voltValue, { emit: true });
            }
        } else {
            this.proxy.inject(this.channels.voltage, voltValue, { emit: false });
        }
        return this;
    }

    /**
     * Подача импульса тока на время `durationMs` с возвратом к `resumeCurrent`.
     * @param {number} spikeCurrent
     * @param {number} durationMs
     * @param {number} [resumeCurrent]
     */
    async pulseCurrent(spikeCurrent, durationMs, resumeCurrent = this.CURR?.workOk ?? 0) {
        this.setCurrent(spikeCurrent, { pushToBuffer: true });
        await this._delay(durationMs);
        this.setCurrent(resumeCurrent, { pushToBuffer: true });
    }

    cleanup() {
        for (const t of this.pendingTimers) {
            clearTimeout(t);
        }
        this.pendingTimers.clear();
    }
}

module.exports = { BaseHardwareUnit };
