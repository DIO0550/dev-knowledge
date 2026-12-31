---
title: 文言は UI 側で持ちドメインと API は安定したコードを返す
sidebar_label: 文言は UI、ドメインはコード
tags: [react, i18n, error-handling, api-design, enum, design]
---

## TL;DR

- ドメイン層（純粋なモデルや関数）は文言を持たず、コード（エラーコード、status の union）と構造化データだけを持つ。ここは仮説どおりで、API 設計の一次資料も同じ方向である。
- ただし API は「文言を返さない」のではなく、「機械判定用の安定したコード＋人間向け message」を返すのが主流である。クライアントは message をパースせず、コードで分岐する。
- 調べた OSS 7 件はすべて「既知のコードは UI で文言化し、未知のコードはサーバーの message か汎用文言にフォールバック」というハイブリッドだった。
- 線引きは値の集合で決める。閉じた集合（status、既知のエラー）は UI 側の feature 近傍で `Record<Status, ...>` として網羅し、開いた集合（ユーザー定義・第三者定義のラベル）はサーバーがロケール付き文言を返すしかない。

## 背景・射程

「文言（ラベル、エラーメッセージ、status の表示名）は UI 側で管理すべき」という仮説を検証する。論点は次の 3 つである。

1. API やドメインは文言を返すか、コードを返すか。
2. enum / status → 表示ラベルの対応表をどこに置くか。
3. フォームのバリデーション文言をスキーマに書くか、UI で翻訳するか。

## 判断軸・比較

### API 設計の一次資料はコードと message の二層

| 仕様 | 機械用コード | 人間向け文言の扱い |
| --- | --- | --- |
| RFC 9457（Problem Details） | `type`（URI）を主な識別子として使わなければならない | `title` はローカライズ以外で変えるべきでない。`detail` はパースすべきでない |
| Google AIP-193 | `ErrorInfo.reason`（UPPER_SNAKE）＋ `metadata` | `message` は英語の開発者向けデバッグ文言。ユーザー向けは `LocalizedMessage`。動的な値は metadata に入れる |
| Stripe | `type` / `code` / `decline_code` / `param` | `message` をユーザーに見せてよいと明記しているのは card error だけ |
| GraphQL spec | `extensions` に実装者定義のコード（Apollo は `extensions.code`） | `message` は開発者向けの説明 |
| Microsoft Graph | サーバー定義のエラーコード | message は開発者の補助で、エンドユーザーに見せるべきでない |
| Canva Apps | バックエンドは翻訳済み文字列ではなくステータスコードや識別子を返す | 動的コンテンツだけ locale を渡してバックエンドでローカライズ |

共通点は「判定はコードで行い、message はパースしない」である。「API は文言を一切返さない」まで強く言っている資料はない。

### OSS の実態

| リポジトリ | 文言の持ち方 |
| --- | --- |
| Mastodon | サーバーが `{ error: "ERR_TAKEN", description: <翻訳済み文言> }` を返し、UI は `switch (error.error)` で `defineMessages` の文言に変換。汎用エラー表示ではサーバー文言をそのまま出す |
| Grafana | Go 側 errutil に「MessageID と PublicPayload からクライアントが文言を組み立てられるようにする」とコメント。ログイン画面は `messageId` で分岐して `t()` で翻訳し、`default` でサーバー message にフォールバック |
| cal.com | `ErrorCode` enum の値がそのまま翻訳キー。UI が `t(code, { date, count })` で文言化し、日時は UI 側で整形 |
| Bluesky social-app | 組み込みラベル（閉じた集合）は hook 内で Lingui 翻訳。サードパーティ labeler のラベル（開いた集合）はサーバーデータ内のロケール別文言から選ぶ |
| Sentry | サーバーが `{ code, message }` を返す。`code` で UI 遷移を分岐する箇所と、`message` の文字列一致で判定する箇所が混在 |
| Supabase Studio | i18n なし。`STATUS_TO_LABEL: Record<Status, string>` をバッジコンポーネントのファイル内に直置き。Status 型は OpenAPI 生成型から導出 |
| Excalidraw | データ層が翻訳済み文言を例外に入れて投げる箇所がある。下位層に文言を入れない規律は徹底されていない |

反面教師もはっきりしている。Bluesky の `cleanError` はサーバー文言の部分一致で翻訳を差し替え、Supabase Studio はサーバー文言を正規表現で分類している。どちらも上流がコードを返さないために、UI が文言のパースを強いられている例である。

### 対応表（status → ラベル）の置き場所

- UI 側に置く例：Supabase（コンポーネント内）、Mastodon（型は `api_types/` に置き、ラベルは `visibility_icon.tsx` の `defineMessages`）、Bluesky（`useGlobalLabelStrings` hook）。ドメイン型の隣に置いた例は見つからなかった。
- 反対の流派：enum にラベル・色・選択肢をまとめて単一の情報源にする（`enum-plus`、Laravel の spatie/enum）。論点は「ドメインか UI か」より「対応表の重複」にある。
- i18n を入れると、モジュールトップの `Record<Status, string>` はロケール切り替えに追従しない。Lingui は module level で `t` マクロを使うなと警告し、lazy な `msg` を使うよう指示している。その時点で `Record<Status, MessageDescriptor>` か hook に変える必要がある。

### バリデーション文言

