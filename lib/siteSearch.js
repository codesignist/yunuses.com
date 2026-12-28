import { remark } from "remark";
import remarkGfm from "remark-gfm";

// Bellekte kucuk bir metin aramasi (BM25). Site birkac on bolumden ibaret;
// dis servis ya da arama kutuphanesi getirmeye degmiyor. Bu dosya yalniz metin
// aliyor, sayfalari nereden buldugunu bilmiyor.

const K1 = 1.2;
const B = 0.75;
// Sayfa basligi en cok giris bolumunde sayiliyor: sayfanin adiyla arayan once
// onu gorsun, altindaki kisa bir kart degil.
const WEIGHT = { intro: 3, title: 1, heading: 2, body: 1 };

const MAX_TERMS = 32;
const MAX_RESULTS = 8;
// Uzun bir yazi tek basina butun listeyi doldurmasin.
const MAX_PER_PAGE = 3;
// En iyi sonucun bu oraninin altinda kalanlar cogunlukla tesaduf.
const MIN_RELATIVE_SCORE = 0.2;
const MAX_EXCERPT = 1200;

// Soru cumlesiyle arandiginda konuyu tasimayan kelimeler, sadelestirilmis
// halleriyle.
const STOP_WORDS = new Set(
  (
    "acaba ama bana bir bu da daha de diye gibi hakkinda hangi icin ile kac ki kim mi mu nasil ne neden nedir nerede o olan sen su var ve veya ya " +
    "a about an and are at by can do does for from how i in is it me my of on or s t that the this to was what when where which who why with you your"
  ).split(" "),
);

// "Kirası", "KIRASI" ve "kirasi" ayni kelime sayilsin. Kesme isaretinden
// sonrasi ek ("TCMB'nin"), aramaya katilmiyor.
export function tokenize(text) {
  const plain = text
    .toLocaleLowerCase("tr")
    .replaceAll("ı", "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/['’]\p{L}+/gu, " ");
  return plain.match(/[\p{L}\p{N}]+/gu) ?? [];
}

function sharedPrefix(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
}

// Turkce'de ekler sona geliyor: "fiyat", "fiyatlar" ve "fiyatini" ortak bir
// baslangic paylasiyor. Govde bulucu yerine bu ortakliga bakiyoruz; ayni kelime
// her zaman agir basiyor.
function similarity(query, term) {
  if (query === term) return 1;
  if (query.length < 4) {
    return term.startsWith(query) && term.length <= query.length + 3 ? 0.3 : 0;
  }
  const shared = sharedPrefix(query, term);
  return shared >= 4 && shared >= Math.min(query.length, term.length) - 2 ? 0.5 : 0;
}

function textOf(node) {
  return node.value ?? node.alt ?? (node.children ?? []).map(textOf).join("");
}

// Markdown'i basliklarindan boluyor. Ilk basliktan oncesi yalnizca geri donus
// baglantisi ve sus oldugu icin atiliyor.
function splitSections(markdown) {
  const nodes = remark().use(remarkGfm).parse(markdown).children;
  const starts = nodes.flatMap((node, i) => (node.type === "heading" ? [i] : []));
  return starts.map((start, i) => {
    const body = nodes.slice(start + 1, starts[i + 1]);
    const text = body.length
      ? markdown.slice(body[0].position.start.offset, body.at(-1).position.end.offset)
      : "";
    return {
      heading: textOf(nodes[start]).replace(/\s+/g, " ").trim(),
      // Aciklamasiz gorselin (kapak) ajana soyledigi bir sey yok.
      text: text.replace(/\[!\[\]\([^)]*\)\]\([^)]*\)|!\[\]\([^)]*\)/g, "").trim(),
      plain: body.map(textOf).join(" "),
    };
  });
}

