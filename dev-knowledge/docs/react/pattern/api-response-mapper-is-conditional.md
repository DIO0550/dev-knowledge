---
title: React で API 型を UI 用に変換する mapper 層は条件付きで要る
tags: [react, frontend-architecture, mapper, api-design, tanstack-query, design]
---

## TL;DR

- React コミュニティの主流は「全 API に一律の mapper 層を敷かない」。生成型や共有型（OpenAPI / tRPC）をそのまま流し、ずれる箇所だけ局所的に変換する。
- ただし大きめの OSS は、どこかで必ず変換している。違いは「専用層を一律に敷くか」「必要な場所に変換関数を置くか」で、実態は後者が多い。
- mapper 層が効くのは、API の形が UI に合わない、API を自分で制御できない、型を正規化・Brand 化したい、表示用の派生値を一か所で計算したい、のいずれかに当たるとき。
- 置き場所は「境界（fetch 直後）」「TanStack Query の `select`」「レンダー中の派生」の 3 択が中心。型の正規化は境界、ロケール依存の整形はレンダー時に寄せると衝突しにくい。

## 背景・射程

「React でも mapper（API やドメインの型から UI 表示用への変換）が必要か」を、一次資料と OSS の実コードで検証する。ここでの mapper は、API 型 → ドメイン型 / ViewModel への変換関数・層を指す。日本で「Presenter パターン」と呼ばれる Container / Presentational 分割（コンポーネントの分け方）とは別物である。

バックエンドと IPC の境界で wire 型と domain 型を分ける話は [wire 型と domain 型の adapter boundary パターン](../../typescript/wire型とdomain型はadapter境界で分離する.md) を参照。本記事は「React の世界でそれが主流か」と「どこに置くか」を扱う。

## 判断軸・比較

### 一次資料の立場

| 資料 | mapper についての立場 |
| --- | --- |
| react.dev「You Might Not Need an Effect」 | 既存の props / state から計算できるものはレンダー中に計算する。変換層の要否には触れない |
| TkDodo「React Query Data Transformations」 | 置き場所をバックエンド・`queryFn`・レンダー・`select` で比較し、結論は It depends。可能ならバックエンドで UI 向けの形にするのが一番、最適化面では `select` を評価 |
| Feature-Sliced Design「Types」 | DTO はそのまま使ってよい場合がある。mapper は DTO が不便なときに使い、DTO の定義の近く（`shared/api` か `entities/<x>/api/`）に置く。必須とはしていない |
| bulletproof-react `docs/api-layer.md` | 型・検証スキーマ・fetcher・hook の 3 点セット。mapper には触れない |
| martinfowler.com「Modularizing React Applications」 | `convertPaymentMethods` で API 型を `PaymentMethod` に変換する腐敗防止層を示す。ただしアプリが育ってから導入するものとして描く |

公式・準公式で「mapper 層を必ず敷け」と言っているものはない。FSD と Fowler 記事は「要るなら置き場所はここ」という書き方である。

### 置き場所の選択肢

| 置き場所 | 利点 | コスト |
| --- | --- | --- |
| バックエンド / BFF で UI 向けに返す | フロントの変換がゼロ | 公開 API など制御できない API では不可 |
| fetch 直後の API 層で DTO → ドメイン型 | API 変更の影響が 1 ファイルで済む | ファイルが増える。キャッシュに元の形が残らない |
| TanStack Query の `select` | キャッシュは元の形のまま、選んだ値が変わったときだけ再レンダー | `select` の参照を安定させる必要がある |
| レンダー中に派生（重ければ `useMemo`） | 最も単純で React 公式の線上 | 複数画面で同じ変換が重複しやすい |
| 専用 presenter / ViewModel 関数 | 表示ロジックを UI なしでテスト・再利用できる | React は props で同期するので Presentation Model の旨味は相対的に小さい |
| スキーマの parse ＋ `transform`（zod など） | 検証と変換を境界で一度に済ませる | 入力型と出力型の二重管理、parse コスト |
| OpenAPI / tRPC で型共有し変換しない | ボイラープレートゼロ | API の形がそのまま UI に漏れる |

### OSS の実態（2026-12 時点の default branch）

