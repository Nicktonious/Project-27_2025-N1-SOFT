import type { TestScenarioInput } from '@shared/scenario.schema.ts';

const USER_PRESETS_STORAGE_KEY = 'vmtestrunner:userPresets';
export const USER_PRESET_PREFIX = 'user:';

export function isUserPresetKey(key: string): boolean {
    return key.startsWith(USER_PRESET_PREFIX);
}

export function readUserPresets(): Record<string, TestScenarioInput> {
    try {
        const raw = localStorage.getItem(USER_PRESETS_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, TestScenarioInput>)
            : {};
    } catch {
        return {};
    }
}

function stripMachineConfig(scenario: TestScenarioInput): TestScenarioInput {
    const copy = { ...scenario };
    delete copy.machineConfig;
    return copy;
}

export function saveUserPreset(
    name: string,
    scenario: TestScenarioInput
): { key: string; presets: Record<string, TestScenarioInput> } {
    const trimmed = name.trim();
    if (!trimmed) {
        throw new Error('Укажите имя пресета');
    }
    const key = `${USER_PRESET_PREFIX}${trimmed}`;
    const nextPresets: Record<string, TestScenarioInput> = {
        ...readUserPresets(),
        [key]: { ...stripMachineConfig(scenario), name: trimmed },
    };
    localStorage.setItem(USER_PRESETS_STORAGE_KEY, JSON.stringify(nextPresets));
    return { key, presets: nextPresets };
}

export function deleteUserPreset(key: string): Record<string, TestScenarioInput> {
    const nextPresets = { ...readUserPresets() };
    delete nextPresets[key];
    localStorage.setItem(USER_PRESETS_STORAGE_KEY, JSON.stringify(nextPresets));
    return nextPresets;
}

export function downloadScenarioAsJson(scenario: TestScenarioInput, name?: string): void {
    const cleanScenario = stripMachineConfig(scenario);
    const baseName = (name?.trim() || scenario.name?.trim() || 'scenario').replace(/[\\/:*?"<>|]/g, '_');
    const blob = new Blob([JSON.stringify(cleanScenario, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}
