import type { ReactNode } from "react";
import type { Props } from "@theme/DocItem";
import DocItem from "@theme-original/DocItem";
import ArticleViews from "@site/src/components/ArticleViews";

type ArticleProps = Props & {
  content: Props["content"] & { articleHtml?: string };
};

export default function Article(props: ArticleProps): ReactNode {
  const { articleHtml, metadata } = props.content;
  if (articleHtml === undefined) return <DocItem {...props} />;

  return (
    <ArticleViews key={metadata.id} html={articleHtml}>
      <DocItem {...props} />
    </ArticleViews>
  );
}
