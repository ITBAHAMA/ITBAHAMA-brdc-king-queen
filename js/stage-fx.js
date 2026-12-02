// Glowing particles and reveal effects for the projector screen (admin.html, "Present on screen").
// Ambient: soft glowing particles drifting upward with depth.
// Reveal: radial gold spark bursts with gravity, an expanding light ring, and falling gold glitter afterwards.
// Plain 2D canvas with pre-rendered glow sprites and additive blending; pauses when hidden;
// with reduced motion it draws one still frame and skips bursts.
(() => {
  const REDUCED = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const COLORS = { gold: [220, 181, 99], green: [140, 199, 98], ivory: [246, 238, 214], white: [255, 250, 236] };
  let cv = null, ctx = null, w = 0, h = 0, dpr = 1, raf = 0, running = false, wanted = false, last = 0;
  let ambient = [], sparks = [], rings = [], glitter = [];
  let level = 1, target = 1, celebrating = false, glitterAcc = 0;
  const sprites = {};

  function makeSprite([r, g, b]) {
    const s = document.createElement("canvas"); s.width = s.height = 64;
    const x = s.getContext("2d"), grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, `rgba(${r},${g},${b},1)`);
    grd.addColorStop(0.18, `rgba(${r},${g},${b},.85)`);
    grd.addColorStop(0.42, `rgba(${r},${g},${b},.22)`);
    grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
    return s;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = () => { const r = Math.random(); return r < 0.6 ? "gold" : r < 0.85 ? "green" : "ivory"; };

  function makeAmbient(anywhere) {
    const z = Math.pow(Math.random(), 1.5);              // more far particles than near ones
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : h + rnd(4, 40), z,
      r: 0.8 + z * 2.6, vy: 8 + z * 36, sway: 4 + z * 14, ph: rnd(0, 6.283), sr: rnd(0.15, 0.5),
      tw: rnd(0.8, 2.2), a: 0.25 + z * 0.6, c: pick() };
  }

  function resize() {
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    w = Math.max(1, Math.round(rect.width)); h = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.max(60, Math.min(150, Math.round((w * h) / 14000)));
    while (ambient.length < n) ambient.push(makeAmbient(true));
    if (ambient.length > n) ambient.length = n;
    for (const d of ambient) { if (d.x > w) d.x = Math.random() * w; if (d.y > h + 40) d.y = Math.random() * h; }
    if (!running) draw(performance.now() / 1000);
  }

  function step(dt) {
    level += (target - level) * Math.min(1, dt * 1.6);
    for (const d of ambient) {
      d.y -= d.vy * dt * level;
      if (d.y < -20) { Object.assign(d, makeAmbient(false)); }
    }
    if (celebrating) {
      glitterAcc += dt * 16;
      while (glitterAcc >= 1 && glitter.length < 240) {
        glitterAcc--;
        glitter.push({ x: Math.random() * w, y: -12, vy: rnd(28, 70), vx: rnd(-12, 12), rot: rnd(0, 6.283), vr: rnd(-3, 3), s: rnd(2, 5), c: Math.random() < 0.8 ? "gold" : "ivory" });
      }
      glitterAcc = Math.min(glitterAcc, 2);
    }
    for (let i = glitter.length - 1; i >= 0; i--) {
      const g = glitter[i]; g.y += g.vy * dt; g.x += g.vx * dt + Math.sin(g.rot) * 0.3; g.rot += g.vr * dt;
      if (g.y > h + 20) glitter.splice(i, 1);
    }
    const drag = Math.pow(0.985, dt * 60);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.vx *= drag; p.vy = p.vy * drag + 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life += dt;
      if (p.life > p.max) sparks.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t > 1.3) rings.splice(i, 1); }
  }

  function draw(t) {
    if (!ctx) return;
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";
    const boost = Math.min(1.5, 0.65 + level * 0.35);
    for (const d of ambient) {
      const x = d.x + Math.sin(t * d.sr + d.ph) * d.sway;
      const s = d.r * 5.5;
      ctx.globalAlpha = Math.min(1, d.a * (0.7 + 0.3 * Math.sin(t * d.tw + d.ph)) * boost);
      ctx.drawImage(sprites[d.c], x - s, d.y - s, s * 2, s * 2);
    }
    for (const r of rings) {
      const k = r.t / 1.3, e = 1 - Math.pow(1 - k, 3);
      ctx.globalAlpha = (1 - k) * 0.55;
      ctx.strokeStyle = "rgb(240,208,130)"; ctx.lineWidth = 1 + 7 * (1 - k);
      ctx.beginPath(); ctx.arc(r.x, r.y, 20 + e * Math.max(w, h) * 0.42, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of sparks) {
      const k = 1 - p.life / p.max, [r, g, b] = COLORS[p.c];
      ctx.globalAlpha = k * 0.7;
      ctx.strokeStyle = `rgb(${r},${g},${b})`; ctx.lineWidth = p.r * 0.9;
      ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); ctx.lineTo(p.x, p.y); ctx.stroke();
      const s = p.r * 4.5;
      ctx.globalAlpha = k;
      ctx.drawImage(sprites[p.c], p.x - s, p.y - s, s * 2, s * 2);
    }
    for (const g of glitter) {
      const [r, gg, b] = COLORS[g.c];
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.rot);
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(g.rot * 1.7));
      ctx.fillStyle = `rgb(${r},${gg},${b})`; ctx.fillRect(-g.s / 2, -g.s / 4, g.s, g.s / 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    step(dt); draw(now / 1000);
    if (running) raf = requestAnimationFrame(frame);
  }
  function play() {
    if (!ctx || running || !wanted || document.hidden) return;
    if (REDUCED) { draw(0); return; }
    running = true; last = performance.now(); raf = requestAnimationFrame(frame);
  }
  function pause() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

  window.KQFX = {
    attach(canvas) {
      cv = canvas; ctx = cv.getContext("2d");
      for (const k in COLORS) sprites[k] = makeSprite(COLORS[k]);
      if ("ResizeObserver" in window) new ResizeObserver(resize).observe(cv); else window.addEventListener("resize", resize);
      resize();
    },
    start() { wanted = true; play(); },
    stop() { wanted = false; pause(); sparks = []; rings = []; glitter = []; celebrating = false; level = target = 1; },
    intensity(v) { target = v; },
    celebrate(on) { celebrating = !!on; },
    burst(x, y, o = {}) {
      if (REDUCED || !ctx) return;
      const n = o.count || 140, power = o.power || 1;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = rnd(120, 560) * power;
        const roll = Math.random();
        sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90 * power, life: 0, max: rnd(1.1, 2.4),
          r: rnd(0.8, 2.4), c: roll < 0.68 ? "gold" : roll < 0.86 ? "white" : "green" });
      }
      if (sparks.length > 900) sparks.splice(0, sparks.length - 900);
    },
    shockwave(x, y) { if (!REDUCED && ctx) rings.push({ x, y, t: 0 }); }
  };
  document.addEventListener("visibilitychange", () => { document.hidden ? pause() : play(); });
})();
