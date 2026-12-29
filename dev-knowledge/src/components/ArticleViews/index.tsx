import { useState, type ReactNode } from "react";
import styles from "./styles.module.css";

type Props = {
  html: string;
  markdown: string;
  children: ReactNode;
};

export default function ArticleViews({ html, markdown, children }: Props): ReactNode {
  const [showHtml, setShowHtml] = useState(false);

  return (
    <>
      <div className={styles.controls} role="group" aria-label="記事の表示形式">
        <button type="button" onClick={() => setShowHtml(false)} aria-pressed={!showHtml}>
          Markdown
        </button>
        <button type="button" onClick={() => setShowHtml(true)} aria-pressed={showHtml}>
          詳しい解説（HTML）
        </button>
      </div>
      <div hidden={!showHtml}>
        <iframe
          className={styles.explanation}
          loading="lazy"
          title="詳しい解説（HTML）"
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={html}
        />
      </div>
      <div hidden={showHtml}>
        <details className={styles.source}>
          <summary>Markdown 原文</summary>
          <pre><code>{markdown}</code></pre>
        </details>
        {children}
      </div>
    </>
  );
}
