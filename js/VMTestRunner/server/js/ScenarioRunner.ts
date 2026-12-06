import { EventEmitter2 } from 'eventemitter2';
import { resolveScenarioChannels } from '../../shared/channels.js';
import {
    parseScenario,
    type ChannelChangeEvent,
    type FacadeResponseItem,
    type MachineConfig,
    type NormalizedScenario,
    type ScenarioReport,
    type SectionConfig,
    type TestScenarioInput,
} from '../../shared/scenario.schema.js';
import { FaultDispatcher } from './FaultDispatcher.js';
import { ScenarioReportBuilder, type PushTimelineEvent } from './ReportBuilder.js';
import {
    createEmulatorEnv,
    createFacadeEnv,
    createStatesController,
    resolveMachineAndSectionConfig,
    type ScenarioRunOptions,
    type SectionRunnerFacade,
} from './runContext.js';

export type { ScenarioRunOptions };

const INIT_SETTLE_MS = 80;

export interface PreparedScenario {
    scenario: NormalizedScenario;
    config: MachineConfig;
    secConf: SectionConfig;
}

export function prepareScenario(rawScenario: TestScenarioInput, opts: ScenarioRunOptions = {}): PreparedScenario {
    const configCandidate = opts.config ?? rawScenario.machineConfig;
    const scenario = parseScenario(resolveScenarioChannels(rawScenario, configCandidate));
    const { config, secConf } = resolveMachineAndSectionConfig(scenario, opts);
    return { scenario, config, secConf };
}

function buildTransactionPayload(order: NormalizedScenario['order'], fallbackId: string): Record<string, unknown> {
    const base = { Command: order.command, ID: order.id ?? fallbackId };
    if (order.command === 'GetItem' || order.command === 'RotateSpiral') {
        return { ...base, Cells: order.cells };
    }
    if (order.command === 'SetLiftLevel') {
        return { ...base, Level: order.level };
    }
    return base;
}

/**
 * Оркестратор прогона JSON-сценариев поверх реального StatesController, DeviceEmulator и Facade.
 */
export class ScenarioRunner extends EventEmitter2 {
    private abortFn: (() => void) | null = null;
    private abortRequested = false;

    abort(): boolean {
        if (this.abortFn) {
            this.abortFn();
            return true;
        }
        this.abortRequested = true;
        return true;
    }

    async run(rawScenario: TestScenarioInput, opts: ScenarioRunOptions = {}): Promise<ScenarioReport> {
        return this.runPrepared(prepareScenario(rawScenario, opts));
    }

    async runPrepared({ scenario, config, secConf }: PreparedScenario): Promise<ScenarioReport> {
        this.abortRequested = false;
        const report = new ScenarioReportBuilder(scenario.name, (ev) => this.emit('timeline', ev));
        const statesController = createStatesController(config, scenario.statesOverride);
        const { stub, emu } = createEmulatorEnv(secConf, scenario.channelsPatch);
        const facade = createFacadeEnv(secConf, stub, statesController, report.addEvent, {
            boxUnlockTimeoutSec: scenario.emulator.boxUnlockTimeoutSec,
        });
        let dispatcher: FaultDispatcher | null = null;
        const onChannelEvent = (eventName: string | string[], payload: unknown) => {
            const name = Array.isArray(eventName) ? eventName.join('.') : String(eventName);
            if (!name.endsWith('-value')) return;
            const ev: ChannelChangeEvent = {
                timestamp: Date.now(),
                channel: name.slice(0, -'-value'.length),
                value: (payload as { Value?: unknown } | undefined)?.Value,
            };
            this.emit('channel', ev);
        };

        try {
            await new Promise((r) => setTimeout(r, INIT_SETTLE_MS));
            stub.clearHistory();
            report.clearTimeline();
            stub.Events.onAny(onChannelEvent);

            emu.attachSectionSimulation(scenario.emulator);

            dispatcher = new FaultDispatcher({
                stub,
                statesController,
                emu,
                onFaultTriggered: (info) => report.addFault(info),
            });

            facade.Events.on('response', (msg: FacadeResponseItem) => report.addResponse(msg));

            dispatcher.applyStartFaults(scenario.faults);
            dispatcher.armRuntimeFaults(scenario.faults);
            report.addEvent('lifecycle', `Старт сценария "${scenario.name}" (${scenario.order.command})`);

            if (this.abortRequested) {
                report.addEvent('lifecycle', 'Сценарий прерван пользователем', { level: 'W' });
                return report.build({ aborted: true, timedOut: false, statesController, stub });
            }

            const txPromise = facade.PerformTransaction(
                buildTransactionPayload(scenario.order, `tx-hmi-${report.startedAtMs}`)
            );
            const { aborted, timedOut } = await this.awaitTransaction(
                txPromise,
                facade,
                scenario.timeoutMs,
                report.addEvent
            );

            return report.build({ aborted, timedOut, statesController, stub });
        } finally {
            this.abortFn = null;
            stub.Events.offAny(onChannelEvent);
            dispatcher?.cleanup();
            emu.cleanup();
            facade.Reset();
            stub.reset({ removeListeners: true });
        }
    }

    private awaitTransaction(
        txPromise: Promise<unknown>,
        facade: SectionRunnerFacade,
        timeoutMs: number,
        pushEvent: PushTimelineEvent
    ): Promise<{ aborted: boolean; timedOut: boolean }> {
        return new Promise((resolve) => {
            let settled = false;
            let aborted = false;
            let timedOut = false;

            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(watchdog);
                resolve({ aborted, timedOut });
            };

            this.abortFn = () => {
                aborted = true;
                pushEvent('lifecycle', 'Сценарий прерван пользователем', { level: 'W' });
                facade.Section?.Abort?.();
                finish();
            };

            const watchdog = setTimeout(() => {
                timedOut = true;
                pushEvent('lifecycle', `Превышен watchdog-таймаут ${timeoutMs} мс`, { level: 'E' });
                facade.Section?.Abort?.();
                finish();
            }, timeoutMs);

            txPromise.then(finish, (err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                pushEvent('log', `Исключение транзакции: ${msg}`, { level: 'E' });
                finish();
            });
        });
    }
}
