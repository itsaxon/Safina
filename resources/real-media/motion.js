// A pair of folded, moving sheets drawn as individual strands. All distances
// below are relative to the long and short sides of the requested image.
(() => {
  'use strict';

  const instances = new WeakMap();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const { sin, cos, PI } = Math;

  function drawSilk(ctx, length, breadth, t, dark, layer) {
    const count = layer ? 40 : 66;
    const samples = 84;
    const phase = t * (layer ? -.81 : 1) + layer * 2.4;
    const ink = ctx.createLinearGradient(0, 0, length, 0);
    const color = dark ? '158,193,255' : '50,94,202';
    // The glint sweeps across the folds independently of the cloth.
    const glint = .5 + .38 * sin(phase * 1.46);
    ink.addColorStop(0, 'rgba(' + color + ',.12)');
    ink.addColorStop(glint * .65, 'rgba(' + color + ',.62)');
    ink.addColorStop(glint, dark ? '#eff8ff' : '#2658d2');
    ink.addColorStop(.35 + .65 * glint, 'rgba(' + color + ',.68)');
    ink.addColorStop(1, 'rgba(' + color + ',.14)');
    ctx.strokeStyle = ink;

    // Precompute the moving spine, width, and curvature once per section.
    // A sign change in width turns the surface over on itself.
    const spine = new Float32Array((samples + 1) * 4);
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const a = 6.4 * u + phase;
      const b = 4.2 * u - phase * .64;
      spine[i * 4] = length * u;
      spine[i * 4 + 1] = breadth * (.5 + .17 * sin(a) + .135 * cos(b + layer) + .045 * sin(a + b * 1.6));
      spine[i * 4 + 2] = breadth * (.2 * cos(7.8 * u - phase * .92) + .065 * sin(a + .9));
      spine[i * 4 + 3] = breadth * .118 * sin(b * 2 + phase * .23);
    }
    for (let k = 0; k <= count; k++) {
      const f = k / count;
      const v = 2 * f - 1;
      const light = .5 + .5 * cos(phase * 2.3 + 8 * f);
      ctx.globalAlpha = (layer ? .19 : .44) * (.4 + .6 * light) * (.32 + .68 * sin(f * PI));
      ctx.lineWidth = .66 + .36 * light;
      ctx.beginPath();
      for (let i = 0; i < spine.length; i += 4) {
        ctx.lineTo(spine[i], spine[i + 1] + v * spine[i + 2] + v * v * spine[i + 3]);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function draw(ctx, width, height, time) {
    const dark = document.documentElement.dataset.theme === 'dark';
    const vertical = height > width;
    const length = Math.max(width, height);
    const breadth = Math.min(width, height);
    ctx.save();
    if (vertical) ctx.transform(0, 1, -1, 0, width, 0);
    const paper = ctx.createLinearGradient(0, 0, length, breadth);
    paper.addColorStop(0, dark ? '#151c2c' : '#eef3fc');
    paper.addColorStop(.48, dark ? '#202b42' : '#fbfcff');
    paper.addColorStop(1, dark ? '#111724' : '#e3ecfc');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, length, breadth);
    const x = length * (.5 + .31 * cos(time));
    const y = breadth * (.5 + .18 * sin(time * 1.38));
    const glow = ctx.createRadialGradient(x, y, 0, x, y, breadth * .74);
    glow.addColorStop(0, dark ? '#608dff54' : '#759dff4d');
    glow.addColorStop(1, '#789aff00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, length, breadth);
    drawSilk(ctx, length, breadth, time, dark, 1);
    drawSilk(ctx, length, breadth, time, dark, 0);
    ctx.restore();
  }

  function attach(canvas) {
    if (instances.has(canvas)) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    let width = 0, height = 0, frame = 0, last = 0, time = .9;
    let visible = false;
    function tick(now) {
      frame = requestAnimationFrame(tick);
      const elapsed = now - last;
      if (elapsed < (reduced.matches ? 49 : 32)) return;
      last = now;
      time += Math.min(elapsed, 100) * (reduced.matches ? .00024 : .00072);
      draw(ctx, width, height, time);
    }
    function sync() {
      if (!visible || !width || !height || document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    const size = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      if (width && height) {
        const scale = Math.min(devicePixelRatio, 2, Math.sqrt(1000000 / (width * height)));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
        draw(ctx, width, height, time);
      }
      sync();
    });
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    size.observe(canvas);
    visibility.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    instances.set(canvas, () => {
      size.disconnect();
      visibility.disconnect();
      document.removeEventListener('visibilitychange', sync);
      cancelAnimationFrame(frame);
    });
  }

  function detach(canvas) {
    instances.get(canvas)?.();
    instances.delete(canvas);
  }

  window.SafinaMotion = { attach, detach };
})();
