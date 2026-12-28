"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import useLabKeys from "lib/useLabKeys";
import LabOptionBar from "components/molecules/LabOptionBar";
import { hasWebGL2, markWebGL2Unavailable, useWebGL2 } from "lib/webgl";
import { drawBase, loadMap } from "./map";
import { createSim } from "./sim";

const VIEWS = { mantar: "Mantar", yollar: "Yollar", ikisi: "Karşılaştır" };
const VIEW_IDS = Object.keys(VIEWS);
const VIEW_OPTIONS = VIEW_IDS.map((id) => ({ id, label: VIEWS[id] }));

// Acilista kadraj sehir merkezinde (dunya birimi, bkz. map.js).
const HOME = { x: 1500, y: 2010 };
const MAX_ZOOM = 7;
const STEPS_PER_SECOND = 60;
// Hareketi azalt tercihinde ag onceden buyutulup durduruluyor.
const STILL_STEPS = 700;
const MAX_FOOD = 24;

const DEFAULTS = { density: 70, places: 45, buildings: 25 };
// Kaydiricilar 0-100; simulasyondaki karsiliklari.
const toPull = (s) => [(s.places / 100) * 26, (s.buildings / 100) * 12];
const toAgents = (s, max) => max * (0.08 + 0.92 * (s.density / 100));

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export default function Physarum() {
  const stageRef = useRef(null);
  const baseRef = useRef(null);
  const slimeRef = useRef(null);
  const labelRef = useRef(null);
  const apiRef = useRef(null);
  const [status, setStatus] = useState("loading");
  const [view, setView] = useState("mantar");
  const [labels, setLabels] = useState(true);
  const [paused, setPaused] = useState(false);
  const [settings, setSettings] = useState(DEFAULTS);
  const [open, setOpen] = useState(false);
  const [buildingCount, setBuildingCount] = useState(0);
  // Baglam kaybolup geri gelince sahne bastan kuruluyor.
  const [ctxGen, setCtxGen] = useState(0);
  const webgl2 = useWebGL2();
  const unsupported = !webgl2 || status === "unsupported";

  const chromeHidden = useLabKeys(VIEW_IDS, setView);

  // Cizim dongusu bu degerleri her karede okuyor; efekt yeniden kurulmasin
  // diye ref'te.
  const live = useRef({ view, labels, paused, settings, chromeHidden });
  useEffect(() => {
    live.current = { view, labels, paused, settings, chromeHidden };
    apiRef.current?.sync();
  }, [view, labels, paused, settings, chromeHidden]);

  useEffect(() => {
    if (!webgl2 || !hasWebGL2()) return;
    const stage = stageRef.current;
    // Dugumler basta aliniyor: sayfadan cikarken React ref'leri bosalttiktan
    // sonra ResizeObserver bir kez daha calisabiliyor.
    const slime = slimeRef.current;
    const base = baseRef.current;
    const label = labelRef.current;
    const ctrl = new AbortController();
    let stop = null;

    loadMap(ctrl.signal)
      .then((map) => {
        if (ctrl.signal.aborted) return;
        stop = start(map);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setStatus("error");
      });

    function start(map) {
      const gl = slime.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        powerPreference: "high-performance",
      });
      if (!gl) {
        markWebGL2Unavailable();
        return null;
      }
      // Dokunmatik cihazda yari cozunurluk ve ucte bir ajan.
      const small = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
      const sim = createSim(gl, map, small ? { simWidth: 960, maxAgents: 70000 } : { simWidth: 1440, maxAgents: 230000 });
      if (!sim) {
        setStatus("unsupported");
        return null;
      }
      setBuildingCount(map.buildingCount);

      const bctx = base.getContext("2d", { alpha: false });
      const lctx = label.getContext("2d");
      const font = getComputedStyle(document.body).fontFamily;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

      const cam = { x: HOME.x, y: HOME.y, k: 0 };
      let width = 1;
      let height = 1;
      let fit = 1;
      let foods = [];
      let dirty = true;
      let labelsDirty = true;

      function clampCam() {
        cam.k = clamp(cam.k, fit * 0.94, Math.max(width / map.width, height / map.height) * MAX_ZOOM);
        const hw = width / cam.k / 2;
        const hh = height / cam.k / 2;
        cam.x = hw * 2 >= map.width ? map.width / 2 : clamp(cam.x, hw, map.width - hw);
        cam.y = hh * 2 >= map.height ? map.height / 2 : clamp(cam.y, hh, map.height - hh);
        dirty = true;
        labelsDirty = true;
      }

      function resize() {
        const r = stage.getBoundingClientRect();
        const first = cam.k === 0;
        const zoom = first ? 1 : cam.k / Math.max(width / map.width, height / map.height);
        width = Math.max(1, r.width);
        height = Math.max(1, r.height);
        fit = Math.min(width / map.width, height / map.height);
        cam.k = Math.max(width / map.width, height / map.height) * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (const c of [base, label]) {
          c.width = Math.round(width * dpr);
          c.height = Math.round(height * dpr);
        }
        // Iz zaten yumusak; tam yogunlukta cizmek bir sey kazandirmiyor.
        const sdpr = Math.min(dpr, 1.5);
        slime.width = Math.round(width * sdpr);
        slime.height = Math.round(height * sdpr);
        clampCam();
      }

      const toScreen = (x, y) => [(x - cam.x) * cam.k + width / 2, (y - cam.y) * cam.k + height / 2];
      const toWorld = (sx, sy) => [(sx - width / 2) / cam.k + cam.x, (sy - height / 2) / cam.k + cam.y];

      function drawBaseLayer() {
        const px = base.width / width;
        const [ox, oy] = toScreen(0, 0);
        drawBase(bctx, map, {
          k: cam.k * px,
          ox: ox * px,
          oy: oy * px,
          roads: live.current.view !== "mantar",
        });
      }

      function drawLabels() {
        const px = label.width / width;
        lctx.setTransform(px, 0, 0, px, 0, 0);
        lctx.clearRect(0, 0, width, height);
        if (live.current.chromeHidden) return;

        for (const f of foods) {
          const [x, y] = toScreen(f.x, f.y);
          lctx.strokeStyle = "rgba(255, 244, 214, 0.9)";
          lctx.lineWidth = 1.5;
          lctx.beginPath();
          lctx.arc(x, y, 6, 0, Math.PI * 2);
          lctx.stroke();
        }
        if (!live.current.labels) return;

        lctx.font = `500 12px ${font}`;
        lctx.textBaseline = "middle";
        lctx.lineJoin = "round";
        // Merkezde sekiz mahalle birkac yuz metreye sikisiyor; sigmayan ad
        // yazilmiyor, yaklasinca ortaya cikiyor.
        const taken = [];
        for (const p of map.places) {
          const [x, y] = toScreen(p.x, p.y);
          if (x < -80 || y < -20 || x > width + 20 || y > height + 20) continue;
          lctx.fillStyle = "#07080b";
          lctx.beginPath();
          lctx.arc(x, y, 4.5, 0, Math.PI * 2);
          lctx.fill();
          lctx.fillStyle = "#fff4d6";
          lctx.beginPath();
          lctx.arc(x, y, 2.6, 0, Math.PI * 2);
          lctx.fill();
          const w = lctx.measureText(p.name).width;
          const box = [x - 6, y - 9, x + 10 + w, y + 9];
          if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
          taken.push(box);
          lctx.strokeStyle = "rgba(7, 8, 11, 0.85)";
          lctx.lineWidth = 4;
          lctx.strokeText(p.name, x + 9, y);
          lctx.fillStyle = "#fff4d6";
          lctx.fillText(p.name, x + 9, y);
        }
      }

      function sync() {
        const s = live.current.settings;
        sim.setPull(...toPull(s));
        sim.setAgents(toAgents(s, sim.maxAgents) * quality);
        dirty = true;
        labelsDirty = true;
      }

      // --- Dongu ---
      // Adim sayisi zamana bagli: 144 Hz ekranda da saniyede 60 adim.
      // Kareler yetismiyorsa once ajan sayisi iniyor.
      let quality = 1;
      let raf = 0;
      let prev = 0;
      let owed = 0;
      let acc = 0;
      let count = 0;
      function frame(now) {
        const dt = prev ? Math.min(0.1, (now - prev) / 1000) : 0;
        prev = now;
        if (!live.current.paused) {
          owed = Math.min(2, owed + dt * STEPS_PER_SECOND);
          while (owed >= 1) {
            sim.step();
            owed -= 1;
          }
          acc += dt;
          if (++count === 90) {
            if (acc / count > 0.026 && quality > 0.25) {
              quality = Math.max(0.25, quality * 0.7);
              sync();
            }
            acc = 0;
            count = 0;
          }
        }
        if (dirty) {
          drawBaseLayer();
          dirty = false;
        }
        if (labelsDirty) {
          drawLabels();
          labelsDirty = false;
        }
        const [x, y] = toWorld(0, 0);
        sim.render({ x, y, w: width / cam.k, h: height / cam.k }, live.current.view !== "yollar");
        raf = requestAnimationFrame(frame);
      }

      function restart() {
        foods = [];
        sim.reset();
        labelsDirty = true;
        if (reduceMotion.matches) {
          for (let i = 0; i < STILL_STEPS; i++) sim.step();
          setPaused(true);
        }
      }

      function zoomAt(sx, sy, factor) {
        const [wx, wy] = toWorld(sx, sy);
        cam.k *= factor;
        clampCam();
        cam.x = wx - (sx - width / 2) / cam.k;
        cam.y = wy - (sy - height / 2) / cam.k;
        clampCam();
      }

      // --- Isaretci: surukle kaydirir, iki parmak yakinlastirir, tik yem birakir ---
      const pointers = new Map();
      let moved = 0;
      let pinch = null;
      const local = (e) => {
        const r = stage.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      function pair() {
        const [a, b] = [...pointers.values()];
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
      }
      function onDown(e) {
        if (e.button !== 0) return;
        stage.setPointerCapture?.(e.pointerId);
        pointers.set(e.pointerId, local(e));
        if (pointers.size === 1) moved = 0;
        pinch = pointers.size === 2 ? pair() : null;
      }
      function onMove(e) {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const n = local(e);
        moved += Math.hypot(n.x - p.x, n.y - p.y);
        pointers.set(e.pointerId, n);
        if (pointers.size === 1) {
          if (moved < 5) return;
          cam.x -= (n.x - p.x) / cam.k;
          cam.y -= (n.y - p.y) / cam.k;
          clampCam();
        } else if (pointers.size === 2 && pinch) {
          const m = pair();
          cam.x -= (m.x - pinch.x) / cam.k;
          cam.y -= (m.y - pinch.y) / cam.k;
          zoomAt(m.x, m.y, pinch.d > 0 ? m.d / pinch.d : 1);
          moved = 99;
          pinch = m;
        }
      }
      function onUp(e) {
        const p = pointers.get(e.pointerId);
        pointers.delete(e.pointerId);
        pinch = pointers.size === 2 ? pair() : null;
        if (!p || e.type !== "pointerup" || pointers.size || moved >= 5) return;
        const [x, y] = toWorld(p.x, p.y);
        if (x < 0 || y < 0 || x > map.width || y > map.height || foods.length >= MAX_FOOD) return;
        foods.push({ x, y });
        sim.addFood(x, y);
        labelsDirty = true;
      }
      // Attractors ile ayni tekerlek olcegi: kaydirma miktariyla orantili.
      function onWheel(e) {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1;
        const lim = e.ctrlKey ? 20 : 150;
        const d = clamp(e.deltaY * unit, -lim, lim);
        const p = local(e);
        zoomAt(p.x, p.y, Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0016)));
      }
      let lost = false;
      function onLost(e) {
        e.preventDefault();
        lost = true;
        cancelAnimationFrame(raf);
      }
      const onRestored = () => setCtxGen((g) => g + 1);

      stage.addEventListener("pointerdown", onDown);
      stage.addEventListener("pointermove", onMove);
      stage.addEventListener("pointerup", onUp);
      stage.addEventListener("pointercancel", onUp);
      stage.addEventListener("wheel", onWheel, { passive: false });
      slime.addEventListener("webglcontextlost", onLost);
      slime.addEventListener("webglcontextrestored", onRestored);
      const ro = new ResizeObserver(resize);
      ro.observe(stage);

      resize();
      apiRef.current = { sync, restart };
      sync();
      restart();
      setStatus("ready");
      raf = requestAnimationFrame(frame);

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        apiRef.current = null;
        stage.removeEventListener("pointerdown", onDown);
        stage.removeEventListener("pointermove", onMove);
        stage.removeEventListener("pointerup", onUp);
        stage.removeEventListener("pointercancel", onUp);
        stage.removeEventListener("wheel", onWheel);
        slime.removeEventListener("webglcontextlost", onLost);
        slime.removeEventListener("webglcontextrestored", onRestored);
        if (!lost) sim.dispose();
      };
    }

    return () => {
      ctrl.abort();
      stop?.();
    };
  }, [webgl2, ctxGen]);

  const restart = useCallback(() => {
    setPaused(false);
    apiRef.current?.restart();
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.key !== " ") return;
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(e.target?.tagName ?? "")) return;
      e.preventDefault();
      setPaused((v) => !v);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const set = (key) => (value) => setSettings((s) => ({ ...s, [key]: value }));

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#07080b]">
      <div
        ref={stageRef}
        role="img"
        aria-label="Kırklareli haritasında yayılan cıvık mantar simülasyonu"
        className="absolute inset-0 touch-none select-none cursor-crosshair"
      >
        <canvas ref={baseRef} className="absolute inset-0 h-full w-full" />
        <canvas ref={slimeRef} className="absolute inset-0 h-full w-full" />
        <canvas ref={labelRef} className="absolute inset-0 h-full w-full" />
      </div>

      {/* data-chrome: sunucuda da ciziliyor, sayfanin markdown'ina girmesin. */}
      {status === "loading" && !unsupported && (
        <div data-chrome className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center text-[12px] text-white/55">
          Hazırlanıyor...
        </div>
      )}
      {unsupported && (
        <div className="absolute inset-0 z-30 flex items-center justify-center px-6 text-center text-sm text-white/70">
          Tarayıcın bu deneyi çalıştıramıyor. Başka bir tarayıcıda ya da cihazda dene.
        </div>
      )}
      {status === "error" && !unsupported && (
        <div className="absolute inset-0 z-30 flex items-center justify-center px-6 text-center text-sm text-white/70">
          Harita yüklenemedi. Sayfayı yenileyip tekrar dene.
        </div>
      )}

      {status === "ready" && !unsupported && (
        <>
          <div className="pointer-events-none fixed bottom-4 left-4 z-30 flex flex-col items-start gap-2">
            <div data-chrome className="px-1 text-[12px] text-white/60 [text-shadow:0_0_6px_#07080b]">
              <span className="pointer-coarse:hidden">Tıklayarak yem bırak, sürükleyerek gez, tekerlekle yakınlaş.</span>
              <span className="hidden pointer-coarse:inline">Dokunarak yem bırak, sürükleyerek gez.</span>
            </div>
            <div className="pointer-events-auto">
              <LabOptionBar tone="ink" options={VIEW_OPTIONS} active={view} onSelect={setView} />
            </div>
          </div>

          <div
            data-chrome
            className="pointer-events-none fixed right-4 bottom-4 z-30 flex w-[232px] flex-col items-end gap-2 max-md:bottom-[84px]"
          >
            {open && (
              <div className="pointer-events-auto w-full rounded border border-white/10 bg-[#0b0d12]/85 p-3.5 backdrop-blur-md">
                <Slider label="Mantar yoğunluğu" value={settings.density} onChange={set("density")} />
                <Slider label="Mahallelerin çekimi" value={settings.places} onChange={set("places")} />
                <Slider label="Binaların çekimi" value={settings.buildings} onChange={set("buildings")} />
                <label className="mt-3 flex cursor-pointer items-center justify-between text-[12px] text-white/70">
                  Mahalle adları
                  <input
                    type="checkbox"
                    checked={labels}
                    onChange={(e) => setLabels(e.target.checked)}
                    className="size-3.5 cursor-pointer accent-[#f2ae10]"
                  />
                </label>
                <p className="mt-3 border-t border-white/10 pt-3 text-[11px] leading-[1.5] text-white/50">
                  {buildingCount.toLocaleString("tr-TR")} bina, dereler ve yollar OpenStreetMap&apos;ten. © OpenStreetMap
                  katkıcıları.
                </p>
              </div>
            )}
            <div className="pointer-events-auto flex gap-1 rounded border border-white/10 bg-[#0b0d12]/75 p-1 text-[12px] backdrop-blur-md">
              <BarButton onClick={() => setPaused((v) => !v)}>{paused ? "Devam et" : "Durdur"}</BarButton>
              <BarButton onClick={restart}>Baştan</BarButton>
              <BarButton onClick={() => setOpen((v) => !v)} expanded={open}>
                Ayarlar
              </BarButton>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function BarButton({ onClick, expanded, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className={`rounded px-2 py-1 transition ${
        expanded ? "bg-white/20 text-white" : "text-white/65 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function Slider({ label, value, onChange }) {
  return (
    <label className="mb-3 block text-[12px] text-white/70">
      <span className="flex justify-between">
        {label}
        <span className="tabular-nums text-white/50">{value}</span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1.5 block w-full cursor-pointer accent-[#f2ae10]"
      />
    </label>
  );
}
