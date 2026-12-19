import { memo, type CSSProperties } from 'react';
import { Box } from 'lucide-react';
import { providerLogoKey, type ProviderLogoKey } from '../provider-brand';
import antdigital from '../assets/providers/antdigital.svg';
import anthropic from '../assets/providers/anthropic.svg';
import ark from '../assets/providers/ark.svg';
import azure from '../assets/providers/azure.svg';
import bailian from '../assets/providers/bailian.svg';
import baseten from '../assets/providers/baseten.svg';
import bedrock from '../assets/providers/bedrock.svg';
import cerebrasDark from '../assets/providers/cerebras-dark.svg';
import cerebrasLight from '../assets/providers/cerebras-light.svg';
import cloudflare from '../assets/providers/cloudflare.svg';
import codex from '../assets/providers/codex.svg';
import deepseek from '../assets/providers/deepseek.svg';
import fireworks from '../assets/providers/fireworks.svg';
import githubcopilot from '../assets/providers/githubcopilot.svg';
import google from '../assets/providers/google.svg';
import groq from '../assets/providers/groq.svg';
import huggingface from '../assets/providers/huggingface.svg';
import kimiDark from '../assets/providers/kimi-dark.svg';
import kimiLight from '../assets/providers/kimi-light.svg';
import ling from '../assets/providers/ling.svg';
import meta from '../assets/providers/meta.svg';
import minimax from '../assets/providers/minimax.svg';
import mistral from '../assets/providers/mistral.svg';
import moonshot from '../assets/providers/moonshot.svg';
import nvidia from '../assets/providers/nvidia.svg';
import openai from '../assets/providers/openai.svg';
import opencode from '../assets/providers/opencode.svg';
import openrouter from '../assets/providers/openrouter.svg';
import qwen from '../assets/providers/qwen.svg';
import radius from '../assets/providers/radius.svg';
import together from '../assets/providers/together.svg';
import typesafe from '../assets/providers/typesafe.svg';
import vercel from '../assets/providers/vercel.svg';
import vertex from '../assets/providers/vertex.svg';
import xai from '../assets/providers/xai.svg';
import xiaomi from '../assets/providers/xiaomi.svg';
import zai from '../assets/providers/zai.svg';

type LogoAsset =
  | { kind: 'img'; src: string }
  | { kind: 'mask'; src: string }
  | { kind: 'theme'; light: string; dark: string };

// Monochrome marks are painted with CSS masks so they inherit the theme
// foreground and brand tint without keeping dozens of inline SVG trees.
const LOGOS: Record<ProviderLogoKey, LogoAsset> = {
  antdigital: { kind: 'img', src: antdigital },
  anthropic: { kind: 'mask', src: anthropic },
  ark: { kind: 'img', src: ark },
  azure: { kind: 'img', src: azure },
  bailian: { kind: 'img', src: bailian },
  baseten: { kind: 'mask', src: baseten },
  bedrock: { kind: 'mask', src: bedrock },
  cerebras: { kind: 'theme', light: cerebrasLight, dark: cerebrasDark },
  cloudflare: { kind: 'img', src: cloudflare },
  codex: { kind: 'img', src: codex },
  deepseek: { kind: 'img', src: deepseek },
  fireworks: { kind: 'img', src: fireworks },
  githubcopilot: { kind: 'mask', src: githubcopilot },
  google: { kind: 'img', src: google },
  groq: { kind: 'mask', src: groq },
  huggingface: { kind: 'img', src: huggingface },
  kimi: { kind: 'theme', light: kimiLight, dark: kimiDark },
  ling: { kind: 'img', src: ling },
  meta: { kind: 'img', src: meta },
  minimax: { kind: 'img', src: minimax },
  mistral: { kind: 'img', src: mistral },
  moonshot: { kind: 'mask', src: moonshot },
  nvidia: { kind: 'img', src: nvidia },
  openai: { kind: 'mask', src: openai },
  opencode: { kind: 'mask', src: opencode },
  openrouter: { kind: 'mask', src: openrouter },
  qwen: { kind: 'img', src: qwen },
  radius: { kind: 'mask', src: radius },
  together: { kind: 'img', src: together },
  typesafe: { kind: 'mask', src: typesafe },
  vercel: { kind: 'mask', src: vercel },
  vertex: { kind: 'img', src: vertex },
  xai: { kind: 'mask', src: xai },
  xiaomi: { kind: 'mask', src: xiaomi },
  zai: { kind: 'mask', src: zai },
};

type Props = {
  providerId: string;
  kind?: 'builtin' | 'custom';
  size?: number;
};

function ProviderLogoView({ providerId, kind = 'builtin', size = 28 }: Props) {
  const key = kind === 'custom' ? undefined : providerLogoKey(providerId);
  if (!key) {
    return (
      <span
        className="mp-brand-logo mp-brand-logo--fallback"
        data-logo={kind === 'custom' ? 'custom' : 'fallback'}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <Box size={Math.round(size * 0.8)} strokeWidth={1.65} />
      </span>
    );
  }
  const asset = LOGOS[key];
  if (asset.kind === 'mask') {
    const style = {
      width: size,
      height: size,
      '--mp-logo-mask': `url(${JSON.stringify(asset.src)})`,
    } as CSSProperties;
    return <span className="mp-brand-logo mp-brand-logo--mask" data-logo={key} style={style} aria-hidden="true" />;
  }
  if (asset.kind === 'theme') {
    return (
      <span className="mp-brand-logo" data-logo={key} style={{ width: size, height: size }} aria-hidden="true">
        <img src={asset.light} alt="" draggable={false} />
        <img src={asset.dark} alt="" draggable={false} />
      </span>
    );
  }
  return (
    <span className="mp-brand-logo" data-logo={key} style={{ width: size, height: size }} aria-hidden="true">
      <img src={asset.src} alt="" draggable={false} />
    </span>
  );
}

export const ProviderLogo = memo(ProviderLogoView);
