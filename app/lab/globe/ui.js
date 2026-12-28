// Globe arayuzunun ortak parcalari. Arayuz iki temada da siyah, beyaz ve gri;
// renk yalniz veride (mavi, karsilastirmada kirmizi). Degerler globals.css'teki
// .globe-viz'de.
//
// Iki katman var. Sahneyle ayni duzlemde duran bolumler (zaman, liste) zemin
// renginde bir tul: bos zeminde gorunmuyor, altina harita girince yaziyi
// koruyor. Uzerine acilanlar (sehir paneli, kart, arama sonuclari) ince bir
// kenar ve yumusak bir golgeyle ayriliyor.
// Kose yaricapi kullanan yerde: panel 2xl, kart xl, arama kutusu tam yuvarlak.
export const VEIL = "bg-bg/80 backdrop-blur-md";
export const RAISED = "border border-(--g-edge) bg-(--g-raised)/95 backdrop-blur-xl shadow-(--g-shadow)";

// Grafik serileri: birincil secili sehir, ikincil karsilastirilan.
export const SERIES = ["var(--g-s1)", "var(--g-s2)"];

export const KBD =
  "rounded border border-line bg-surface px-1 py-0.5 text-[10px] leading-none text-faint";
