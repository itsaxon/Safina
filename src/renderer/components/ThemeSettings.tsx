import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, RotateCcw } from 'lucide-react';
import type { Dict, Locale } from '../i18n';
import {
  PRESETS, isHex, themeColors, validColors,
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

function PresetMenu({ locale, themeMode, appearance, onAppearanceChange }: Props) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const mode = resolveTheme(themeMode);
  const label = locale === 'zh' ? '主题' : 'Theme';

  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div
      className="st-preset"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          close();
        }
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        if (!open) return setOpen(true);
        const buttons = Array.from(menu.current?.querySelectorAll('button') ?? []);
        const index = buttons.findIndex((button) => button === document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}
    >
      <button
        type="button" className="st-preset-trigger" ref={trigger}
        aria-label={`${label} · ${PRESETS[appearance.preset][locale]}`}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
      >
        <span className="st-sample">Aa</span>
        {PRESETS[appearance.preset][locale]}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="st-preset-menu" role="menu" aria-label={label} ref={menu}>
          {presets.map((id) => {
            const preset = PRESETS[id];
            const active = appearance.preset === id;
            return (
              <button
                key={id} type="button" role="menuitemradio" data-preset={id}
                aria-checked={active} tabIndex={-1}
                onClick={() => {
                  if (!active) onAppearanceChange({ preset: id, font: appearance.font });
                  close();
                }}
              >
                <span className="st-sample" style={{ background: preset[mode].background, color: preset[mode].accent }}>Aa</span>
                {preset[locale]}
                {active && <Check size={15} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ColorField({ label, value, onChange, locale }: {
  label: string;
  value: string;
  onChange(color: string): boolean;
  locale: Locale;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { setError(false); }, [value]);
  const apply = (color: string) => {
    const hex = color.trim().toLowerCase().replace(/^#?/, '#');
    const valid = isHex(hex) && onChange(hex);
    setDraft(null);
    setError(!valid);
  };
  return (
    <div className="st-color-field">
      <div className="st-hex">
        <input type="color" aria-label={label} value={value} onChange={(event) => apply(event.target.value)} />
        <input
          className="mono" type="text" aria-label={`${label} HEX`} value={draft ?? value.toUpperCase()}
          spellCheck={false} maxLength={7} onChange={(event) => setDraft(event.target.value)}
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
              setError(false);
            }
          }}
        />
      </div>
      {error && (
        <span className="st-color-error" role="alert">
          {locale === 'zh' ? '请使用与当前模式匹配、对比度足够的六位色值。' : 'Use a six-digit hex color with enough contrast for this mode.'}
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
  const reset = zh ? '恢复当前模式的主题配色' : 'Reset colors for this mode';
  const update = (key: ColorKey, value: string) => {
    if (!validColors(mode, { ...colors, [key]: value })) return false;
    const overrides = { ...appearance[mode], [key]: value };
    if (value === PRESETS[appearance.preset][mode][key]) delete overrides[key];
    onAppearanceChange({ ...appearance, [mode]: Object.keys(overrides).length ? overrides : undefined });
    return true;
  };

  return (
    <>
      <div className="st-group-title">{zh ? '视觉风格' : 'Visual style'}</div>
      <div className="st-card st-style-card">
        <div className="st-row">
          <div className="st-row-text">
            <div className="st-row-title">{zh ? '颜色模式' : 'Color mode'}</div>
            <div className="st-row-desc">{zh ? '选择浅色、深色，或跟随系统切换' : 'Choose a light or dark interface, or follow your system.'}</div>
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
        <div className="st-row">
          <div className="st-row-text">
            <div className="st-row-title">{zh ? '主题' : 'Theme'}</div>
            <div className="st-row-desc">{zh ? '切换主题会替换浅色和深色模式的自定义配色' : 'Changing themes replaces custom colors in both modes.'}</div>
          </div>
          <div className="st-row-acts">
            <button
              type="button" className="icon-btn" title={reset} aria-label={reset} disabled={!appearance[mode]}
              onClick={() => onAppearanceChange({ ...appearance, [mode]: undefined })}
            >
              <RotateCcw size={15} />
            </button>
            <PresetMenu {...props} />
          </div>
        </div>
        {([
          ['accent', zh ? '强调色' : 'Accent', zh ? '用于主要按钮、选中项和开关，自动调整对比度' : 'Buttons, selections, and switches adapt for contrast.'],
          ['background', zh ? '背景' : 'Background', zh ? '应用内容区域的底色' : 'Background of the main workspace'],
          ['foreground', zh ? '前景' : 'Foreground', zh ? '主要文字和图标的颜色' : 'Primary text and icons'],
        ] as const).map(([key, label, hint]) => (
          <div key={key} className="st-row">
            <div className="st-row-text">
              <div className="st-row-title">{label}</div>
              <div className="st-row-desc">{hint}</div>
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
        <div className="st-row">
          <div className="st-row-text">
            <div className="st-row-title">{zh ? '界面字体' : 'Interface font'}</div>
            <div className="st-row-desc">{zh ? '用于菜单、控件和对话正文' : 'Menus, controls, and chat messages'}</div>
          </div>
          <select
            className="st-select" aria-label={zh ? '界面字体' : 'Interface font'} value={appearance.font}
            onChange={(event) => onAppearanceChange({ ...appearance, font: event.target.value as Appearance['font'] })}
          >
            <option value="inter">Inter</option>
            <option value="system">{zh ? '系统' : 'System'}</option>
            <option value="serif">{zh ? '衬线' : 'Serif'}</option>
          </select>
        </div>
      </div>
    </>
  );
}
