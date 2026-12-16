import { useEffect, useRef, type RefObject } from 'react';
import './HomeClickRipple.css';

interface Dot {
  bx: number;
  by: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  energy: number;
}

interface Shockwave {
  x: number;
  y: number;
  startTime: number;
  speed: number;
  maxRadius: number;
  strength: number;
}

interface HomeClickRippleProps {
  containerRef: RefObject<HTMLElement | null>;
}

const DOT_SPACING = 26;
const DOT_BASE_RADIUS = 1.15;
const POINTER_RADIUS = 185;
const MAX_SHOCKWAVES = 6;

const INTERACTIVE_SELECTOR = [
  '.home-dock',
  '.token-activity',
  'button',
  'a',
  'input',
  'textarea',
  'select',
  '[role="button"]',
  '[role="menuitem"]',
  '[contenteditable="true"]',
].join(',');

function isDarkTheme(): boolean {
  const theme = document.documentElement.getAttribute('data-theme');
  if (theme === 'light') return false;
  if (theme === 'dark') return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function HomeClickRipple({ containerRef }: HomeClickRippleProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    motionQuery.addEventListener('change', onMotionChange);

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let dots: Dot[] = [];
    const shockwaves: Shockwave[] = [];

    let pointerX = -9999;
    let pointerY = -9999;
    let pointerActive = false;

    let rafId = 0;
    let lastTime = 0;

    const buildGrid = () => {
      const next: Dot[] = [];
      const offsetX = ((width % DOT_SPACING) + DOT_SPACING) * 0.5;
      const offsetY = ((height % DOT_SPACING) + DOT_SPACING) * 0.5;
      for (let y = offsetY; y < height; y += DOT_SPACING) {
        for (let x = offsetX; x < width; x += DOT_SPACING) {
          next.push({ bx: x, by: y, ox: 0, oy: 0, vx: 0, vy: 0, energy: 0 });
        }
      }
      dots = next;
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      const rawDt = lastTime ? (now - lastTime) / 1000 : 1 / 60;
      const dt = Math.min(rawDt, 0.033);
      lastTime = now;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const dark = isDarkTheme();
      const baseRgb = dark ? '180, 180, 184' : '118, 118, 122';
      const activeRgb = dark ? '212, 212, 216' : '92, 92, 96';
      const baseAlpha = dark ? 0.13 : 0.14;

      // Update & prune shockwaves
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        const age = (now - sw.startTime) / 1000;
        if (age * sw.speed > sw.maxRadius + 90) {
          shockwaves.splice(i, 1);
        }
      }

      const stiffness = reducedMotion ? 95 : 150;
      const damping = reducedMotion ? 10 : 12.5;
      const pointerForce = reducedMotion ? 36 : 58;

      let needsNextFrame = pointerActive || shockwaves.length > 0;

      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        let targetEnergy = 0;

        // 1. Pointer proximity elastic bulge & repulsion
        if (pointerActive) {
          const dx = d.bx - pointerX;
          const dy = d.by - pointerY;
          const distSq = dx * dx + dy * dy;
          if (distSq < POINTER_RADIUS * POINTER_RADIUS && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / POINTER_RADIUS;
            const smooth = falloff * falloff * (3 - 2 * falloff);
            const push = smooth * pointerForce;
            d.vx += (dx / dist) * push * dt * 42;
            d.vy += (dy / dist) * push * dt * 42;
            targetEnergy = Math.max(targetEnergy, smooth);
          }
        }

        // 2. Full-screen shockwave impulse
        for (let s = 0; s < shockwaves.length; s++) {
          const sw = shockwaves[s];
          const waveR = ((now - sw.startTime) / 1000) * sw.speed;
          const dx = d.bx - sw.x;
          const dy = d.by - sw.y;
          const dist = Math.hypot(dx, dy);
          const band = 68;
          const delta = Math.abs(dist - waveR);
          if (delta < band && dist > 0.5) {
            const crest = Math.cos((delta / band) * (Math.PI * 0.5));
            const decay = Math.max(0, 1 - waveR / sw.maxRadius);
            const impulse = crest * crest * decay * sw.strength;
            d.vx += (dx / dist) * impulse * dt * 60;
            d.vy += (dy / dist) * impulse * dt * 60;
            targetEnergy = Math.max(targetEnergy, crest * decay * 1.0);
          }
        }

        // 3. Spring-damper integration back to rest position
        const ax = -stiffness * d.ox - damping * d.vx;
        const ay = -stiffness * d.oy - damping * d.vy;
        d.vx += ax * dt;
        d.vy += ay * dt;
        d.ox += d.vx * dt;
        d.oy += d.vy * dt;

        // Smooth energy interpolation
        d.energy += (targetEnergy - d.energy) * Math.min(1, dt * 10);

        if (
          Math.abs(d.ox) > 0.04 ||
          Math.abs(d.oy) > 0.04 ||
          Math.abs(d.vx) > 0.04 ||
          Math.abs(d.vy) > 0.04 ||
          d.energy > 0.01
        ) {
          needsNextFrame = true;
        } else {
          d.ox = 0;
          d.oy = 0;
          d.vx = 0;
          d.vy = 0;
          d.energy = 0;
        }

        const e = d.energy;
        const r = DOT_BASE_RADIUS + e * 1.75;
        const px = d.bx + d.ox;
        const py = d.by + d.oy;

        if (e > 0.02) {
          const alpha = baseAlpha + e * (dark ? 0.42 : 0.36);
          ctx.fillStyle = `rgba(${activeRgb}, ${alpha.toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(${baseRgb}, ${baseAlpha})`;
        }

        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (needsNextFrame) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        lastTime = 0;
      }
    };

    const ensureLoop = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      buildGrid();
      ensureLoop();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const themeObserver = new MutationObserver(() => ensureLoop());
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const onPointerMove = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) {
        pointerActive = false;
        return;
      }
      const rect = container.getBoundingClientRect();
      pointerX = e.clientX - rect.left;
      pointerY = e.clientY - rect.top;
      pointerActive = true;
      ensureLoop();
    };

    const onPointerLeave = () => {
      pointerActive = false;
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as Element | null;
      if (target && target.closest('input, textarea, [contenteditable="true"]')) {
        pointerActive = false;
      }
    };

    const onKeyDown = () => {
      pointerActive = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) return;

      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;

      if (shockwaves.length >= MAX_SHOCKWAVES) {
        shockwaves.shift();
      }
      shockwaves.push({
        x,
        y,
        startTime: performance.now(),
        speed: reducedMotion ? 420 : 680,
        maxRadius: Math.hypot(width, height) * 0.95,
        strength: reducedMotion ? 95 : 165,
      });
      ensureLoop();
    };

    container.addEventListener('pointermove', onPointerMove, { passive: true });
    container.addEventListener('pointerleave', onPointerLeave);
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('focusin', onFocusIn);
    container.addEventListener('keydown', onKeyDown);

    return () => {
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', onPointerLeave);
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('focusin', onFocusIn);
      container.removeEventListener('keydown', onKeyDown);
      motionQuery.removeEventListener('change', onMotionChange);
      observer.disconnect();
      themeObserver.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [containerRef]);

  return <canvas ref={canvasRef} className="home-click-ripple" aria-hidden="true" />;
}