| 流派 | 内容 | 向く状況 |
| --- | --- | --- |
| スキーマに直書き | `z.string().min(8, "8 文字以上")` | フロント専用のフォームスキーマ、単一言語 |
| スキーマに翻訳キー | zod-i18n の `i18nKey(...)` | 多言語 |
| issue code から UI で翻訳 | Zod 公式も「レンダー時に翻訳するなら issues の code をキーにする」と案内。React Hook Form の zod resolver は `type` に issue code を残す | スキーマをサーバーと共有する |

フロント専用のフォームスキーマは UI 層の資産とみなせるので、直書きしても仮説と矛盾しない。サーバーと共有するスキーマに文言を書くと、ドメイン側に文言が入る。

### 反対意見

Arpit Bhayani は「フロントにエラー文言をハードコードするのはアンチパターン」とし、バックエンド集約を主張する。根拠は、アプリをリリースせずに文言を変えられること、複数クライアント間の一貫性、サーバーしか知らない文脈を入れられること。リリースが重いネイティブアプリなど、クライアントが複数ある構成ではこの主張が強くなる。

## 指針

1. **ドメイン層は文言を持たない**。返すのはコード（判別共用体の `reason` など）と、文言を組み立てるための構造化データ（日時、件数）だけ。
2. **API には「安定したコード＋metadata＋フォールバック用 message」を返させる**。UI の分岐根拠に message を使わない。
3. **UI は既知のコードを網羅的に文言化する**。`Record<ErrorCode, ...>` や `switch` ＋ `never` チェックで漏れを型で検出し、未知のコードはサーバー message か汎用文言に落とす。
4. **閉じた集合のラベル表は UI 側に置き、画面ごとに言い回しが違うならその画面に置く**。同じ status でも、一覧のバッジは「公開中」、詳細画面の説明は「現在だれでも閲覧できます」のように画面で文言が変わるのは普通である。全画面共通の既定ラベルが要るときだけ、その enum の表示用モジュールを 1 つ作り、画面固有の文言はその画面の近くで上書きする。i18n の予定があるなら最初から lazy な形（message descriptor か hook）にしておく。
5. **開いた集合（ユーザー定義・第三者定義）はサーバーがロケール付きで返す**。これは UI 側管理の例外として割り切る。
6. **i18n をしないアプリでも置き場所は feature の近く**。グローバルな `constants/messages.ts` に全文言を集める形は、調べた OSS には見当たらなかった。

### タグ件数の上限をフォームに表示する

記事の公開ルールが返す失敗理由に、上限の件数を含める。フォームはその値を使って文を組み立てる。

```ts
// domain/publish.ts
export type PublishError =
  | { code: 'TITLE_REQUIRED' }
  | { code: 'TOO_MANY_TAGS'; limit: number };

export function checkDraft(title: string, tags: string[]): PublishError | null {
  if (title.trim() === '') {
    return { code: 'TITLE_REQUIRED' };
  }
  const limit = 3;
  if (tags.length > limit) {
    return { code: 'TOO_MANY_TAGS', limit };
  }
  return null;
}
```

```ts
// ui/publishForm.ts
import type { PublishError } from '../domain/publish';

export function errorText(error: PublishError): string {
  switch (error.code) {
    case 'TITLE_REQUIRED':
      return 'タイトルを入力してください。';
    case 'TOO_MANY_TAGS':
      return `タグは${error.limit}件まで選べます。`;
  }
}
```

タイトルを入力してタグを 4 件選ぶと、フォームには「タグは3件まで選べます。」と出る。`strictNullChecks` が有効なら、`PublishError` に理由を増やして `switch` への追加を忘れた時点で、戻り値が `string` にならない経路をコンパイラが指摘する。

## まとめ

「文言は UI 側で管理すべき」は、「ドメインは文言を持たず、UI が既知のコードを文言化する。ただしサーバー文言はフォールバックとして受け取る」と条件を付けると、一次資料と OSS の実態に一致する。

## 参考

- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html)
- [AIP-193: Errors（Google）](https://google.aip.dev/193)
- [Errors（Stripe API）](https://docs.stripe.com/api/errors)
- [Error handling（Apollo Server）](https://www.apollographql.com/docs/apollo-server/data/errors)
- [Microsoft Graph REST API Guidelines](https://github.com/microsoft/api-guidelines/blob/vNext/graph/GuidelinesGraph.md)
- [Localize backend responses（Canva Apps SDK）](https://www.canva.dev/docs/apps/localization/backend-responses/)
- [Message Declaration（FormatJS）](https://formatjs.github.io/docs/getting-started/message-declaration)
- [Common i18n patterns in React（Lingui）](https://lingui.js.org/tutorials/react-patterns)
- [Best Practices（i18next）](https://www.i18next.com/principles/best-practices)
- [Rendering messages（next-intl）](https://next-intl.dev/docs/usage/messages)
- [Customizing errors（Zod）](https://zod.dev/error-customization)
- [Frontend is the worst place to hardcode the errors（Arpit Bhayani）](https://arpitbhayani.me/notes/frontend-is-the-worst-place-to-hardcode-the-errors)
- [TypeScript enums aren't the real problem（dev.to）](https://dev.to/shijistar/typescript-enums-arent-the-real-problem-duplicated-ui-enum-plumbing-is-22h2)
- [mastodon/mastodon](https://github.com/mastodon/mastodon)、[grafana/grafana](https://github.com/grafana/grafana)、[calcom/cal.com](https://github.com/calcom/cal.com)、[bluesky-social/social-app](https://github.com/bluesky-social/social-app)、[getsentry/sentry](https://github.com/getsentry/sentry)、[supabase/supabase](https://github.com/supabase/supabase)、[excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)
