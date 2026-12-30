import * as THREE from "three";
import { AXES, BEATS_PER_SECOND } from "./movement";
import { DIAL_SPAN, SECONDS_RADIUS } from "./parts";

const SIZE = 2048;
const U = SIZE / DIAL_SPAN;
const TAU = Math.PI * 2;

// Kadran baskisi: dakika yolu, rakamlar ve kucuk saniye. Halkanin
// gorunmeyen yerleri de boyali; doku kenarinda renk karismasin.
export function createDialTexture(renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const family = getComputedStyle(document.body).fontFamily;

  function tick(angle, r0, r1, width) {
    ctx.lineWidth = width * U;
    ctx.beginPath();
    ctx.moveTo(Math.sin(angle) * r0 * U, -Math.cos(angle) * r0 * U);
    ctx.lineTo(Math.sin(angle) * r1 * U, -Math.cos(angle) * r1 * U);
    ctx.stroke();
  }
  function hoop(r, width) {
    ctx.lineWidth = width * U;
    ctx.beginPath();
    ctx.arc(0, 0, r * U, 0, TAU);
    ctx.stroke();
  }
  // Harfleri halkaya dizer; angle yazinin ortasi, 12'den saat yonunde.
  function curved(text, angle, r, size, spacing) {
    ctx.font = `500 ${size * U}px ${family}`;
    const widths = [...text].map((ch) => ctx.measureText(ch).width + spacing * U);
    const flip = Math.cos(angle) < 0 ? -1 : 1;
    let a = angle - (flip * widths.reduce((s, w) => s + w, 0)) / 2 / (r * U);
    [...text].forEach((ch, i) => {
      a += (flip * widths[i]) / 2 / (r * U);
      ctx.save();
      ctx.rotate(a);
      ctx.translate(0, -r * U);
      if (flip < 0) ctx.rotate(Math.PI);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      a += (flip * widths[i]) / 2 / (r * U);
    });
  }

  function draw(theme) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = theme.dial;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = theme.ink;
    ctx.fillStyle = theme.ink;

    // Dakika yolu: her dakikada cizgi, bes dakikada bir kalin.
    hoop(12, 0.035);
    hoop(12.42, 0.035);
    for (let i = 0; i < 60; i++) tick((i / 60) * TAU, 12, 12.42, i % 5 ? 0.045 : 0.16);

    ctx.font = `500 ${1.62 * U}px ${family}`;
    for (let h = 1; h <= 12; h++) {
      const a = (h / 12) * TAU;
      const text = String(h);
      const m = ctx.measureText(text);
      const lift = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      ctx.fillText(text, Math.sin(a) * 13.62 * U, -Math.cos(a) * 13.62 * U + lift);
    }
    ctx.fillStyle = theme.faintInk;
    const perHour = (BEATS_PER_SECOND * 3600).toLocaleString("tr-TR");
    curved("yunuses.com", (5.5 / 12) * TAU, 14.55, 0.36, 0.03);
    curved(`${perHour} vuruş/saat`, (6.5 / 12) * TAU, 14.55, 0.36, 0.03);

    // Kucuk saniye.
    ctx.save();
    ctx.translate(AXES.fourth.x * U, -AXES.fourth.y * U);
    for (let i = 0; i < 60; i++) {
      const major = i % 15 === 0;
      const five = i % 5 === 0;
      tick((i / 60) * TAU, SECONDS_RADIUS - 0.24, SECONDS_RADIUS + (major ? 0.2 : five ? 0.08 : -0.04), five ? 0.07 : 0.03);
    }
    ctx.restore();
    texture.needsUpdate = true;
  }

  return { texture, draw, ready: document.fonts.load(`500 40px ${family}`, "0123").catch(() => {}) };
}
