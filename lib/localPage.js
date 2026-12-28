// Sayfayi kendi sunucumuzdan cekiyoruz. Public adres uzerinden gitmek
// Cloudflare'a cikip geri donmek demek: gereksiz bir tur, ustelik proxy'nin
// kendi markdown cevirisi acilirsa dongu riski var.
const LOCAL_ORIGIN = `http://127.0.0.1:${process.env.PORT ?? 3000}`;

export function fetchLocalPage(path, options) {
  return fetch(`${LOCAL_ORIGIN}${path}`, {
    headers: { Accept: "text/html" },
    cache: "no-store",
    ...options,
  });
}
