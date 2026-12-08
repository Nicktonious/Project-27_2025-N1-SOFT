import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import {
    API_ROUTES,
    type InitStatesRequest,
    type InitStatesResponse,
    type PresetsResponse,
} from '@shared/api.contract.ts';
import { findTargetSection, resolveScenarioChannels } from '@shared/channels.ts';
import {
    TestScenarioSchema,
    type GlobalStates,
    type MachineConfig,
    type TestScenarioInput,
} from '@shared/scenario.schema.ts';
import { useTestRun } from '../../hooks/useTestRun.ts';
import {
    deleteUserPreset,
    downloadScenarioAsJson,
    isUserPresetKey,
    readUserPresets,
    saveUserPreset,
    USER_PRESET_PREFIX,
} from '../../utils/userPresets.ts';
import { MachineConfigLoader } from '../form/MachineConfigLoader.tsx';
import { ScenarioConfigurator } from '../form/ScenarioConfigurator.tsx';
import { ResultsPanel } from '../results/ResultsPanel.tsx';
import styles from './AppShell.module.css';
import { HeaderBar } from './HeaderBar.tsx';
import { SplitLayout } from './SplitLayout.tsx';

const DEFAULT_PRESET_KEY = 'test1_1';

const FALLBACK_SCENARIO: TestScenarioInput = {
    name: 'Новый сценарий',
    description: '',
    sectionId: '0',
    order: { command: 'GetItem', cells: [{ row: 0, column: 0, quantity: 1, expectedResult: 'OK' }] },
    timeoutMs: 15000,
};

