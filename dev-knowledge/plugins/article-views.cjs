const { readFileSync } = require("node:fs");

// Docusaurus が MDX に変換する前に、同名の HTML を DocItem から参照できるようにする。
// 元の .md は変更しないため、JSON API と GitHub 上の原文には影響しない。
module.exports = function articleViews(source) {
  const path = this.resourcePath.replace(/\.md$/, ".html");
  let html;
  try {
    html = readFileSync(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    this.addMissingDependency(path);
    return source;
  }

  this.addDependency(path);
  // 単独で開いたときの読み幅は維持し、サイト内では本文と図を右ペインいっぱいに広げる。
  html = html.replace(/<\/head>/i, `<style>
  body > main {
    max-width: none;
    padding-inline: clamp(1rem, 2.5vw, 1.5rem);
    padding-top: clamp(1rem, 2.5vw, 1.5rem);
  }
</style></head>`);
  const header = source.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0] ?? "";
  const body = source.slice(header.length);
  return `${header}
import { MarkdownSource } from "@site/src/components/ArticleViews";

export const articleHtml = ${JSON.stringify(html)};

<MarkdownSource markdown={${JSON.stringify(source)}} />

${body}
`;
};
