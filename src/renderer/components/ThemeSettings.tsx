import { useEffect, useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Dropdown } from './Dropdown';
import type { Dict, Locale } from '../i18n';
import {
  PRESETS, contrastRatio, isHex, themeColors, validColors,
  type Appearance, type ColorKey, type PresetId,
} from '../palette';
import { resolveTheme, type ThemeMode } from '../theme';

interface Props {
  locale: Locale;
  dict: Dict;
  themeMode: ThemeMode;
  appearance: Appearance;
  onThemeChange(mode: ThemeMode): void;
  onAppearanceChange(next: Appearance): void;
}

const presets = Object.keys(PRESETS) as PresetId[];

function Preview({ mode, appearance }: { mode: ThemeMode; appearance: Appearance }) {
  return (
    <span className="st-preview" aria-hidden="true">
      {(['light', 'dark'] as const).map((variant) => {
        if (mode !== variant && mode !== 'system') return null;
        const { background, foreground, accent } = themeColors(variant, appearance);
        return (
          <span key={variant} className={`st-preview-${variant}`} style={{ background, color: foreground }}>
            <i /><i /><i style={{ background: accent }} /><i /><i /><i style={{ background: accent }} />
          </span>
        );
      })}
    </span>
  );
}

function ColorField({ label, value, onChange, locale }: {
  label: string;
  value: string;
  onChange(color: string): boolean;
  locale: Locale;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<'format' | 'contrast'>();
  const errorId = useId();
  useEffect(() => { setError(undefined); setDraft(null); }, [value]);
  const apply = (color: string) => {
    const hex = color.trim().toLowerCase().replace(/^#?/, '#');
    const problem = !isHex(hex) ? 'format' : !onChange(hex) ? 'contrast' : undefined;
    setDraft(problem ? color : null);
    setError(problem);
  };
  return (
    <div className="st-color-field">
      <div className="st-hex">
        <input type="color" aria-label={label} value={value} onChange={(event) => apply(event.target.value)} />
        <input
          className="mono" type="text" aria-label={`${label} HEX`} value={draft ?? value.toUpperCase()}
          spellCheck={false} maxLength={7} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
          onChange={(event) => { setDraft(event.target.value); setError(undefined); }}
          onFocus={(event) => event.target.select()}
          onBlur={() => { if (draft !== null) apply(draft); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              apply(event.currentTarget.value);
              event.currentTarget.select();
            }
            if (event.key === 'Escape' && (draft !== null || error)) {
              event.preventDefault();
              setDraft(null);
              setError(undefined);
            }
          }}
        />
      </div>
      {error && (
        <span className="st-color-error" id={errorId} role="alert">
          {error === 'format'
            ? (locale === 'zh' ? '请输入六位 HEX 色值' : 'Enter a six-digit hex value')
            : (locale === 'zh' ? '请检查明暗模式与文字对比度' : 'Check mode and text contrast')}
        </span>
      )}
    </div>
  );
}

export default function ThemeSettings(props: Props) {
  const { locale, dict, themeMode, appearance, onThemeChange, onAppearanceChange } = props;
  const zh = locale === 'zh';
  const mode = resolveTheme(themeMode);
  const colors = themeColors(mode, appearance);
  const [undo, setUndo] = useState<Appearance>();
  const replace = (next: Appearance) => {
    setUndo(appearance.light || appearance.dark ? appearance : undefined);
    onAppearanceChange(next);
  };
  const reset = zh ? '恢复当前模式的主题配色' : 'Reset colors for this mode';
  const update = (key: ColorKey, value: string) => {
    if (!validColors(mode, { ...colors, [key]: value })) return false;
    const overrides = { ...appearance[mode], [key]: value };
    if (value === PRESETS[appearance.preset][mode][key]) delete overrides[key];
    setUndo(undefined);
    onAppearanceChange({ ...appearance, [mode]: Object.keys(overrides).length ? overrides : undefined });
    return true;
  };

  return (
    <>
      <div className="st-group-title">{zh ? '视觉风格' : 'Visual style'}</div>
      <div className="st-card st-style-card">
        <div className="st-row" data-setting="mode">
          <div className="st-row-text">
            <div className="st-row-title">{zh ? '颜色模式' : 'Color mode'}</div>
          </div>
          <div className="st-theme-grid">
            {([
              ['system', dict.themeSystem], ['light', dict.themeLight], ['dark', dict.themeDark],
            ] as const).map(([id, label]) => (
              <button
                key={id} type="button" aria-pressed={themeMode === id}
                className={`st-choice-card${themeMode === id ? ' active' : ''}`}
                onClick={() => onThemeChange(id)}
              >
                <Preview mode={id} appearance={appearance} />
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="st-row" data-setting="preset">
          <div className="st-row-text">
            <div className="st-row-title">{zh ? '主题' : 'Theme'}</div>
            {(appearance.dark || appearance.light) && <div className="st-row-desc">
              {zh ? '切换主题将重置自定义颜色' : 'Changing themes resets custom colors'}
            </div>}
          </div>
          <div className="st-row-acts">
            {undo && <button className="st-discard" name="undoColors" type="button" onClick={() => {
              onAppearanceChange({ ...undo, font: appearance.font });
              setUndo(undefined);
            }}>{zh ? '撤销' : 'Undo'}</button>}
            <button
              type="button" className="icon-btn" title={reset} aria-label={reset} disabled={!appearance[mode]}
              onClick={() => replace({ ...appearance, [mode]: undefined })}
            >
              <RotateCcw size={15} />
            </button>
            <Dropdown
              className="st-select st-preset-trigger" label={zh ? '主题' : 'Theme'} name="preset"
              value={appearance.preset} align="right" minWidth={210}
              icon={<span className="st-sample" aria-hidden="true">Aa</span>}
              options={presets.map(id => {
                const { background, accent } = PRESETS[id][mode];
                return {
                  value: id, label: PRESETS[id][locale],
                  icon: <span className="st-sample" aria-hidden="true" style={{ background, color: accent }}>Aa</span>,
                };
              })}
              onChange={preset => replace({ preset, font: appearance.font })}
            />
          </div>
        </div>
        {([
          ['accent', zh ? '强调色' : 'Accent'],
          ['background', zh ? '背景' : 'Background'],
          ['foreground', zh ? '前景' : 'Foreground'],
        ] as const).map(([key, label]) => (
          <div key={key} className="st-row" data-setting={key}>
            <div className="st-row-text">
              <div className="st-row-title">{label}
                {key === 'foreground' && <span className="st-ratio num" title={zh ? '文字与背景对比度' : 'Text contrast'}>
                  {contrastRatio(colors.background, colors.foreground).toFixed(1)}∶1
                </span>}
              </div>
            </div>
            <div className="st-color-controls">
              {key === 'accent' && (
                <div className="st-swatches">
                  {presets.map((id) => {
                    const value = PRESETS[id][mode].accent;
                    return (
                      <button
                        key={id} type="button" style={{ background: value }}
                        aria-label={`${label} · ${PRESETS[id][locale]}`} title={PRESETS[id][locale]}
                        aria-pressed={value === colors.accent} onClick={() => update('accent', value)}
                      />
                    );
                  })}
                </div>
              )}
              <ColorField
                key={`${mode}-${appearance.preset}`} label={label} value={colors[key]}
                locale={locale} onChange={(color) => update(key, color)}
              />
            </div>
          </div>
        ))}
        <div className="st-row" data-setting="font">
          <div className="st-row-text">
            <div className="st-row-title">{zh ? '界面字体' : 'Interface font'}</div>
          </div>
          <Dropdown
            className="st-select" name="font" label={zh ? '界面字体' : 'Interface font'} align="right"
            value={appearance.font} onChange={font => onAppearanceChange({ ...appearance, font })}
            options={[
              { value: 'inter', label: 'Inter' },
              { value: 'system', label: zh ? '系统' : 'System' },
              { value: 'serif', label: zh ? '衬线' : 'Serif' },
            ]}
          />
        </div>
      </div>
    </>
  );
}
