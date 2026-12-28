"use client";

import { useStoredValue, writeStored } from "lib/browserStore";
import TimeChart from "./TimeChart";
import { monthLabel, num, pct, tl } from "./format";
import { Legend, NumberField } from "./parts";
import { rentPaid } from "./unit";

const STORE = "konut:hesap:v1";
const COLOR = "var(--k-s1)";
const EMPTY = { price: null, rent: null, rentGrowth: null, rentRenewIn: null };
const roundTo = (v, step) => Math.round(v / step) * step;

// Varsayilanlar verinin kendisinden geliyor; kullanici degistirmedikce
// bolge degisince fiyat ve kira da bolgenin ortalamasina gecer.
function defaultsFor(view, common) {
  return {
    price: roundTo(view.unit.unitPrice[1] * 100, 50000),
    rent: roundTo(view.unit.unitRent[1] * 100, 500),
    rentGrowth: Math.round(common.inflation.value * 100),
    rentRenewIn: 6,
  };
}

// Yalniz bilinen alanlar aliniyor: kayitta eski surumun faiz girdileri
// kalmis olabilir, ilk degisiklikte siliniyorlar.
function parseSaved(raw) {
  try {
    const v = JSON.parse(raw || "null");
    return Object.fromEntries(Object.keys(EMPTY).map((k) => [k, Number.isFinite(v?.[k]) ? v[k] : null]));
  } catch {
    return EMPTY;
  }
}

