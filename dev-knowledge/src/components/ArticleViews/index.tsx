import type { ReactNode } from "react";

type Props = {
  html: string;
  markdown: string;
  children: ReactNode;
};

export default function ArticleViews({ children }: Props): ReactNode {
  return children;
}
