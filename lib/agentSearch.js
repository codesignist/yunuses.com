import { SITE_URL } from "lib/identity";

// Site ici aramayi ajanlara duyuran alanlar (Search for Agents). HTML'de
// <meta name="agent:...">, markdown yanitinda ayni degerlerle on bilgi blogu.
// {query} ajanin dolduracagi yer tutucu, oldugu gibi kalmali.
export const SEARCH_URL = `${SITE_URL}/.well-known/search`;

const AGENT = {
  instructions:
    "Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown. The site is in Turkish, so Turkish queries work best.",
  endpoint: `${SEARCH_URL}?q={query}`,
  method: "GET",
  documentation: "https://developers.cloudflare.com/ai-search/how-to/search-for-agents/",
};

export const agentMeta = Object.fromEntries(
  Object.entries(AGENT).map(([key, value]) => [`agent:${key}`, value]),
);

// JSON'un tirnakli metni YAML'da da gecerli; kacis icin ayri kural gerekmiyor.
export const agentFrontMatter = [
  "---",
  "agent:",
  ...Object.entries(AGENT).map(([key, value]) => `  ${key}: ${JSON.stringify(value)}`),
  "---",
  "",
  "",
].join("\n");