// Kullanicinin kendi fiyatina ve kirasina uygulanan endeks tahmini.
export default function Outlook({ view, common }) {
  const defaults = defaultsFor(view, common);

  // Girdiler yalnizca bu tarayicida (localStorage); sunucuda ve
  // hydration'da varsayilanlar.
  const inputs = parseSaved(useStoredValue(STORE));
  const set = (k) => (val) => writeStored(STORE, JSON.stringify({ ...inputs, [k]: val }));
  const v = (k) => inputs[k] ?? defaults[k];

  const price = v("price");
  const qi = (q) => common.quantiles.indexOf(q);
  const rows = view.forecast.steps.map((s) => ({
    h: s.h,
    month: s.month,
    mid: price * s.nominal[qi(0.5)],
    low: price * s.nominal[qi(0.1)],
    high: price * s.nominal[qi(0.9)],
    real: price * s.real[qi(0.5)],
    rent: rentPaid({ rent: v("rent"), growth: v("rentGrowth") / 100, renewIn: v("rentRenewIn"), months: s.h }),
  }));
  const r12 = rows[11];
  const realChange = price > 0 ? r12.real / price - 1 : 0;

  const start = view.forecast.start;
  const series = [
    { id: "mid", label: "Tahmin (orta)", color: COLOR, points: [[start, price], ...rows.map((r) => [r.month, Math.round(r.mid)])] },
  ];
  const bands = [
    {
      id: "b80",
      label: "%80 aralık",
      color: COLOR,
      opacity: 0.14,
      points: [[start, price, price], ...rows.map((r) => [r.month, Math.round(r.low), Math.round(r.high)])],
    },
  ];

  return (
    <div>
      <div className="rounded-2xl border border-line p-6 max-md:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="text-meta text-faint">Bu evin 12 ay sonraki fiyatı</div>
          <div className="text-meta text-faint">
            {view.label === view.place ? view.place : `${view.place}, ${view.label} endeksi`}
          </div>
        </div>
        <div className="mt-2 text-2xl font-semibold tracking-tight text-fg tabular-nums">{tl(r12.mid, true)}</div>
        <p className="mt-3 max-w-reading text-body text-prose">
          Orta tahmin bu. %80 olasılıkla{" "}
          <strong className="font-semibold text-fg">{tl(r12.low, true)}</strong> ile{" "}
          <strong className="font-semibold text-fg">{tl(r12.high, true)}</strong> arasında kalıyor.
        </p>
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 max-md:grid-cols-1 max-md:gap-3">
          <div>
            <dt className="text-meta text-faint">Bugünün parasıyla</dt>
            <dd className="mt-0.5 text-ui text-fg tabular-nums">{tl(r12.real, true)}</dd>
            <dd className="text-label text-faint">enflasyondan arındırılmış değişim {pct(realChange, 1, true)}</dd>
          </div>
          <div>
            <dt className="text-meta text-faint">12 ayda ödenen kira</dt>
            <dd className="mt-0.5 text-ui text-fg tabular-nums">{tl(r12.rent, true)}</dd>
            <dd className="text-label text-faint">kira artışı dahil toplam</dd>
          </div>
        </dl>
      </div>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-10 max-lg:grid-cols-1">
        <form className="space-y-5" onSubmit={(e) => e.preventDefault()} aria-label="Hesap girdileri">
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <NumberField
              id="k-price"
              label="Evin bugünkü fiyatı"
              value={price}
              onChange={set("price")}
              suffix="TL"
              min={0}
              hint={inputs.price == null ? `${view.unitPlace} ortalamasıyla 100 m²` : undefined}
            />
            <NumberField
              id="k-rent"
              label="Aylık kira"
              value={v("rent")}
              onChange={set("rent")}
              suffix="TL"
              min={0}
              hint={inputs.rent == null ? `${view.unitPlace} ortalamasıyla 100 m²` : undefined}
            />
            <NumberField
              id="k-rentg"
              label="Yıllık kira artışı"
              value={v("rentGrowth")}
              onChange={set("rentGrowth")}
              suffix="%"
              decimals={1}
              min={0}
              hint={inputs.rentGrowth == null ? "Bugünkü yıllık enflasyon" : undefined}
            />
            <NumberField
              id="k-renew"
              label="Kira artışına kalan"
              value={v("rentRenewIn")}
              onChange={set("rentRenewIn")}
              suffix="ay"
              min={1}
              max={12}
            />
          </div>
          <button
            type="button"
            onClick={() => writeStored(STORE, null)}
            className="text-meta text-faint underline decoration-line underline-offset-4 hover:text-fg"
          >
            Tümünü varsayılana döndür
          </button>
        </form>

        <div className="min-w-0">
          <div className="text-ui text-fg">Evin fiyatı, önümüzdeki 24 ay</div>
          <div className="mt-3">
            <Legend
              items={[
                { label: "Tahmin (orta)", color: COLOR },
                { label: "%80 olasılık aralığı", color: COLOR, kind: "band", opacity: 0.22 },
              ]}
            />
          </div>
          <div className="mt-2">
            <TimeChart
              series={series}
              bands={bands}
              height={260}
              yFormat={compactTl}
              valueFormat={(x) => tl(x, true)}
              ariaLabel="Evin fiyatı için 24 aylık tahmin"
            />
          </div>
          <table className="mt-6 w-full text-meta tabular-nums">
            <caption className="sr-only">Aylara göre fiyat tahmini ve ödenen kira</caption>
            <thead className="text-faint">
              <tr className="border-b border-line text-left">
                <th className="py-2 font-normal">Ay</th>
                <th className="py-2 text-right font-normal">Fiyat</th>
                <th className="py-2 text-right font-normal max-sm:hidden">Bugünün parasıyla</th>
                <th className="py-2 text-right font-normal">Toplam kira</th>
              </tr>
            </thead>
            <tbody className="text-muted">
              {[3, 6, 12, 18, 24].map((h) => {
                const r = rows[h - 1];
                return (
                  <tr key={h} className="border-b border-line-soft">
                    <td className="py-2 text-fg">{monthLabel(r.month)}</td>
                    <td className="py-2 text-right text-fg">{tl(r.mid, true)}</td>
                    <td className="py-2 text-right max-sm:hidden">{tl(r.real, true)}</td>
                    <td className="py-2 text-right">{tl(r.rent, true)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function compactTl(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return `${num(v / 1e6, a >= 1e7 ? 0 : 1)} mn`;
  if (a >= 1e3) return `${num(v / 1e3, 0)} bin`;
  return num(v, 0);
}
