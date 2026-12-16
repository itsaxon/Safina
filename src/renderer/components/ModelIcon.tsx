import { Box } from 'lucide-react';
import { modelBrand, type ModelBrand } from '../model-brand';
import claude from '../assets/models/claude.svg';
import deepseek from '../assets/models/deepseek.svg';
import gemini from '../assets/models/gemini.png';
import glm from '../assets/models/glm.png';
import grok from '../assets/models/grok.png';
import kimi from '../assets/models/kimi.ico';
import meta from '../assets/models/meta.svg';
import minimax from '../assets/models/minimax.ico';
import mistral from '../assets/models/mistral.ico';
import openai from '../assets/models/openai.svg';
import qwen from '../assets/models/qwen.png';

const icons: Record<ModelBrand, string> = {
  claude, deepseek, gemini, glm, grok, kimi, meta, minimax, mistral, openai, qwen,
};

type ModelIconProps = { provider?: string; id?: string; name?: string; size?: number };

export function ModelIcon({ provider, id, name, size = 16 }: ModelIconProps) {
  const brand = modelBrand(provider, id, name);
  if (!brand) return <Box className="model-icon" size={size} aria-hidden="true" />;
  if (brand === 'openai') {
    return (
      <span
        className="model-icon model-icon--mask"
        data-brand={brand}
        style={{
          width: size,
          height: size,
          WebkitMaskImage: `url(${JSON.stringify(openai)})`,
          maskImage: `url(${JSON.stringify(openai)})`,
        }}
        aria-hidden="true"
      />
    );
  }
  return (
    <img className="model-icon" data-brand={brand} width={size} height={size}
      src={icons[brand]} alt="" draggable={false} aria-hidden="true" />
  );
}
