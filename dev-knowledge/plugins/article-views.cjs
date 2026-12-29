const { readFileSync } = require("node:fs");

// Docusaurus が MDX に変換する前に、同じ場所にHTML 版がある記事だけを包む。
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
  const header = source.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0] ?? "";
  const body = source.slice(header.length);
  return `${header}
import ArticleViews from "@site/src/components/ArticleViews";

<ArticleViews html={${JSON.stringify(html)}} markdown={${JSON.stringify(source)}}>

${body}

</ArticleViews>
`;
};
