import type { Dict } from '../i18n';
import type { ModelMenuState } from '../ui-types';
import { ModelSelect } from './ModelSelect';

type ModelThinkingPickerProps = {
  modelValue?: string;
  modelState?: ModelMenuState;
  thinkingValue?: string;
  thinkingLevels: string[];
  disabled?: boolean;
  switching?: boolean;
  dict: Dict;
  onOpenModels(): void;
  onSelectModel(value: string, effort?: string): void;
  onSelectThinking(level: string): void;
};

export function ModelThinkingPicker({
  modelValue, modelState, thinkingValue, thinkingLevels, disabled, switching, dict,
  onOpenModels, onSelectModel, onSelectThinking,
}: ModelThinkingPickerProps) {
  return (
    <div className="mp-picker">
      <ModelSelect
        value={modelValue ?? ''}
        models={modelState?.items ?? []}
        thinking={{ value: thinkingValue, levels: thinkingLevels, onSelect: onSelectThinking }}
        disabled={disabled || switching}
        switching={switching}
        loading={modelState?.status === 'loading'}
        error={modelState?.message}
        dict={dict}
        onOpen={onOpenModels}
        onChange={onSelectModel}
      />
    </div>
  );
}
