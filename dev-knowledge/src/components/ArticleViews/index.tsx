import { useState, type ReactNode } from "react";
import styles from "./styles.module.css";

type Props = {
  html: string;
  children: ReactNode;
};

export function MarkdownSource({ markdown }: { markdown: string }): ReactNode {
  return (
    <details className={styles.source}>
      <summary>Markdown 原文</summary>
      <pre><code>{markdown}</code></pre>
    </details>
  );
}

export default function ArticleViews({ html, children }: Props): ReactNode {
  const [showHtml, setShowHtml] = useState(false);

  return (
    <div className={styles.views}>
      <div className={styles.controls} role="group" aria-label="記事の表示形式">
        <button type="button" onClick={() => setShowHtml(false)} aria-pressed={!showHtml}>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5" />
          </svg>
          Markdown
        </button>
        <button type="button" onClick={() => setShowHtml(true)} aria-pressed={showHtml} title="図と具体例で詳しく読む">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18M10 9v12" />
          </svg>
          HTML
        </button>
      </div>
      <iframe
        hidden={!showHtml}
        className={styles.explanation}
        loading="lazy"
        title="詳しい解説（HTML）"
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={html}
      />
      <div hidden={showHtml} className="container padding-top--md padding-bottom--lg">
        {children}
      </div>
    </div>
  );
}
