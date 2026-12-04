import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import { TestScenarioSchema, type TestScenarioInput } from '@shared/scenario.schema.ts';
import { useSectionContext } from '../../hooks/useSectionContext.ts';
import { useTestRun } from '../../hooks/useTestRun.ts';
import { resolveScenarioChannels } from '../../utils/channels.ts';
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
import { HeaderBar } from './HeaderBar.tsx';
import styles from './AppShell.module.css';

const DEFAULT_PRESET_KEY = 'test1_1';
const SPLIT_STORAGE_KEY = 'vmtestrunner:splitPct';

function readInitialSplitPct(): number {
    try {
        const val = Number(localStorage.getItem(SPLIT_STORAGE_KEY));
        return Number.isFinite(val) && val >= 25 && val <= 75 ? val : 55;
    } catch {
        return 55;
    }
}

const FALLBACK_SCENARIO: TestScenarioInput = {
    name: 'Новый сценарий',
    description: '',
    section: { id: '0', rows: 8, cols: 12, powerBus: 'BUS-1' },
    order: { command: 'GetItem', cells: [{ row: 0, column: 0, quantity: 1, expectedResult: 'OK' }] },
    timeoutMs: 15000,
};

export function AppShell() {
    const { selectedSectionType } = useSectionContext();
    const [presets, setPresets] = useState<Record<string, TestScenarioInput>>({});
    const [userPresets, setUserPresets] = useState<Record<string, TestScenarioInput>>(() => readUserPresets());
    const [selectedPreset, setSelectedPreset] = useState(DEFAULT_PRESET_KEY);
    const [baseStates, setBaseStates] = useState<Record<string, unknown> | null>(null);
    const [isLoadingStates, setIsLoadingStates] = useState(false);
    const [initError, setInitError] = useState<string | null>(null);
    const [splitPct, setSplitPct] = useState<number>(readInitialSplitPct);
    const [collapsedPane, setCollapsedPane] = useState<'left' | 'right' | null>(null);
    const mainRef = useRef<HTMLElement>(null);
    const testRun = useTestRun();

    const form = useForm<TestScenarioInput>({
        resolver: zodResolver(TestScenarioSchema) as Resolver<TestScenarioInput>,
        defaultValues: FALLBACK_SCENARIO,
        mode: 'onChange',
    });

    useEffect(() => {
        let cancelled = false;
        fetch('/api/presets')
            .then(async (res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return (await res.json()) as Record<string, TestScenarioInput>;
            })
            .then((data) => {
                if (cancelled) return;
                setPresets(data);
                const firstKey = data[DEFAULT_PRESET_KEY] ? DEFAULT_PRESET_KEY : Object.keys(data)[0];
                if (firstKey && data[firstKey]) {
                    setSelectedPreset(firstKey);
                    const currentCfg = form.getValues('machineConfig') as Record<string, unknown> | undefined;
                    form.reset(resolveScenarioChannels(data[firstKey], currentCfg));
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setInitError(`Не удалось загрузить пресеты с сервера: ${err instanceof Error ? err.message : String(err)}`);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [form]);

    const allPresets = useMemo(
        () => ({ ...presets, ...userPresets }),
        [presets, userPresets]
    );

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
    const machineConfig = values.machineConfig as Record<string, unknown> | undefined;

    const initStatesFromConfig = async (cfg: Record<string, unknown>) => {
        setIsLoadingStates(true);
        setInitError(null);
        try {
            const response = await fetch('/api/states/init', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ machineConfig: cfg }),
            });
            if (!response.ok) {
                const text = await response.text();
                throw new Error(text || `HTTP ${response.status}`);
            }
            const data = (await response.json()) as { states?: Record<string, unknown> };
            setBaseStates(data.states ?? null);
        } catch (err) {
            setBaseStates(null);
            setInitError(
                `Не удалось инициализировать StatesController: ${err instanceof Error ? err.message : String(err)}`,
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

    const handleSplitterPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement).closest('button')) return;
        const container = mainRef.current;
        if (!container) return;
        e.preventDefault();
        const rect = container.getBoundingClientRect();

        const onMove = (moveEv: PointerEvent) => {
            const pct = ((moveEv.clientX - rect.left) / rect.width) * 100;
            const clamped = Math.min(75, Math.max(25, Math.round(pct)));
            setSplitPct(clamped);
            localStorage.setItem(SPLIT_STORAGE_KEY, String(clamped));
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    };

    const handleLoadMachineConfig = (cfg: Record<string, unknown>) => {
        const resolved = resolveScenarioChannels(form.getValues(), cfg);
        form.reset(resolved);
        form.setValue('statesOverride', undefined, { shouldDirty: false, shouldValidate: false });
        const sections = (
            cfg as {
                Sections?: Array<{ ID: string; Rows?: number; Cols?: number; PowerBus?: string; Type?: string }>;
            }
        ).Sections;
        const firstSpiral = sections?.find((s) => s.Type === 'SPIRAL') ?? sections?.[0];
        if (firstSpiral) {
            form.setValue('section.id', String(firstSpiral.ID));
            if (typeof firstSpiral.Rows === 'number') form.setValue('section.rows', firstSpiral.Rows);
            if (typeof firstSpiral.Cols === 'number') form.setValue('section.cols', firstSpiral.Cols);
            if (typeof firstSpiral.PowerBus === 'string') form.setValue('section.powerBus', firstSpiral.PowerBus);
        }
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
            sectionType: selectedSectionType,
            scenario: parsedCheck.data,
        });
    };

    const restPayload = {
        sectionType: selectedSectionType,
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
                <main ref={mainRef} className={styles.main}>
                    {collapsedPane === 'left' ? (
                        <div className={styles.collapsedPane}>
                            <button
                                type="button"
                                className={styles.collapseBtn}
                                title="Развернуть конфигуратор"
                                onClick={() => setCollapsedPane(null)}
                            >
                                ▶
                            </button>
                            <span className={styles.collapsedLabel}>Конфигуратор</span>
                        </div>
                    ) : (
                        <div
                            className={collapsedPane === 'right' ? styles.paneFull : styles.pane}
                            style={collapsedPane === null ? { width: `calc(${splitPct}% - 17px)` } : undefined}
                        >
                            <ScenarioConfigurator
                                form={form}
                                presetKeys={presetEntries}
                                selectedPreset={selectedPreset}
                                isUserPreset={isUserPresetKey(selectedPreset)}
                                restPayload={restPayload}
                                validationErrors={validationErrors}
                                baseStates={baseStates}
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
                        </div>
                    )}

                    {collapsedPane === null && (
                        <div
                            className={styles.splitter}
                            title="Потяните для изменения ширины панелей"
                            onPointerDown={handleSplitterPointerDown}
                        >
                            <button
                                type="button"
                                className={styles.collapseBtn}
                                title="Свернуть конфигуратор"
                                onClick={() => setCollapsedPane('left')}
                            >
                                ◀
                            </button>
                            <button
                                type="button"
                                className={styles.collapseBtn}
                                title="Свернуть результаты"
                                onClick={() => setCollapsedPane('right')}
                            >
                                ▶
                            </button>
                            <div className={styles.splitterLine} />
                        </div>
                    )}

                    {collapsedPane === 'right' ? (
                        <aside className={styles.collapsedPane}>
                            <button
                                type="button"
                                className={styles.collapseBtn}
                                title="Развернуть результаты"
                                onClick={() => setCollapsedPane(null)}
                            >
                                ◀
                            </button>
                            <span className={styles.collapsedLabel}>Результаты</span>
                        </aside>
                    ) : (
                        <aside
                            className={collapsedPane === 'left' ? styles.paneFull : styles.pane}
                            style={collapsedPane === null ? { width: `calc(${100 - splitPct}% - 17px)` } : undefined}
                        >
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
                        </aside>
                    )}
                </main>
            )}
        </div>
    );
}
