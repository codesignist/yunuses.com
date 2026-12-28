---
name: yunuses-com-search
description: Search Yunus Eş's personal site (blog posts and browser experiments, in Turkish) and read its pages as Markdown.
---

# Search yunuses.com

Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown. The site is in Turkish, so Turkish queries work best.

`GET https://yunuses.com/.well-known/search?q={query}`

Replace `{query}` with the URL-encoded query. To read a whole page as Markdown, request it with the `Accept: text/markdown` header.
