import { useFormContext } from 'react-hook-form';
import type { FaultAction, TestScenarioInput } from '@shared/scenario.schema.ts';
import { formatDynamicValue, parseDynamicValue } from '../../utils/jsonValue.ts';
import { Button } from '../ui/Button.tsx';
import { Input } from '../ui/Input.tsx';
import { JsonViewer } from '../ui/JsonViewer.tsx';
import { Select, type SelectOption } from '../ui/Select.tsx';
import styles from './FormLayout.module.css';

const MODE_OPTIONS: SelectOption[] = [
    { value: 'atStart', label: 'Со старта теста' },
    { value: 'runtime', label: 'В рантайме (по триггеру)' },
];

const TRIGGER_OPTIONS: SelectOption[] = [
    { value: 'afterMs', label: 'По таймеру (afterMs)' },
    { value: 'onChannelSet', label: 'По команде на канал (onChannelSet)' },
];

const ACTION_OPTIONS: SelectOption[] = [
    { value: 'injectChannel', label: 'Запись в канал (injectChannel)' },
    { value: 'patchStates', label: 'Патч StatesController (patchStates)' },
    { value: 'patchEmulator', label: 'Сбой/таймаут эмулятора (patchEmulator)' },
];

type EmulatorPatch = Extract<FaultAction, { type: 'patchEmulator' }>['patch'];

interface EmulatorFlagDef {
    key: keyof EmulatorPatch;
    label: string;
    sections?: Array<'SPIRAL' | 'POST'>;
}

const EMULATOR_FLAGS: EmulatorFlagDef[] = [
    { key: 'silentAck', label: 'silentAck (нет ответа матрицы)', sections: ['SPIRAL'] },
    { key: 'suppressLevelSensor', label: 'suppressLevelSensor (лифт без импульсов)', sections: ['SPIRAL'] },
    { key: 'suppressTamperPulse', label: 'suppressTamperPulse (заклинивание спирали)', sections: ['SPIRAL'] },
    { key: 'suppressBoxOpen', label: 'suppressBoxOpen (люк не открыт)', sections: ['SPIRAL'] },
    { key: 'liftNoPower', label: 'liftNoPower (нет питания лифта)', sections: ['SPIRAL'] },
    { key: 'liftShortOnStart', label: 'liftShortOnStart (КЗ лифта при старте)', sections: ['SPIRAL'] },
    { key: 'spiralNoPower', label: 'spiralNoPower (нет питания актуаторов)' },
    { key: 'spiralShortOnStep1', label: 'spiralShortOnStep1 (КЗ актуатора на Step 2)' },
    { key: 'keyLeakOnGnd', label: 'keyLeakOnGnd (пробой ключа GND на Step 1)' },
    { key: 'keyStuckOnOff', label: 'keyStuckOnOff (залипание ключа при выключении Step 3/4)' },
    { key: 'autoUnlockDoor', label: 'autoUnlockDoor (авто-отпирание дверцы постамата)', sections: ['POST'] },
];

function parseIndexList(raw: string): number[] {
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0);
}

interface FaultRuleCardProps {
    idx: number;
    fieldId: string;
    rule: NonNullable<TestScenarioInput['faults']>[number] | undefined;
    sectionType?: string;
    channelOptions: SelectOption[];
    defaultTriggerChannel: string;
    defaultActionChannel: string;
    onRemove: () => void;
}

