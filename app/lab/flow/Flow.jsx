"use client";
import { useEffect, useRef, useState } from "react";
import useLabKeys from "lib/useLabKeys";
import LabOptionBar from "components/molecules/LabOptionBar";
import { hasWebGL2, markWebGL2Unavailable, useWebGL2 } from "lib/webgl";
import { createFluid } from "./fluid";

const MODES = [
  { id: "spectrum", label: "Tayf" },
  { id: "lava", label: "Lav" },
  { id: "ice", label: "Buz" },
  { id: "chaos", label: "Kaos" },
];
// useLabKeys sabit bir dizi istiyor, her render'da yeni dizi dinleyiciyi
// yeniden kurardı.
const MODE_IDS = MODES.map((m) => m.id);

const FORCE = 5200;
const RADIUS = 0.0011;
const DYE_FADE = 0.6;
// Tayf: hue tam tur süresi.
const SPECTRUM_CYCLE_MS = 8000;
// Bu kadar süre dokunulmazsa sahne kendi kendine akmaya başlıyor.
const IDLE_MS = 3500;
// Basılı sürükleme ve yalnız üstünden geçme.
const PRESS = { push: 1, dye: 1, base: 0.3 };
const HOVER = { push: 0.5, dye: 0.4 };

function hsv(h, s, v) {
  const f = (n) => {
    const k = (n + (((h % 1) + 1) % 1) * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}
const scale = (rgb, k) => rgb.map((c) => c * k);

// Moda göre boya rengi. seed: darbenin kendi rengi, Kaos'ta darbe boyunca sabit.
function inkColor(mode, now, seed) {
  // Rastgelelik zamanla yavaş değişiyor; her karede yeni bir renk seçmek
  // izi benek benek yapıyordu.
  const n = 0.5 + 0.5 * Math.sin(now * 0.0021 + seed * 40) * Math.cos(now * 0.0013 + seed * 17);
  switch (mode) {
    case "lava":
      // Çoğunluk doygun kırmızı, arada turuncu. Biriken yer kendiliğinden
      // sarıya ve beyaza doyuyor.
      return n > 0.72 ? scale(hsv(0.055, 0.96, 1), 0.42) : scale(hsv(0.012 * n, 1, 1), 0.3);
    case "ice":
      // Lav'ın soğuk dengi: turkuaz, arada buz mavisi.
      return n > 0.7 ? scale(hsv(0.58, 0.6, 1), 0.32) : scale(hsv(0.48 + 0.06 * n, 0.95, 1), 0.2);
    case "chaos":
      return scale(hsv(seed, 0.88, 1), 0.18);
    default:
      return scale(hsv(now / SPECTRUM_CYCLE_MS + seed * 0.3, 0.9, 1), 0.17);
  }
}

export default function Flow() {
  const canvasRef = useRef(null);
  const [unsupported, setUnsupported] = useState(false);
  const [hintVisible, setHintVisible] = useState(true);
  const [mode, setMode] = useState("spectrum");
  // Çizim döngüsü modu her karede okuyor; efekt yeniden kurulmasın diye ref.
  const modeRef = useRef("spectrum");
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useLabKeys(MODE_IDS, setMode);
  // WebGL bağlamı kaybolup geri gelince (sürücü sıfırlanması, GPU süreci
  // çökmesi, mobilde arka plandan dönüş) her şeyi baştan kurmak için
  // effect'i bu sayaçla yeniden çalıştırıyoruz.
  const [ctxGen, setCtxGen] = useState(0);
  const webgl2 = useWebGL2();
  const failed = unsupported || !webgl2;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !webgl2 || !hasWebGL2()) return;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      markWebGL2Unavailable();
      return;
    }
    const fluid = createFluid(gl);
    if (!fluid) {
      setUnsupported(true);
      return;
    }

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const maxSide = window.matchMedia("(pointer: coarse)").matches ? 640 : 1024;
    let quality = 1;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      fluid.resize(w, h, Math.round(Math.min(maxSide, w, h) * quality));
    }

    // --- İşaretçiler ---
    // Olaylar yalnız konumu yazıyor, damga çizim döngüsünde basılıyor; yüksek
    // frekanslı farede kare başına onlarca geçiş yapılmıyor.
    const pointers = new Map();
    let lastInput = -Infinity;

    function locate(e) {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
    }
    function onDown(e) {
      const at = locate(e);
      canvas.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { from: at, to: at, down: true, seed: Math.random() });
      lastInput = performance.now();
      setHintVisible(false);
    }
    function onMove(e) {
      const at = locate(e);
      const p = pointers.get(e.pointerId);
      if (p) p.to = at;
      // Fare basılmadan da geçtiği yeri hafifçe karıştırıyor.
      else pointers.set(e.pointerId, { from: at, to: at, down: false, seed: Math.random() });
      lastInput = performance.now();
    }
    function onUp(e) {
      const p = pointers.get(e.pointerId);
      if (p && e.pointerType === "mouse" && e.type === "pointerup") p.down = false;
      else pointers.delete(e.pointerId);
    }
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onUp);

    // Boştayken üç hayali parmak, birbirine denk gelmeyen sürelerle ekranı
    // geziyor; iz hiç tekrar etmiyor.
    const ghosts = [0, 1, 2].map((i) => ({ seed: i / 3 + 0.08, at: null, i }));
    let ghostMix = 1;
    function ghostAt(i, t) {
      const a = t * (0.42 + i * 0.09) + i * 2.1;
      return [
        0.5 + 0.33 * Math.sin(a) + 0.11 * Math.sin(a * 2.7 + i),
        0.5 + 0.3 * Math.cos(a * 1.31 + i * 1.7) + 0.1 * Math.sin(a * 3.1),
      ];
    }

    // Boya süreyle değil katedilen yolla akıyor: yavaş gezen parmak tek noktada
    // birikip beyaza patlıyordu. base: hiç kıpırdamadan basılı tutunca akan pay.
    function stamp(from, to, seed, frames, now, { push, dye, base = 0 }) {
      const aspect = canvas.width / canvas.height;
      const dx = (to[0] - from[0]) * Math.max(1, aspect);
      const dy = (to[1] - from[1]) * Math.max(1, 1 / aspect);
      const amount = Math.min(1.4, base + Math.hypot(dx, dy) / Math.max(frames, 0.2) / 0.016);
      const ink = scale(inkColor(modeRef.current, now, seed), dye * amount * frames);
      const narrow = Math.min(1, aspect);
      fluid.splat(from, to, [dx * FORCE * push, dy * FORCE * push], ink, RADIUS * narrow * narrow);
    }

    let last = performance.now();
    let raf = 0;
    let acc = 0;
    let count = 0;
    function frame() {
      const now = performance.now();
      const raw = (now - last) / 1000;
      const dt = Math.min(raw, 1 / 30);
      last = now;
      const frames = dt * 60;

      for (const p of pointers.values()) {
        const moved = p.to[0] !== p.from[0] || p.to[1] !== p.from[1];
        if (moved || p.down) stamp(p.from, p.to, p.seed, frames, now, p.down ? PRESS : HOVER);
        p.from = p.to;
      }

      const idle = !reduceMotion.matches && now - lastInput > IDLE_MS;
      ghostMix = Math.max(0, Math.min(1, ghostMix + (idle ? dt / 1.5 : -dt / 0.4)));
      if (ghostMix > 0) {
        for (const g of ghosts) {
          const to = ghostAt(g.i, now / 1000);
          if (g.at) stamp(g.at, to, g.seed, frames, now, { push: 1.5 * ghostMix, dye: 0.85 * ghostMix });
          g.at = to;
        }
      } else {
        for (const g of ghosts) g.at = null;
      }

      fluid.step(dt, DYE_FADE);
      fluid.render();

      // Kareler yetişmiyorsa boya çözünürlüğü iniyor, akışın kendisi aynı.
      if (raw < 0.2) {
        acc += raw;
        if (++count === 90) {
          if (acc / count > 0.024 && quality > 0.4) {
            quality *= 0.75;
            resize();
          }
          acc = 0;
          count = 0;
        }
      }
      raf = requestAnimationFrame(frame);
    }

    resize();
    // Hareketi azalt tercihinde ekran boş açılmasın: birkaç durgun leke.
    if (reduceMotion.matches) {
      for (let i = 0; i < 6; i++) {
        const at = [0.2 + Math.random() * 0.6, 0.2 + Math.random() * 0.6];
        const a = Math.random() * Math.PI * 2;
        const to = [at[0] + Math.cos(a) * 0.04, at[1] + Math.sin(a) * 0.04];
        stamp(at, to, i / 6, 5, i * 1500, PRESS);
      }
    }
    raf = requestAnimationFrame(frame);

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // preventDefault olmadan tarayıcı bağlamı geri vermiyor ve deney sayfa
    // yenilenene kadar boş kalıyordu.
    let lost = false;
    function onContextLost(e) {
      e.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
    }
    function onContextRestored() {
      setCtxGen((g) => g + 1);
    }
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onUp);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      // Kaybolan bağlamın nesneleri onunla birlikte gitti; silmeye çalışmak
      // yalnızca konsola uyarı düşürür.
      if (!lost) fluid.dispose();
    };
  }, [ctxGen, webgl2]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full touch-none"
        style={{ cursor: "crosshair" }}
        role="img"
        aria-label="Akışkan simülasyonu"
      />
      {failed ? (
        <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm px-6 text-center">
          Tarayıcın bu deneyi çalıştıramıyor. Başka bir tarayıcıda ya da cihazda dene.
        </div>
      ) : (
        <div className="fixed bottom-4 left-4 z-30 flex flex-col gap-2 items-start pointer-events-none">
          {/* data-chrome: sunucuda da çiziliyor, sayfanın markdown'ına girmesin. */}
          {hintVisible && (
            <div data-chrome className="text-[12px] text-white/70 px-1 [text-shadow:0_0_6px_#000]">
              Sürükleyerek boya, birkaç parmakla da olur.
            </div>
          )}
          <div className="pointer-events-auto">
            <LabOptionBar tone="ink" options={MODES} active={mode} onSelect={setMode} />
          </div>
        </div>
      )}
    </>
  );
}
