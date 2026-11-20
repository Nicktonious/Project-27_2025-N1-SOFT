import type ClassVendingSectionFacadeType from '#js/srvSpiralSection/js/srvVendingSectionFacade.js';
import type { SpiralSectionState as SpiralSectionStateType } from '#js/srvSpiralSection/js/srvSpiralSectionStates.ts';
import type StatesControllerType from '#js/srvStatesController/js/srvSectionStateController.ts';
import type { MachineConfig, SectionConfig } from '#js/srvStatesController/ts/IMachineConfig.ts';
import type { DeviceEmulator as DeviceEmulatorType } from '#js/VMEmulator/index.js';
import type { ProxyChannelStub as ProxyChannelStubType } from '#root/tests/helpers/ProxyChannelStub.js';
import { applyDeepPatch } from '../../shared/patch.js';
import type { NormalizedScenario } from '../../shared/scenario.schema.js';
import type { PushTimelineEvent } from './ReportBuilder.js';

const { SpiralSectionState } = require('#js/srvSpiralSection/js/srvSpiralSectionStates.js') as {
    SpiralSectionState: typeof SpiralSectionStateType;
};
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
    const emu = new DeviceEmulator({
        ProxyCh: stub,
        channels: secConf.Channels as unknown as Record<string, unknown>,
        size: { rows: secConf.Rows, cols: secConf.Cols },
    });
    emu.seedDefaults(channelsPatch);
    return { stub, emu };
}

export function createFacadeEnv(
    secConf: SectionConfig,
    stub: ProxyChannelStubType,
    statesController: StatesControllerType,
    pushEvent: PushTimelineEvent
): ClassVendingSectionFacadeType {
    return new ClassVendingSectionFacade({
        sectionId: secConf.ID,
        ProxyCh: stub,
        StatesController: statesController,
        ProxyLogger: { TransactionID: '', Log: (entry) => pushEvent('log', entry.msg, { level: entry.level }) },
    });
}