export function AppShell() {
    const [presets, setPresets] = useState<Record<string, TestScenarioInput>>({});
    const [userPresets, setUserPresets] = useState<Record<string, TestScenarioInput>>(() => readUserPresets());
    const [selectedPreset, setSelectedPreset] = useState(DEFAULT_PRESET_KEY);
    const [baseStates, setBaseStates] = useState<GlobalStates | null>(null);
    const [isLoadingStates, setIsLoadingStates] = useState(false);
    const [initError, setInitError] = useState<string | null>(null);
    const testRun = useTestRun();

    const form = useForm<TestScenarioInput>({
        resolver: zodResolver(TestScenarioSchema) as Resolver<TestScenarioInput>,
        defaultValues: FALLBACK_SCENARIO,
        mode: 'onChange',
    });

    useEffect(() => {
        let cancelled = false;
        fetch(API_ROUTES.presets)
            .then(async (res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return (await res.json()) as PresetsResponse;
            })
            .then((data) => {
                if (cancelled) return;
                setPresets(data);
                const firstKey = data[DEFAULT_PRESET_KEY] ? DEFAULT_PRESET_KEY : Object.keys(data)[0];
                if (firstKey && data[firstKey]) {
                    setSelectedPreset(firstKey);
                    form.reset(resolveScenarioChannels(data[firstKey], form.getValues('machineConfig')));
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setInitError(
                        `Не удалось загрузить пресеты с сервера: ${err instanceof Error ? err.message : String(err)}`
                    );
                }
            });
        return () => {
            cancelled = true;
        };
    }, [form]);

    const allPresets = useMemo(() => ({ ...presets, ...userPresets }), [presets, userPresets]);

    const presetEntries = useMemo(
        () => [
            ...Object.entries(presets).map(([key, val]) => ({
                key,
                label: val.name ?? key,
            })),
            ...Object.entries(userPresets).map(([key, val]) => ({
                key,
                label: `[Мой] ${val.name ?? key.slice(USER_PRESET_PREFIX.length)}`,
            })),
        ],
        [presets, userPresets]
    );

    const values = useWatch({ control: form.control });
    const parsedCheck = TestScenarioSchema.safeParse(values);
    const machineConfig = values.machineConfig as MachineConfig | undefined;

    const initStatesFromConfig = async (cfg: MachineConfig) => {
        setIsLoadingStates(true);
        setInitError(null);
        try {
            const payload: InitStatesRequest = { machineConfig: cfg };
            const response = await fetch(API_ROUTES.statesInit, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!response.ok) {
                const text = await response.text();
                throw new Error(text || `HTTP ${response.status}`);
            }
            const data = (await response.json()) as Partial<InitStatesResponse>;
            setBaseStates(data.states ?? null);
        } catch (err) {
            setBaseStates(null);
            setInitError(
                `Не удалось инициализировать StatesController: ${err instanceof Error ? err.message : String(err)}`
            );
        } finally {
            setIsLoadingStates(false);
        }
    };

    const handleSelectPreset = (key: string) => {
        const preset = allPresets[key];
        if (!preset) return;
        setSelectedPreset(key);
        form.reset(resolveScenarioChannels(preset, machineConfig));
    };

    const handleResetPreset = () => {
        const preset = allPresets[selectedPreset];
        if (!preset) return;
        form.reset(resolveScenarioChannels(preset, machineConfig));
    };

    const handleSaveUserPreset = (name: string) => {
        const { key, presets: nextUserPresets } = saveUserPreset(name, form.getValues());
        setUserPresets(nextUserPresets);
        setSelectedPreset(key);
    };

    const handleDeleteUserPreset = () => {
        if (!isUserPresetKey(selectedPreset)) return;
        const nextUserPresets = deleteUserPreset(selectedPreset);
        setUserPresets(nextUserPresets);
        const fallbackKey = presets[DEFAULT_PRESET_KEY] ? DEFAULT_PRESET_KEY : Object.keys(presets)[0];
        if (fallbackKey && presets[fallbackKey]) {
            setSelectedPreset(fallbackKey);
            form.reset(resolveScenarioChannels(presets[fallbackKey], machineConfig));
        }
    };

    const handleDownloadPreset = () => {
        downloadScenarioAsJson(form.getValues());
    };

    const handleLoadMachineConfig = (rawCfg: Record<string, unknown>) => {
        const cfg = rawCfg as unknown as MachineConfig;
        const currentValues = form.getValues();
        const targetSec = findTargetSection(cfg, currentValues.sectionId);
        const nextScenario = resolveScenarioChannels(
            {
                ...currentValues,
                sectionId: targetSec ? String(targetSec.ID) : (currentValues.sectionId ?? '0'),
                statesOverride: undefined,
            },
            cfg
        );
        form.reset(nextScenario);
        void initStatesFromConfig(cfg);
    };

    const handleClearMachineConfig = () => {
        testRun.resetRun();
        form.setValue('machineConfig', undefined, { shouldDirty: true });
        form.setValue('statesOverride', undefined, { shouldDirty: false });
        setBaseStates(null);
        setInitError(null);
    };

    const handleStartRun = () => {
        if (!parsedCheck.success) return;
        void testRun.startRun({
            scenario: parsedCheck.data,
        });
    };

    const restPayload = {
        scenario: parsedCheck.success ? parsedCheck.data : values,
    };

    const validationErrors = parsedCheck.success
        ? []
        : parsedCheck.error.issues.map((i) => ({
              path: i.path.join('.') || 'root',
              message: i.message,
          }));

    return (
        <div className={styles.shell}>
            <HeaderBar
                isValid={parsedCheck.success}
                hasMachineConfig={Boolean(machineConfig)}
                runStatus={testRun.status}
                onStartRun={handleStartRun}
                onAbortRun={() => void testRun.abortRun()}
            />

            {!machineConfig ? (
                <main className={styles.emptyMain}>
                    <MachineConfigLoader
                        onLoadConfig={handleLoadMachineConfig}
                        isLoading={isLoadingStates}
                        error={initError}
                    />
                </main>
            ) : (
                <SplitLayout
                    left={
                        <ScenarioConfigurator
                            form={form}
                            presetKeys={presetEntries}
                            selectedPreset={selectedPreset}
                            isUserPreset={isUserPresetKey(selectedPreset)}
                            restPayload={restPayload}
                            validationErrors={validationErrors}
                            baseStates={baseStates as unknown as Record<string, unknown> | null}
                            isLoadingStates={isLoadingStates}
                            initError={initError}
                            onSelectPreset={handleSelectPreset}
                            onResetPreset={handleResetPreset}
                            onSaveUserPreset={handleSaveUserPreset}
                            onDeleteUserPreset={handleDeleteUserPreset}
                            onDownloadPreset={handleDownloadPreset}
                            onRetryInitStates={() => void initStatesFromConfig(machineConfig)}
                            onClearMachineConfig={handleClearMachineConfig}
                        />
                    }
                    right={
                        <ResultsPanel
                            runId={testRun.runId}
                            status={testRun.status}
                            timeline={testRun.timeline}
                            channelEvents={testRun.channelEvents}
                            report={testRun.report}
                            error={testRun.error}
                            expectedCells={
                                values.order?.command === 'GetItem' || values.order?.command === 'RotateSpiral'
                                    ? values.order.cells
                                    : []
                            }
                        />
                    }
                />
            )}
        </div>
    );
}
