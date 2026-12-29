import { useState, type ReactNode } from "react";
import styles from "./styles.module.css";

type Props = {
  html: string;
  markdown: string;
  children: ReactNode;
};

export default function ArticleViews({ html, markdown, children }: Props): ReactNode {
  const [diagram, setDiagram] = useState(false);

  return (
    <>
      <div className={styles.controls} role="group" aria-label="記事の表示形式">
        <button type="button" onClick={() => setDiagram(false)} aria-pressed={!diagram}>
          Markdown
        </button>
        <button type="button" onClick={() => setDiagram(true)} aria-pressed={diagram}>
          図解（HTML）
        </button>
      </div>
      {diagram && (
        <iframe
          className={styles.diagram}
          title="記事の図解"
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={html}
        />
      )}
      <div hidden={diagram}>
        <details className={styles.source}>
          <summary>Markdown 原文</summary>
          <pre><code>{markdown}</code></pre>
        </details>
        {children}
      </div>
    </>
  );
}
