import { SEARCH_URL } from "lib/agentSearch";
import { getExperiments } from "lib/experiments";
import { PERSON, SITE_URL } from "lib/identity";
import { SITE_DESCRIPTION, SITE_NAME } from "lib/metadata";
import { getAllPosts } from "lib/posts";

export const dynamic = "force-static";

const link = (title, url, description) =>
  `- [${title}](${url})${description ? `: ${description}` : ""}`;

// Dil modelleri icin sitenin kisa ozeti (llmstxt.org). Yazilar ve deneyler
// kendi kayitlarindan geliyor, yeni eklenen burada da gorunuyor.
export function GET() {
  const body = [
    `# ${SITE_NAME}`,
    `> ${SITE_DESCRIPTION}`,
    "Kişisel site: blog yazıları, tarayıcıda çalışan deneyler ve ücretsiz bir eğitim programı. İçerik Türkçe. Sayfalar `Accept: text/markdown` başlığıyla istendiğinde markdown olarak döner.",
    "## Sayfalar",
    [
      link("Anasayfa", `${SITE_URL}/`, "Kısa tanıtım, son yazı ve son deney"),
      link("Blog", `${SITE_URL}/blog/`, "Yazılım, ürün ve süreç üzerine notlar"),
      link("Lab", `${SITE_URL}/lab/`, "Deneyler, prototipler ve oyunlar"),
      link(
        "Zero to Hero",
        `${SITE_URL}/zero-to-hero/`,
        "Tamamlanmış ücretsiz FrontEnd eğitim programının ders haritası",
      ),
      link("Site içi arama", SEARCH_URL, "`?q=` ile arama, sonuçlar markdown"),
    ].join("\n"),
    "## Blog yazıları",
    getAllPosts()
      .map((post) => link(post.title, `${SITE_URL}/blog/${post.slug}/`, post.summary))
      .join("\n"),
    "## Deneyler",
    getExperiments()
      .map((exp) => link(exp.title, `${SITE_URL}/lab/${exp.slug}/`, exp.description))
      .join("\n"),
    "## Projeler",
    [
      link(PERSON.worksFor.name, PERSON.worksFor.url, "Web ve özel yazılım geliştiren şirket"),
      link(
        "Yerlimi.net",
        "https://yerlimi.net",
        "Markaların menşeini ve yerli alternatiflerini gösteren site",
      ),
    ].join("\n"),
    "## Sosyal medya",
    PERSON.sameAs
      .map((url) => link(url.replace(/^https:\/\/(www\.)?|\/$/g, ""), url))
      .join("\n"),
  ].join("\n\n");

  return new Response(`${body}\n`, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
