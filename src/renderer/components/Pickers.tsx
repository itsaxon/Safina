import { Brain } from 'lucide-react';
import { thinkingDescription, thinkingLabel, type Dict } from '../i18n';
import { findModel } from '../model-catalog';
import type { ModelMenuState } from '../ui-types';
import { Dropdown } from './Dropdown';
import { ModelSelect } from './ModelSelect';

type ModelThinkingPickerProps = {
  modelValue?: string;
  modelState?: ModelMenuState;
  thinkingValue?: string;
  thinkingLevels: string[];
  disabled?: boolean;
  hideIcon?: boolean;
  dict: Dict;
  onOpenModels(): void;
  onSelectModel(value: string): void;
  onSelectThinking(level: string): void;
};

export function ModelThinkingPicker({
  modelValue,
  modelState,
  thinkingValue,
  thinkingLevels,
  disabled,
  hideIcon,
  dict,
  onOpenModels,
  onSelectModel,
  onSelectThinking,
}: ModelThinkingPickerProps) {
  const models = modelState?.items ?? [];
  const model = findModel(models, modelValue);
  const levels = model?.thinkingLevels?.length ? model.thinkingLevels : thinkingLevels;
  const effort = levels.find((level) => level === thinkingValue);

  return (
    <div className="mp-picker">
      <ModelSelect
        compact
        hideIcon={hideIcon}
        value={modelValue ?? ''}
        models={models}
        disabled={disabled}
        loading={modelState?.status === 'loading'}
        error={modelState?.message}
        dict={dict}
        onOpen={onOpenModels}
        onChange={onSelectModel}
      />
      {modelValue && levels.length > 1 && (
        <Dropdown
          className="mp-effort"
          label={dict.thinkingSliderTitle}
          placeholder={dict.defaultLabel}
          align="right"
          icon={<Brain size={14} />}
          value={effort ?? ''}
          disabled={disabled}
          options={levels.map((level) => ({
            value: level,
            label: thinkingLabel(level, dict),
            title: thinkingDescription(level, dict),
          }))}
          onChange={onSelectThinking}
        />
      )}
    </div>
  );
}
