import { SITE_URL } from "lib/identity";
import { SITE_NAME } from "lib/metadata";

export const dynamic = "force-static";

const description =
  "Search Yunus Eş's personal site (blog posts and browser experiments, in Turkish) and read its pages as Markdown.";

// ARD manifesti (agenticresourcediscovery.org): sitenin ajanlara sundugu
// kaynaklar. Yalnizca gercekten calisan sey yaziliyor; MCP ya da A2A sunucusu
// yok, site ici arama var.
const catalog = {
  specVersion: "0.9",
  host: { displayName: SITE_NAME, documentationUrl: `${SITE_URL}/llms.txt` },
  entries: [
    {
      identifier: "urn:air:yunuses.com:site-search:skill",
      displayName: "yunuses.com site search",
      type: "application/agent-skills+md",
      url: `${SITE_URL}/.well-known/agent-skills/yunuses-com-search/SKILL.md`,
      description,
      representativeQueries: [
        "Yunus Eş kimdir, hangi projeleri geliştirdi?",
        "Yunus Eş'in yapay zeka üzerine yazıları",
        "Türkiye'de konut fiyatlarının enflasyona göre seyrini gösteren deney",
      ],
      tags: ["blog", "lab", "Türkçe"],
    },
  ],
};

export function GET() {
  return new Response(JSON.stringify(catalog, null, 2), {
    headers: {
      "Content-Type": "application/ai-catalog+json",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