export function FaultRuleCard({
    idx,
    fieldId,
    rule,
    sectionType,
    channelOptions,
    defaultTriggerChannel,
    defaultActionChannel,
    onRemove,
}: FaultRuleCardProps) {
    const { register, setValue } = useFormContext<TestScenarioInput>();

    const mode = rule?.mode ?? 'runtime';
    const whenType = rule?.when?.type ?? 'afterMs';
    const actionType = rule?.action?.type ?? 'injectChannel';
    const emuPatch = rule?.action?.type === 'patchEmulator' ? rule.action.patch : {};

    const visibleFlags = EMULATOR_FLAGS.filter(
        (flag) => !flag.sections || !sectionType || flag.sections.includes(sectionType as 'SPIRAL' | 'POST')
    );

    const updateTargetIndexes = (patchKey: 'spiralNoPowerTargets' | 'spiralShortTargets', raw: string) => {
        const nums = parseIndexList(raw);
        const nextPatch = { ...emuPatch };
        if (nums.length > 0) nextPatch[patchKey] = nums;
        else delete nextPatch[patchKey];
        setValue(`faults.${idx}.action.patch`, nextPatch, { shouldDirty: true });
    };

    const matchStr = formatDynamicValue(rule?.when?.type === 'onChannelSet' ? rule.when.match : '');
    const actionValStr = formatDynamicValue(rule?.action?.type === 'injectChannel' ? rule.action.value : 0);
    const noPowerStr = Array.isArray(emuPatch.spiralNoPowerTargets) ? emuPatch.spiralNoPowerTargets.join(', ') : '';
    const shortStr = Array.isArray(emuPatch.spiralShortTargets) ? emuPatch.spiralShortTargets.join(', ') : '';

    return (
        <div className={styles.itemCard}>
            <div className={styles.itemHeader}>
                <label className={styles.checkLabel}>
                    <input type="checkbox" {...register(`faults.${idx}.enabled`)} />
                    Включено
                </label>
                <div className={styles.grow}>
                    <Input placeholder="ID правила" {...register(`faults.${idx}.id`)} />
                </div>
                <Button variant="danger" size="sm" onClick={onRemove}>
                    Удалить
                </Button>
            </div>

            <Select
                label="Режим срабатывания"
                options={MODE_OPTIONS}
                value={mode}
                onChange={(e) => {
                    const nextMode = e.target.value as 'atStart' | 'runtime';
                    setValue(`faults.${idx}.mode`, nextMode, { shouldDirty: true });
                    if (nextMode === 'runtime' && !rule?.when) {
                        setValue(`faults.${idx}.when`, { type: 'afterMs', ms: 100 });
                    }
                }}
            />

            {mode === 'runtime' && (
                <>
                    <div className={styles.grid2}>
                        <Select
                            label="Триггер (when)"
                            options={TRIGGER_OPTIONS}
                            value={whenType}
                            onChange={(e) => {
                                if (e.target.value === 'afterMs') {
                                    setValue(`faults.${idx}.when`, { type: 'afterMs', ms: 100 });
                                } else {
                                    setValue(`faults.${idx}.when`, {
                                        type: 'onChannelSet',
                                        channel: defaultTriggerChannel,
                                        match: 'UP',
                                        occurrence: 1,
                                    });
                                }
                            }}
                        />
                        <Input
                            label="Задержка (delayMs)"
                            type="number"
                            {...register(`faults.${idx}.delayMs`, { valueAsNumber: true })}
                        />
                    </div>

                    {whenType === 'afterMs' ? (
                        <Input
                            label="Через сколько мс (when.ms)"
                            type="number"
                            {...register(`faults.${idx}.when.ms`, { valueAsNumber: true })}
                        />
                    ) : (
                        <div className={styles.grid3}>
                            <Select
                                label="Канал (when.channel)"
                                options={channelOptions}
                                {...register(`faults.${idx}.when.channel`)}
                            />
                            <Input
                                key={`${fieldId}-match-${matchStr}`}
                                label="Совпадение (match)"
                                defaultValue={matchStr}
                                onBlur={(e) =>
                                    setValue(
                                        `faults.${idx}.when.match`,
                                        e.target.value ? parseDynamicValue(e.target.value) : undefined
                                    )
                                }
                            />
                            <Input
                                label="Срабатывание №"
                                type="number"
                                {...register(`faults.${idx}.when.occurrence`, { valueAsNumber: true })}
                            />
                        </div>
                    )}
                </>
            )}

            <Select
                label="Действие (action)"
                options={ACTION_OPTIONS}
                value={actionType}
                onChange={(e) => {
                    const next = e.target.value;
                    if (next === 'injectChannel') {
                        setValue(`faults.${idx}.action`, {
                            type: 'injectChannel',
                            channel: defaultActionChannel,
                            value: 0,
                            samples: 1,
                        });
                    } else if (next === 'patchStates') {
                        setValue(`faults.${idx}.action`, {
                            type: 'patchStates',
                            patch: { Bus: { 0: { Voltage: 'ERR_LOW' } } },
                        });
                    } else {
                        setValue(`faults.${idx}.action`, {
                            type: 'patchEmulator',
                            patch: { silentAck: true },
                        });
                    }
                }}
            />

            {actionType === 'injectChannel' && (
                <div className={styles.grid3}>
                    <Select
                        label="Канал"
                        options={channelOptions}
                        {...register(`faults.${idx}.action.channel`)}
                    />
                    <Input
                        key={`${fieldId}-val-${actionValStr}`}
                        label="Значение (value)"
                        defaultValue={actionValStr}
                        onBlur={(e) =>
                            setValue(`faults.${idx}.action.value`, parseDynamicValue(e.target.value))
                        }
                    />
                    <Input
                        label="Сэмплов (samples)"
                        type="number"
                        {...register(`faults.${idx}.action.samples`, { valueAsNumber: true })}
                    />
                </div>
            )}

            {actionType === 'patchStates' && (
                <JsonViewer
                    value={rule?.action?.type === 'patchStates' ? rule.action.patch : {}}
                    collapsed={1}
                    onChange={(next) =>
                        setValue(`faults.${idx}.action.patch`, next, { shouldDirty: true })
                    }
                />
            )}

            {actionType === 'patchEmulator' && (
                <>
                    <div className={styles.checkGrid}>
                        {visibleFlags.map((flag) => (
                            <label key={flag.key} className={styles.checkLabel}>
                                <input
                                    type="checkbox"
                                    checked={Boolean(emuPatch[flag.key])}
                                    onChange={(e) =>
                                        setValue(
                                            `faults.${idx}.action.patch`,
                                            { ...emuPatch, [flag.key]: e.target.checked },
                                            { shouldDirty: true }
                                        )
                                    }
                                />
                                {flag.label}
                            </label>
                        ))}
                    </div>
                    <div className={styles.grid2}>
                        <Input
                            key={`${fieldId}-nopower-${noPowerStr}`}
                            label="Индексы ячеек без питания (spiralNoPowerTargets)"
                            placeholder="например: 6, 11"
                            defaultValue={noPowerStr}
                            onBlur={(e) => updateTargetIndexes('spiralNoPowerTargets', e.target.value)}
                        />
                        <Input
                            key={`${fieldId}-short-${shortStr}`}
                            label="Индексы ячеек с КЗ (spiralShortTargets)"
                            placeholder="например: 4"
                            defaultValue={shortStr}
                            onBlur={(e) => updateTargetIndexes('spiralShortTargets', e.target.value)}
                        />
                    </div>
                </>
            )}
        </div>
    );
}
