import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { findTargetSection } from '@shared/channels.ts';
import type { TestScenarioInput } from '@shared/scenario.schema.ts';
import { extractSectionChannelEntries } from '../../utils/channels.ts';
import { Accordion } from '../ui/Accordion.tsx';
import { Button } from '../ui/Button.tsx';
import { FaultRuleCard } from './FaultRuleCard.tsx';
import styles from './FormLayout.module.css';

export function FaultsBuilder() {
    const { control } = useFormContext<TestScenarioInput>();
    const { fields, append, remove } = useFieldArray({ control, name: 'faults' });

    const faults = useWatch({ control, name: 'faults' }) ?? [];
    const machineConfig = useWatch({ control, name: 'machineConfig' }) as Record<string, unknown> | undefined;
    const sectionId = useWatch({ control, name: 'section.id' });

    const targetSection = findTargetSection(machineConfig, sectionId);
    const channelEntries = extractSectionChannelEntries(machineConfig, sectionId);
    const channelOptions = channelEntries.map((e) => ({
        value: e.channel,
        label: `${e.path} (${e.channel})`,
    }));

    const defaultTriggerChannel = channelEntries[0]?.channel ?? '';
    const defaultActionChannel = channelEntries[1]?.channel ?? defaultTriggerChannel;

    const handleAddFault = () => {
        append({
            id: `fault-${fields.length + 1}`,
            enabled: true,
            mode: 'runtime',
            when: { type: 'onChannelSet', channel: defaultTriggerChannel, match: 'UP', occurrence: 1 },
            delayMs: 50,
            action: { type: 'injectChannel', channel: defaultActionChannel, value: 0, samples: 1 },
        });
    };

    return (
        <Accordion title={`3. Аварии и сбои (${fields.length})`} defaultOpen>
            <div className={styles.itemHeader}>
                <span className={styles.hint}>Аварии можно активировать сразу со старта или по триггеру в рантайме.</span>
                <Button size="sm" onClick={handleAddFault}>
                    + Добавить аварию
                </Button>
            </div>

            {fields.map((field, idx) => (
                <FaultRuleCard
                    key={field.id}
                    idx={idx}
                    fieldId={field.id}
                    rule={faults[idx]}
                    sectionType={targetSection?.Type}
                    channelOptions={channelOptions}
                    defaultTriggerChannel={defaultTriggerChannel}
                    defaultActionChannel={defaultActionChannel}
                    onRemove={() => remove(idx)}
                />
            ))}
        </Accordion>
    );
}
