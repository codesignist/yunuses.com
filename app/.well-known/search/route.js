import sitemap from "app/sitemap";
import { readPage } from "lib/agentMarkdown";
import { SEARCH_URL } from "lib/agentSearch";
import { fetchLocalPage } from "lib/localPage";
import { SITE_NAME } from "lib/metadata";
import { buildIndex, renderResults } from "lib/siteSearch";

export const dynamic = "force-dynamic";

// Dizin sitemap'teki sayfalarin kendi HTML'inden kuruluyor; yeni yazi ya da
// deney ayrica eklenmiyor. Icerik dagitimla degisiyor (surec yeniden basliyor),
// calisirken yenilenen tek sayfa Konut: onun araligi 12 saat.
const MAX_AGE = 12 * 60 * 60 * 1000;
const RETRY_AFTER = 60 * 1000;
const PAGE_TIMEOUT = 10_000;
const MAX_QUERY = 500;

async function loadPage(url) {
  const response = await fetchLocalPage(new URL(url).pathname, {
    signal: AbortSignal.timeout(PAGE_TIMEOUT),
  });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const { title, description, markdown } = readPage(await response.text());
  return { url, title: title.replace(` · ${SITE_NAME}`, ""), description, markdown };
}

async function createIndex() {
  const loaded = await Promise.allSettled(sitemap().map(({ url }) => loadPage(url)));
  const pages = loaded.filter((r) => r.status === "fulfilled").map((r) => r.value);
  const failed = loaded.filter((r) => r.status === "rejected");
  for (const { reason } of failed) console.error("[arama] sayfa alinamadi:", reason.message);
  if (!pages.length) throw new Error("hicbir sayfa alinamadi");
  // Eksik dizin yine de is goruyor ama 12 saat oyle kalmasin.
  return { index: buildIndex(pages), expires: Date.now() + (failed.length ? RETRY_AFTER : MAX_AGE) };
}

let current = null;
let pending = null;

// Suresi dolan dizin, yenisi hazirlanirken cevap vermeye devam ediyor.
async function getIndex() {
  if (current && Date.now() < current.expires) return current.index;
  pending ??= createIndex()
    .then((next) => (current = next))
    .finally(() => (pending = null));
  if (current) {
    pending.catch((err) => console.error("[arama] dizin yenilenemedi:", err.message));
    return current.index;
  }
  return (await pending).index;
}

const usage = `# Site search

Send keywords or a question in \`q\` and get the most relevant passages from this site as Markdown. The site is in Turkish, so Turkish queries work best.

\`\`\`sh
curl --get "${SEARCH_URL}" --data-urlencode "q=konut fiyatları"
\`\`\`

Each match is a \`## <page>: <section> (score: <0-1>)\` block with its source URL. Queries are limited to ${MAX_QUERY} characters.
`;

function markdown(body, { status = 200, headers } = {}) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      // Arama sonucu sayfasi arama motorunda sayfa olarak listelenmesin.
      "X-Robots-Tag": "noindex",
      ...headers,
    },
  });
}

// Accept-Query basligi bilerek yok: HTTP QUERY metodunun desteklendigini
// soyluyor, Next ise route handler'da o metodu calistirmiyor.
export async function GET(request) {
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY);
  if (!query) return markdown(usage);

  try {
    return markdown(renderResults(await getIndex(), query));
  } catch (err) {
    console.error("[arama] dizin kurulamadi:", err.message);
    return markdown("# Search unavailable\n\nThe index could not be built. Try again shortly.\n", {
      status: 503,
      headers: { "Retry-After": "60", "Cache-Control": "no-store" },
    });
  }
}