| リポジトリ | 変換の持ち方 |
| --- | --- |
| Mastodon | `api_types/accounts.ts` の `ApiAccountJSON` を `models/account.ts` の `createAccountFromServerJSON` で変換。HTML エスケープ済み表示名や絵文字展開など表示用の派生値まで作る。一律の mapper 層に最も近い |
| Bluesky social-app | `state/queries/post-feed.ts` の `select` で生のフィードを slice 構造に組み替え、モデレーション判定を付与。生の `PostView` は保持したまま派生情報を足す形 |
| Twenty | GraphQL（Apollo）でも `getRecordFromRecordNode` で connection / edges を平らにする。表示値への変換はフォーマット設定を引数で受ける純粋関数 |
| Backstage | `EntityPresentationApi.forEntity()` が表示名・アイコンを返す presenter を差し替え可能な API として公開 |
| Sentry | チャート用の `transform*ToSeries` など用途別の変換を局所的に置く（`transform` を名前に含むファイルが 41 件）。エンティティ型は基本そのまま |
| cal.com | tRPC ＋ superjson で型を共有し汎用 mapper 層はない。日付文字列を `Date` に直す transformer やフォーム → mutation 入力の mapper を局所的に置く |
| bulletproof-react / Supabase Studio | 変換なし。API 型（Supabase は OpenAPI 生成型）をそのまま返す。必要なら呼び出し側が `select` を渡す |

### コミュニティの温度感

- Reddit r/reactjs で DTO / mapper 層を推す記事（Johannes Kettmann「Path to a Cleaner React Architecture」）が議論になった際は、「wildly over engineered」「Java から来た人の発想」と否定寄りの声が多く、「`Pick` / `Omit` で問題のフィールドだけ直せ」という意見が目立った。一方で 10〜20 人規模なら構造が要る、zod で変換して成功した、という肯定もある。
- 日本ではナレッジワークの Resource Set（`repositories/<リソース>/converter.ts`）が変換層を明示する代表例で、記事数としては少数派である。

## 指針

1. **既定は変換しない**。OpenAPI 生成型や tRPC で API の形をフロントに合わせられるなら、そのまま使う。
2. **ずれた箇所だけ変換関数を置く**。対象は「日付文字列 → `Date`」「空文字 → `null`」「ID の Brand 化」「入れ子の平坦化」のような型の正規化で、置き場所は fetch 直後か `select`。
3. **次のどれかに当たったら境界に mapper 層を敷く**。
   - API を自分で制御できない、または頻繁に変わる（腐敗防止層として効く）。
   - API の形が UI と大きく違う（JSON:API、GraphQL connection、protobuf など）。
   - 同じ派生値（権限判定、モデレーション、HTML 化）を複数画面で使う。
4. **ロケール依存の整形（日付・通貨・数値）は mapper に入れない**。レンダー時に `Intl` で整形するか、ロケールやタイムゾーンを引数で受ける純粋関数にする。整形済み文字列をキャッシュに入れると、ロケール切り替えや SSR のハイドレーション不一致で問題になる。
5. **ViewModel 層を一律に作るのは最後の手段**。表示ロジックが重く UI なしでテストしたいときに限り、Backstage のように presenter を関数か API として切り出す。

## まとめ

「React でも mapper が必要」は、「API の形と UI の形がずれる箇所には変換関数が要る」と言い直すと実態に合う。全 API に一律の mapper 層を敷くのは、アーキテクチャ志向の少数派の流儀である。

## 参考

- [You Might Not Need an Effect（react.dev）](https://react.dev/learn/you-might-not-need-an-effect)
- [React Query Data Transformations（TkDodo）](https://tkdodo.eu/blog/react-query-data-transformations)
- [Render Optimizations（TanStack Query）](https://tanstack.com/query/latest/docs/framework/react/guides/render-optimizations)
- [Types（Feature-Sliced Design）](https://feature-sliced.design/docs/guides/examples/types)
- [bulletproof-react api-layer.md](https://github.com/alan2207/bulletproof-react/blob/master/docs/api-layer.md)
- [Modularizing React Applications with Established UI Patterns（martinfowler.com）](https://martinfowler.com/articles/modularizing-react-apps.html)
- [Presentation Model（Martin Fowler）](https://martinfowler.com/eaaDev/PresentationModel.html)
- [Path to a Cleaner React Architecture: Domain Entities & DTOs（Johannes Kettmann）](https://dev.to/jkettmann/path-to-a-cleaner-react-architecture-domain-entities-dtos-3ja0)
- [フロントエンドアーキテクチャの話: Resource Set の紹介（ナレッジワーク）](https://zenn.dev/knowledgework/articles/91a3dd575f99a2)
- [Hydration Errors（TanStack Start）](https://tanstack.com/start/latest/docs/framework/react/guide/hydration-errors)
- [mastodon/mastodon](https://github.com/mastodon/mastodon)、[bluesky-social/social-app](https://github.com/bluesky-social/social-app)、[twentyhq/twenty](https://github.com/twentyhq/twenty)、[backstage/backstage](https://github.com/backstage/backstage)、[getsentry/sentry](https://github.com/getsentry/sentry)、[calcom/cal.com](https://github.com/calcom/cal.com)、[supabase/supabase](https://github.com/supabase/supabase)
