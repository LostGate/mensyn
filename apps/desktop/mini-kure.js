"use strict";
var Kure = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../web/src/components/voice/live-light.ts
  var live_light_exports = {};
  __export(live_light_exports, {
    BAND: () => BAND,
    DOT: () => DOT,
    STATES: () => STATES,
    bandLevels: () => bandLevels,
    fibonacciSphere: () => fibonacciSphere,
    hexRgb: () => hexRgb,
    radius: () => radius,
    startLight: () => startLight
  });
  var DOT = 900;
  var BAND = 8;
  var STATES = {
    kapali: { donus: 0.15, nefes: 0, ses: 0, dalga: 0, burulma: 0, sicak: 0, gorunur: 0 },
    hazirlaniyor: {
      donus: 0.25,
      nefes: 0.035,
      ses: 0,
      dalga: 0,
      burulma: 0,
      sicak: 0.15,
      gorunur: 1
    },
    dinliyor: {
      donus: 0.3,
      nefes: 0.02,
      ses: 0.35,
      dalga: 0.05,
      burulma: 0,
      sicak: 0.25,
      gorunur: 1
    },
    yaziya: { donus: 0.9, nefes: 0.015, ses: 0, dalga: 0, burulma: 0.55, sicak: 0.45, gorunur: 1 },
    dusunuyor: { donus: 1.1, nefes: 0.015, ses: 0, dalga: 0, burulma: 0.7, sicak: 0.55, gorunur: 1 },
    konusuyor: { donus: 0.45, nefes: 0.02, ses: 0.36, dalga: 0, burulma: 0, sicak: 1, gorunur: 1 }
  };
  function hexRgb(hex) {
    const h = hex.trim().replace("#", "");
    const t = h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6);
    const n = Number.parseInt(t, 16);
    if (!Number.isFinite(n) || t.length !== 6) return [128, 128, 128];
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function fibonacciSphere(n) {
    const p = new Float32Array(n * 3);
    const gold = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + 0.5) / n * 2;
      const r = Math.sqrt(1 - y * y);
      const a = i * gold;
      p[i * 3] = Math.cos(a) * r;
      p[i * 3 + 1] = y;
      p[i * 3 + 2] = Math.sin(a) * r;
    }
    return p;
  }
  function bandLevels(frequency, target) {
    const n = frequency.length;
    if (!n) {
      target.fill(0);
      return;
    }
    const upper = Math.max(BAND, Math.floor(n * 0.4));
    for (let k = 0; k < BAND; k++) {
      const start = Math.floor(k / BAND * upper);
      const last = Math.max(start + 1, Math.floor((k + 1) / BAND * upper));
      let top = 0;
      for (let j = start; j < last; j++) top += frequency[j] ?? 0;
      target[k] = Math.min(1, Math.pow(top / (last - start) / 255, 1.3) * 1.3);
    }
  }
  function radius(h, y, t, band, level) {
    const breath = h.nefes * Math.sin(t * 1.7);
    const wave = h.dalga * level * 3.5 * Math.sin(y * 9 - t * 7) + h.dalga * 0.25 * Math.sin(y * 5 - t * 2);
    const k = Math.min(BAND - 1, Math.floor(Math.abs(y) * BAND));
    const voice = h.ses * (band[k] ?? 0) * (1 - Math.abs(y) * 0.35);
    return 1 + breath + wave + voice;
  }
  function startLight(canvas, source) {
    const g = canvas.getContext("2d");
    if (!g) return () => {
    };
    const count = source.dot ?? DOT;
    const sphere = fibonacciSphere(count);
    const dotScale = Math.sqrt(DOT / count);
    const band = new Float32Array(BAND);
    const softBand = new Float32Array(BAND);
    const state = { ...STATES.kapali };
    let frequency = new Uint8Array(new ArrayBuffer(0));
    let time = new Uint8Array(new ArrayBuffer(0));
    let level = 0;
    let angle = 0;
    let t0 = performance.now();
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let colorTime = -1;
    let neutral = [128, 128, 128];
    let emphasis = [200, 100, 70];
    const draw = (now) => {
      const dt = Math.min(0.05, (now - t0) / 1e3);
      t0 = now;
      if (now - colorTime > 1e3) {
        neutral = hexRgb(source.renk("--foreground"));
        emphasis = hexRgb(source.renk("--brand"));
        colorTime = now;
      }
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const hgt = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== hgt) {
        canvas.width = w;
        canvas.height = hgt;
      }
      const status = source.durum();
      const target = STATES[status];
      const k = Math.min(1, dt * 3);
      for (const a of Object.keys(state)) state[a] += (target[a] - state[a]) * k;
      const an = source.analysis();
      if (an) {
        if (frequency.length !== an.frequencyBinCount) {
          frequency = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
          time = new Uint8Array(new ArrayBuffer(an.fftSize));
        }
        an.getByteFrequencyData(frequency);
        an.getByteTimeDomainData(time);
        bandLevels(frequency, band);
        let top = 0;
        for (let i = 0; i < time.length; i++) {
          const v = (time[i] - 128) / 128;
          top += v * v;
        }
        const targetLevel = Math.min(1, Math.sqrt(top / time.length) * 4);
        level += (targetLevel - level) * Math.min(1, dt * (targetLevel > level ? 18 : 5));
      } else {
        band.fill(0);
        level += (0 - level) * Math.min(1, dt * 5);
      }
      for (let i = 0; i < BAND; i++) {
        const v = band[i];
        softBand[i] = softBand[i] + (v - softBand[i]) * Math.min(1, dt * (v > softBand[i] ? 16 : 4));
      }
      const calm = reducedMotion?.matches ?? false;
      if (!calm) angle += state.donus * dt;
      const t = calm ? 0 : now / 1e3;
      g.clearRect(0, 0, w, hgt);
      if (state.gorunur < 0.01) return;
      const cx = w / 2;
      const cy = hgt / 2;
      const R = Math.min(w, hgt) * 0.3;
      const slope = 0.38;
      const ce = Math.cos(slope);
      const se = Math.sin(slope);
      const color = [
        neutral[0] + (emphasis[0] - neutral[0]) * state.sicak,
        neutral[1] + (emphasis[1] - neutral[1]) * state.sicak,
        neutral[2] + (emphasis[2] - neutral[2]) * state.sicak
      ];
      const rs = `${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}`;
      const dot = Math.max(1, R / 105) * dotScale;
      for (let i = 0; i < count; i++) {
        const x0 = sphere[i * 3];
        const y0 = sphere[i * 3 + 1];
        const z0 = sphere[i * 3 + 2];
        const bur = angle + state.burulma * Math.sin(y0 * 3.2 + t * 1.3) * 1.6;
        const cb = Math.cos(bur);
        const sb = Math.sin(bur);
        let x = x0 * cb - z0 * sb;
        let z = x0 * sb + z0 * cb;
        let y = y0;
        const r = radius(state, y0, t, softBand, level);
        x *= r;
        y *= r;
        z *= r;
        const y2 = y * ce - z * se;
        const z2 = y * se + z * ce;
        const depth = (z2 + 1.3) / 2.6;
        const alpha = state.gorunur * (0.16 + 0.84 * depth * depth);
        g.fillStyle = `rgba(${rs}, ${alpha.toFixed(3)})`;
        const height = dot * (0.45 + 0.65 * depth);
        g.beginPath();
        g.arc(cx + x * R, cy + y2 * R, height, 0, Math.PI * 2);
        g.fill();
      }
    };
    let frame = 0;
    let onScreen = typeof IntersectionObserver === "undefined";
    const loop = (now) => {
      frame = requestAnimationFrame(loop);
      draw(now);
    };
    const update = () => {
      const run = onScreen && !document.hidden;
      if (run && !frame) {
        t0 = performance.now();
        frame = requestAnimationFrame(loop);
      } else if (!run && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const watcher = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((k) => {
      onScreen = k.some((e) => e.isIntersecting);
      update();
    });
    watcher?.observe(canvas);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      watcher?.disconnect();
      document.removeEventListener("visibilitychange", update);
      cancelAnimationFrame(frame);
      frame = 0;
    };
  }
  return __toCommonJS(live_light_exports);
})();
