import type { UseFormSetValue } from 'react-hook-form';
import type { TestScenarioInput } from '@shared/scenario.schema.ts';
import type { SectionConfig } from '../../../../srvStatesController/ts/IMachineConfig.ts';

/**
 * Применяет параметры выбранной секции из MachineConfig к полям формы `section.*`.
 */
export function applyConfigSectionToForm(
    setValue: UseFormSetValue<TestScenarioInput>,
    section: Partial<SectionConfig>,
    options: { shouldDirty?: boolean; shouldValidate?: boolean } = { shouldValidate: true }
): void {
    if (section.ID !== undefined) {
        setValue('section.id', String(section.ID), options);
    }
    if (typeof section.Rows === 'number') {
        setValue('section.rows', section.Rows, options);
    }
    if (typeof section.Cols === 'number') {
        setValue('section.cols', section.Cols, options);
    }
    if (typeof section.PowerBus === 'string' || typeof section.PowerBus === 'number') {
        setValue('section.powerBus', String(section.PowerBus), options);
    }
}

/**
 * Опция register для необязательных числовых полей формы.
 */
export const optionalNumberField = {
    setValueAs: (v: unknown) => (v === '' || v === undefined ? undefined : Number(v)),
};
