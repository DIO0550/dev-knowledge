import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import articleViews from "../plugins/article-views.cjs";

function page(article) {
  return readFileSync(`build/docs/testing/${article}/index.html`, "utf8");
}

test("同名の HTML 版がある記事では、最初から本文が読めて表示を選べる", () => {
  const html = page("e2e");
  assert.match(html, /同じ購入でも入口を選べる/);
  assert.match(html, /aria-pressed="true"[^>]*>Markdown<\/button>/);
  assert.match(html, /aria-pressed="false"[^>]*>詳しい解説（HTML）<\/button>/);
  assert.match(html, /Markdown 原文/);
});

test("HTML 版がまだない記事は Markdown をそのまま表示し、HTML の追加を監視する", () => {
  const missing = [];
  const context = {
    resourcePath: "fixtures/unpaired-article.md",
    addMissingDependency: (path) => missing.push(path),
  };
  const source = "## 追加したばかりの記事";
  assert.equal(articleViews.call(context, source), source);
  assert.deepEqual(missing, ["fixtures/unpaired-article.html"]);
});

test("すべての HTML 解説に同名の記事があり、公開ページで図解に切り替えられる", () => {
  const files = readdirSync("docs", { recursive: true });
  for (const file of files.filter((name) => name.endsWith(".html"))) {
    const id = file.slice(0, -5);
    assert.ok(existsSync(`docs/${id}.md`), file);
    const html = readFileSync(`build/docs/${id}/index.html`, "utf8");
    assert.match(html, /詳しい解説（HTML）<\/button>/, file);
    const frame = html.match(/<iframe\b[^>]*>/i)?.[0];
    assert.ok(frame?.includes('sandbox=""'), file);
    assert.match(frame, /&lt;figure(?:\s|&gt;)/, file);
  }
});

test("公開 JSON の本文は HTML 版を含まない元記事のまま", () => {
  const doc = JSON.parse(readFileSync("build/api/docs/testing/e2e.json", "utf8"));
  const source = readFileSync("docs/testing/e2e.md", "utf8");
  assert.equal(doc.content.trim(), source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim());
});

test("HTML 版の解説は隔離した iframe に入り、本文側では実行されない", () => {
  const article = page("e2e");
  const frame = article.match(/<iframe\b[^>]*>/i)?.[0];
  assert.ok(frame);
  assert.match(frame, /sandbox=""/);
  assert.match(frame, /srcdoc="[^"]*注文履歴から考える E2E テストの設計/i);
  assert.match(frame, /&lt;figure&gt;/);
  assert.match(frame, /&lt;details&gt;/);
});
