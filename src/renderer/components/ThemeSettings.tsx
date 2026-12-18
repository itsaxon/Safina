import { Dropdown } from './Dropdown';
import type { Dict, Locale } from '../i18n';
import { PRESETS, type Appearance, type PresetId } from '../palette';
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

export default function ThemeSettings(props: Props) {
  const { locale, dict, themeMode, appearance, onThemeChange, onAppearanceChange } = props;
  const zh = locale === 'zh';
  const mode = resolveTheme(themeMode);
  return (
    <>
      <div className="st-row" data-setting="mode">
        <div className="st-row-text">
          <div className="st-row-title">{zh ? '颜色模式' : 'Color mode'}</div>
        </div>
        <Dropdown
          className="st-select" label={zh ? '颜色模式' : 'Color mode'} name="themeMode" align="right"
          value={themeMode}
          options={[
            { value: 'system', label: dict.themeSystem },
            { value: 'light', label: dict.themeLight },
            { value: 'dark', label: dict.themeDark },
          ]}
          onChange={value => onThemeChange(value as ThemeMode)}
        />
      </div>
      <div className="st-row" data-setting="preset">
        <div className="st-row-text">
          <div className="st-row-title">{zh ? '主题' : 'Theme'}</div>
        </div>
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
          onChange={preset => onAppearanceChange({ preset, font: appearance.font })}
        />
      </div>
    </>
  );
}