// pages: [{ url, title, description, markdown }]
export function buildIndex(pages) {
  const sections = [];
  const postings = new Map(); // kelime -> Map(bolum sirasi -> agirlikli sayi)

  const add = (id, tokens, weight) => {
    for (const token of tokens) {
      if (!postings.has(token)) postings.set(token, new Map());
      const counts = postings.get(token);
      counts.set(id, (counts.get(id) ?? 0) + weight);
    }
  };

  for (const { url, title, description, markdown } of pages) {
    splitSections(markdown).forEach(({ heading, text, plain }, order) => {
      // Baslik altinda metin yoksa (yalniz kapak) gosterecek bir sey de yok.
      if (!text) return;
      const id = sections.length;
      const body = tokenize(plain);
      // Aciklama ilk bolumde sayiliyor: sayfanin ne oldugunu soyluyor.
      if (order === 0) body.push(...tokenize(description));
      sections.push({ url, title, heading: order === 0 ? "" : heading, text, length: body.length });
      add(id, tokenize(title), order === 0 ? WEIGHT.intro : WEIGHT.title);
      add(id, tokenize(heading), WEIGHT.heading);
      add(id, body, WEIGHT.body);
    });
  }

  const averageLength = sections.reduce((sum, s) => sum + s.length, 0) / (sections.length || 1);
  return { pages, sections, postings, averageLength };
}

function matches({ postings }, term) {
  const counts = new Map();
  for (const [token, found] of postings) {
    const weight = similarity(term, token);
    if (!weight) continue;
    for (const [id, count] of found) counts.set(id, (counts.get(id) ?? 0) + count * weight);
  }
  return counts;
}

export function search(index, query) {
  const { sections, averageLength } = index;
  const terms = [...new Set(tokenize(query))].filter((t) => !STOP_WORDS.has(t)).slice(0, MAX_TERMS);
  const scores = new Map();

  for (const term of terms) {
    const counts = matches(index, term);
    const idf = Math.log(1 + (sections.length - counts.size + 0.5) / (counts.size + 0.5));
    for (const [id, count] of counts) {
      const norm = K1 * (1 - B + (B * sections[id].length) / averageLength);
      const entry = scores.get(id) ?? { score: 0, hits: 0 };
      entry.score += (idf * count * (K1 + 1)) / (count + norm);
      entry.hits += 1;
      scores.set(id, entry);
    }
  }

  // Aranan kelimelerin cogunu birden tasiyan bolum, birini cok tekrarlayandan
  // once gelsin.
  const ranked = [...scores]
    .map(([id, { score, hits }]) => ({ ...sections[id], score: (score * hits) / terms.length }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0]?.score;
  const perPage = new Map();
  return ranked
    .map((r) => ({ ...r, score: r.score / best }))
    .filter((r) => {
      const seen = perPage.get(r.url) ?? 0;
      perPage.set(r.url, seen + 1);
      return r.score >= MIN_RELATIVE_SCORE && seen < MAX_PER_PAGE;
    })
    .slice(0, MAX_RESULTS);
}

// Paragraf sinirinda kesiyor; ilk paragraf tek basina uzunsa ortasindan.
function excerpt(text) {
  if (text.length <= MAX_EXCERPT) return text;
  const end = text.lastIndexOf("\n\n", MAX_EXCERPT);
  return `${text.slice(0, end > 0 ? end : MAX_EXCERPT).trimEnd()}\n\n[...]`;
}

// Aranan metin yanitta tekrarlanmiyor: baskasinin hazirladigi bir baglanti,
// kendi cumlelerini ajana bu sitenin icerigi gibi okutabilirdi.
export function renderResults(index, query) {
  const results = search(index, query);
  const body = results.length
    ? results.map(({ url, title, heading, text, score }) =>
        [
          `## ${heading ? `${title}: ${heading}` : title} (score: ${score.toFixed(3)})`,
          `Source: ${url}`,
          excerpt(text),
        ].join("\n\n"),
      )
    : [
        "No results found. The site is in Turkish; try Turkish keywords, or open one of its pages:",
        index.pages
          .map(({ url, title, description }) => `- [${title}](${url})${description ? `: ${description}` : ""}`)
          .join("\n"),
      ];
  return `${["# Search results", body.join(results.length ? "\n\n---\n\n" : "\n\n")].join("\n\n")}\n`;
}
