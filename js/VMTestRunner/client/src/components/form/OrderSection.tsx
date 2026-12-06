import { useFieldArray, useFormContext, useWatch, type FieldErrors } from 'react-hook-form';
import { isSupportedSectionType, SECTION_COMMANDS } from '@shared/api.contract.ts';
import { findTargetSection } from '@shared/channels.ts';
import type { TestScenarioInput } from '@shared/scenario.schema.ts';
import { Accordion } from '../ui/Accordion.tsx';
import { Button } from '../ui/Button.tsx';
import { Input } from '../ui/Input.tsx';
import { Select } from '../ui/Select.tsx';
import styles from './FormLayout.module.css';

export function OrderSection() {
    const {
        register,
        control,
        setValue,
        formState: { errors },
    } = useFormContext<TestScenarioInput>();

    const { fields, append, remove } = useFieldArray({
        control,
        name: 'order.cells',
    });

    const command = useWatch({ control, name: 'order.command' });
    const sectionId = useWatch({ control, name: 'sectionId' });
    const machineConfig = useWatch({ control, name: 'machineConfig' });

    const configSections = Array.isArray(machineConfig?.Sections) ? machineConfig.Sections : [];
    const activeSection = findTargetSection(machineConfig, sectionId);
    const availableCommands =
        activeSection && isSupportedSectionType(activeSection.Type)
            ? SECTION_COMMANDS[activeSection.Type]
            : SECTION_COMMANDS.SPIRAL;

    const handleCommandChange = (nextCmd: string) => {
        if (nextCmd === 'GetItem' || nextCmd === 'RotateSpiral') {
            setValue(
                'order',
                { command: nextCmd, cells: [{ row: 0, column: 0, quantity: 1, expectedResult: 'OK' }] },
                { shouldDirty: true, shouldValidate: true }
            );
        } else if (nextCmd === 'SetLiftLevel') {
            setValue('order', { command: 'SetLiftLevel', level: 0 }, { shouldDirty: true, shouldValidate: true });
        } else if (nextCmd === 'OpenDeliveryBox') {
            setValue('order', { command: 'OpenDeliveryBox' }, { shouldDirty: true, shouldValidate: true });
        }
    };

    const handleSelectConfigSection = (id: string) => {
        const found = configSections.find((s) => String(s.ID) === id);
        if (!found) return;
        setValue('sectionId', String(found.ID), { shouldDirty: true, shouldValidate: true });
        if (isSupportedSectionType(found.Type)) {
            const cmds = SECTION_COMMANDS[found.Type];
            if (!cmds.includes(command)) {
                handleCommandChange(cmds[0] ?? 'GetItem');
            }
        }
    };

    const showCells = command === 'GetItem' || command === 'RotateSpiral';
    const cellsOrderErrors = errors.order as
        | FieldErrors<Extract<TestScenarioInput['order'], { command: 'GetItem' }>>
        | undefined;
    const liftOrderErrors = errors.order as
        | FieldErrors<Extract<TestScenarioInput['order'], { command: 'SetLiftLevel' }>>
        | undefined;

    return (
        <Accordion title="2. Секция и заказ" defaultOpen>
            {configSections.length > 0 && (
                <Select
                    label="Целевая секция (из MachineConfig)"
                    value={activeSection ? String(activeSection.ID) : ''}
                    onChange={(e) => handleSelectConfigSection(e.target.value)}
                    options={configSections.map((s) => ({
                        value: String(s.ID),
                        label: `#${s.ID} — ${s.Name || s.Type} (${s.Type}, ${s.Rows}x${s.Cols})`,
                        disabled: !isSupportedSectionType(s.Type),
                    }))}
                />
            )}

            <div className={styles.grid2}>
                <Select
                    label="Команда (Command)"
                    value={command}
                    onChange={(e) => handleCommandChange(e.target.value)}
                    options={availableCommands.map((cmd) => ({
                        value: cmd,
                        label: cmd,
                    }))}
                />
                {command === 'SetLiftLevel' && (
                    <Input
                        label="Целевой уровень (Level)"
                        type="number"
                        error={liftOrderErrors?.level?.message}
                        {...register('order.level', { valueAsNumber: true })}
                    />
                )}
            </div>

            {showCells && (
                <>
                    <div className={styles.itemHeader}>
                        <span className={styles.subTitle}>Ячейки заказа (order.cells)</span>
                        <Button
                            size="sm"
                            onClick={() => append({ row: 0, column: 0, quantity: 1, expectedResult: 'OK' })}
                        >
                            + Добавить ячейку
                        </Button>
                    </div>

                    {cellsOrderErrors?.cells?.message && (
                        <div className={styles.errorBox}>{cellsOrderErrors.cells.message}</div>
                    )}

                    {fields.map((field, idx) => (
                        <div key={field.id} className={styles.row}>
                            <div className={styles.grow}>
                                <Input
                                    label="Row"
                                    type="number"
                                    error={cellsOrderErrors?.cells?.[idx]?.row?.message}
                                    {...register(`order.cells.${idx}.row`, { valueAsNumber: true })}
                                />
                            </div>
                            <div className={styles.grow}>
                                <Input
                                    label="Column"
                                    type="number"
                                    error={cellsOrderErrors?.cells?.[idx]?.column?.message}
                                    {...register(`order.cells.${idx}.column`, { valueAsNumber: true })}
                                />
                            </div>
                            <div className={styles.grow}>
                                <Input
                                    label="Quantity"
                                    type="number"
                                    error={cellsOrderErrors?.cells?.[idx]?.quantity?.message}
                                    {...register(`order.cells.${idx}.quantity`, { valueAsNumber: true })}
                                />
                            </div>
                            <div className={styles.radioGroup}>
                                <span className={styles.subTitle}>Ожидаемый</span>
                                <div className={styles.radioRow}>
                                    <label className={styles.checkLabel}>
                                        <input
                                            type="radio"
                                            value="OK"
                                            {...register(`order.cells.${idx}.expectedResult`)}
                                        />
                                        OK
                                    </label>
                                    <label className={styles.checkLabel}>
                                        <input
                                            type="radio"
                                            value="FAIL"
                                            {...register(`order.cells.${idx}.expectedResult`)}
                                        />
                                        FAIL
                                    </label>
                                </div>
                            </div>
                            <Button variant="danger" size="sm" onClick={() => remove(idx)}>
                                Удалить
                            </Button>
                        </div>
                    ))}
                </>
            )}
        </Accordion>
    );
}
