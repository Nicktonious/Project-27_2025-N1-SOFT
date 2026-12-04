import { useFormContext } from 'react-hook-form';
import type { TestScenarioInput } from '@shared/scenario.schema.ts';
import { optionalNumberField } from '../../utils/sectionForm.ts';
import { Accordion } from '../ui/Accordion.tsx';
import { Input } from '../ui/Input.tsx';
import styles from './FormLayout.module.css';

export function InitialStateSection() {
    const { register } = useFormContext<TestScenarioInput>();

    return (
        <Accordion title="4. Дополнительные тайминги эмулятора (опционально)" defaultOpen={false}>
            <span className={styles.hint}>
                Если поля не заполнены, используются стандартные значения из схемы.
            </span>

            <div className={styles.grid3}>
                <Input
                    label="boxUnlockTimeoutSec"
                    type="number"
                    step="0.1"
                    placeholder="2"
                    {...register('emulator.boxUnlockTimeoutSec', optionalNumberField)}
                />
                <Input
                    label="initialLiftLevel"
                    type="number"
                    placeholder="0"
                    {...register('emulator.initialLiftLevel', optionalNumberField)}
                />
                <Input
                    label="driverError"
                    placeholder="null"
                    {...register('emulator.driverError', {
                        setValueAs: (v) => (v === '' ? null : v),
                    })}
                />
            </div>

            <div className={styles.grid3}>
                <Input
                    label="liftStepIntervalMs"
                    type="number"
                    placeholder="авто"
                    {...register('emulator.liftStepIntervalMs', optionalNumberField)}
                />
                <Input
                    label="spiralFirstPulseDelayMs"
                    type="number"
                    placeholder="880"
                    {...register('emulator.spiralFirstPulseDelayMs', optionalNumberField)}
                />
                <Input
                    label="boxOpenDelayMs"
                    type="number"
                    placeholder="60"
                    {...register('emulator.boxOpenDelayMs', optionalNumberField)}
                />
            </div>
        </Accordion>
    );
}
