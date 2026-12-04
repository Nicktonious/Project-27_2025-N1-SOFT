import type ClassVendingSectionFacadeType from '#js/srvSpiralSection/js/srvVendingSectionFacade.js';
import type { SpiralSectionState as SpiralSectionStateType } from '#js/srvSpiralSection/js/srvSpiralSectionStates.ts';
import type BaseSectionStateType from '#js/srvStatesController/js/srvBaseSectionState.ts';
import type StatesControllerType from '#js/srvStatesController/js/srvSectionStateController.ts';
import type { MachineConfig, SectionConfig } from '#js/srvStatesController/ts/IMachineConfig.ts';
import type { DeviceEmulator as DeviceEmulatorType } from '#js/VMEmulator/index.js';
import type { ProxyChannelStub as ProxyChannelStubType } from '#root/tests/helpers/ProxyChannelStub.js';
import { applyDeepPatch } from '../../shared/patch.js';
import type { FacadeResponseItem, NormalizedScenario } from '../../shared/scenario.schema.js';
import type { PushTimelineEvent } from './ReportBuilder.js';

const { SpiralSectionState } = require('#js/srvSpiralSection/js/srvSpiralSectionStates.js') as {
    SpiralSectionState: typeof SpiralSectionStateType;
};
const BaseSectionState = (
    require('#js/srvStatesController/js/srvBaseSectionState.js') as { default: typeof BaseSectionStateType }
).default;
const { ProxyChannelStub } = require('#root/tests/helpers/ProxyChannelStub.js') as {
    ProxyChannelStub: typeof ProxyChannelStubType;
};
const StatesController = (
    require('#js/srvStatesController/js/srvSectionStateController.js') as { default: typeof StatesControllerType }
).default;
const ClassVendingSectionFacade = (
    require('#js/srvSpiralSection/js/srvVendingSectionFacade.js') as { default: typeof ClassVendingSectionFacadeType }
).default;
const { DeviceEmulator } = require('#js/VMEmulator/index.js') as { DeviceEmulator: typeof DeviceEmulatorType };
const { PostomatSectionAdapter, buildPostomatParams } = require(
    '#js/VMEmulator/js/temp/PostomatSectionAdapter.js'
) as {
    PostomatSectionAdapter: new (params: Record<string, unknown>) => SectionRunnerFacade;
    buildPostomatParams: (secConf: SectionConfig) => {
        channels: Record<string, unknown>;
        advOpts: Record<string, unknown>;
        size: { rows: number; cols: number };
    };
};

export interface SectionRunnerFacade {
    Events: { on(event: string, listener: (msg: FacadeResponseItem) => void): unknown };
    PerformTransaction(tx: Record<string, unknown>): Promise<unknown>;
    Reset(): void;
    Section?: { Box?: { unlockTimeout: number }; Abort?: () => void };
}

export interface ScenarioRunOptions {
    config?: MachineConfig;
    statesController?: StatesControllerType;
}

export function resolveMachineAndSectionConfig(
    scenario: NormalizedScenario,
    opts: ScenarioRunOptions
): { config: MachineConfig; secConf: SectionConfig } {
    const config =
        opts.statesController?.Machine.Config ??
        opts.config ??
        (scenario.machineConfig as MachineConfig | undefined);
    if (!config) {
        throw new Error('MachineConfig обязателен для запуска сценария (должен поступать сверху).');
    }
    const secConf = config.Sections.find((s) => String(s.ID) === String(scenario.section.id)) ?? config.Sections[0];
    if (!secConf) {
        throw new Error('В MachineConfig не найдено ни одной секции.');
    }
    return { config, secConf };
}

export function createStatesController(
    config: MachineConfig,
    statesOverride?: Record<string, unknown>,
    existing?: StatesControllerType
): StatesControllerType {
    if (existing) return existing;
    const sections = (config.Sections ?? []).map((secConf) => {
        if (String(secConf.Type) === 'POST') {
            const secState = new BaseSectionState({ ...secConf, IOList: [] });
            secState.ID = secConf.ID;
            return secState;
        }
        const secState = new SpiralSectionState({
            ...secConf,
            IOList: [],
        });
        secState.ID = secConf.ID;
        return secState;
    });
    const statesController = new StatesController({ portServices: [], sections }, config);
    if (statesOverride) {
        applyDeepPatch(statesController.Machine.States as unknown as Record<string, unknown>, statesOverride);
    }
    return statesController;
}

export function createEmulatorEnv(
    secConf: SectionConfig,
    channelsPatch: Record<string, unknown>
): { stub: ProxyChannelStubType; emu: DeviceEmulatorType } {
    const stub = new ProxyChannelStub();
    const isPost = String(secConf.Type) === 'POST';
    const postParams = isPost ? buildPostomatParams(secConf) : null;
    const emu = new DeviceEmulator({
        ProxyCh: stub,
        channels: isPost
            ? { cellChannels: postParams!.channels }
            : (secConf.Channels as unknown as Record<string, unknown>),
        size: postParams?.size ?? { rows: secConf.Rows, cols: secConf.Cols },
        advOpts: postParams?.advOpts,
    });
    emu.seedDefaults(channelsPatch);
    return { stub, emu };
}

export function createFacadeEnv(
    secConf: SectionConfig,
    stub: ProxyChannelStubType,
    statesController: StatesControllerType,
    pushEvent: PushTimelineEvent,
    emulatorOpts?: { boxUnlockTimeoutSec?: number }
): SectionRunnerFacade {
    if (String(secConf.Type) === 'POST') {
        const sectionState =
            statesController.Machine.States.Sections.find((s) => String(s.ID) === String(secConf.ID)) ??
            statesController.Machine.States.Sections[0];
        return new PostomatSectionAdapter({
            sectionConfig: secConf,
            ProxyCh: stub,
            ProxyLogger: { Log: (entry: { level: string; msg: string }) => pushEvent('log', entry.msg, { level: entry.level }) },
            sectionState,
        });
    }
    const facade = new ClassVendingSectionFacade({
        sectionId: secConf.ID,
        ProxyCh: stub,
        StatesController: statesController,
        ProxyLogger: { TransactionID: '', Log: (entry) => pushEvent('log', entry.msg, { level: entry.level }) },
    }) as unknown as SectionRunnerFacade;
    if (facade.Section?.Box && typeof emulatorOpts?.boxUnlockTimeoutSec === 'number') {
        facade.Section.Box.unlockTimeout = emulatorOpts.boxUnlockTimeoutSec;
    }
    return facade;
}
