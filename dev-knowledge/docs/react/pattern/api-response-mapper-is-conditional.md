---
title: React で mapper 層を置くかはフロントにドメイン層を持つかで決まる
sidebar_label: mapper 層を置く判断基準
tags: [react, frontend-architecture, mapper, api-design, tanstack-query, ddd]
---

## TL;DR

- React コミュニティの多数派は「全 API に一律の mapper 層を敷かない」。生成型や共有型（OpenAPI / tRPC）をそのまま流し、ずれる箇所だけ局所的に変換する。
- ただしこれは「フロントにドメイン層を持たない」前提の帰結である。TanStack Query の世界観ではクライアントが持つのは「自分が所有しないサーバー状態のキャッシュ」で、API 型がそのままモデルになる。守るべき内部ドメインがないので、腐敗防止層も要らない。
- フロントにドメイン層（不変条件・業務ルール・状態遷移）を持つなら、API → ドメインの mapper は前提として要る。Android と Flutter の公式アーキテクチャガイドは、層ごとにモデルを分け、repository で API の形からドメインモデルに、ViewModel でドメインから UI state に変換する形を推奨している。
- つまり「mapper は少数派」は React 界隈の事実ではあるが、設計として劣るという意味ではない。分かれ目はドメイン層を持つかどうかである。
- 置き場所は「境界（fetch 直後）」「TanStack Query の `select`」「レンダー中の派生」が中心。型の正規化は境界、ロケール依存の整形はレンダー時に寄せると衝突しにくい。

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

React 界隈の公式・準公式で「mapper 層を必ず敷け」と言っているものはない。FSD と Fowler 記事は「要るなら置き場所はここ」という書き方である。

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

### なぜ React の多数派は変換しないのか

多数派が mapper を置かないのは、変換が不要だと判断した結果というより、そもそもフロントにドメイン層を持たない構成だからである。

- **React 公式と主要な構成例にドメイン層の概念がない**。react.dev は state とコンポーネントの話に閉じており、bulletproof-react の feature 構成も `api / components / hooks / stores / types / utils` で、ドメインの置き場がない。
- **TanStack Query はクライアントのデータを「サーバー状態」と定義する**。公式 Overview は、サーバー状態を「自分が管理・所有しない場所にリモートで永続化される」「他人が知らないうちに変更しうる共有物」と説明する。この見方では、クライアントにあるのはサーバーのドメインのキャッシュであり、API 型がそのままモデルになる。
- **Khalil Stemmler も「ルールがなければ層は要らない」とする**。クライアントの層構成を論じた記事で、多くの場合クライアントには強制すべきルールがなく、そのときは controller から直接ネットワーク要求でよい、強制すべきポリシーが出てきたら interaction 層（DDD の Application / Domain 層に相当）を切り出す、と書いている。

前提を揃えて比べると、ドメイン層を持つクライアントでは mapper 分離が公式の推奨になっている。

| ガイド | 層とモデルの扱い |
| --- | --- |
| Android「Data layer」 | モデルクラスを分け、repository は他の層が必要とするデータだけを公開するのが good practice。少なくとも、データソースが受け取るデータがアプリの期待と合わない場合は新しいモデルを作ることを推奨。データソースや ViewModel にも別モデルを定義できるが、その分のクラスとロジックを文書化・テストする必要がある |
| Flutter「Guide to app architecture」 | service が API を包み、repository が生データをドメインモデルに変換する。ViewModel はリポジトリのデータを UI state に変換する。View と ViewModel は 1 対 1 で、機能（多くは画面）ごとに 1 組 |
| martinfowler.com「Modularizing React Applications」 | React でも、ドメインロジックが育ったら API 型を `PaymentMethod` ドメインオブジェクトに変換する腐敗防止層を入れる |

「内部ドメインが外部 API に依存するのは違和感がある」という感覚は、ドメイン層を持つ設計では正しい。Android と Flutter はそれを公式の推奨にしている。React で少数派に見えるのは、ドメイン層を持たない構成が多いからである。

### UI とドメインの間の変換

ドメイン → UI の変換（ViewModel / UI state）も同じ構図になる。Flutter は ViewModel を機能（多くは画面）ごとに持ち、リポジトリのデータを画面用の形に変換させる。React では、この役割をコンポーネントのレンダー中の派生や `select` が担うことが多い。props がそのまま UI state になるので、ViewModel クラスを別に立てなくても成り立つ。ただし変換ロジックが重くなったら、画面ごとの純粋関数として切り出して UI なしでテストする。これは画面ごとに文言や見せ方が違うという前提とも合う（文言の置き場所は [文言は UI 側で持ちドメインと API は安定したコードを返す](./ui-copy-lives-in-ui-domain-returns-codes.md) を参照）。

### React でドメイン層派は増えているか（2026-12 時点）

「増えている」と言い切れるデータはない。言える範囲と言えない範囲を分けておく。

- **伸びているもの：FSD のツール**。npm の月間ダウンロードで、`@feature-sliced/eslint-config` と FSD 公式 linter の `steiger` の合計を react 本体の数で割った比率は、2022-11 の約 0.005% から 2026-10 の約 0.1% へ、約 20 倍になった。ただし FSD 公式は DTO をそのまま使ってよい場合があるとしており、mapper を必須にしていない。FSD の伸びは「層を切る人が増えた」ことを示すが、「mapper を挟む人が増えた」ことまでは示さない。
- **日本の記事は絶対数が増えたが比率は横ばい**。Zenn の `ddd` トピックでタイトルがフロントエンド系の記事は、2021 年 2 件、2024 年 5 件、2025 年 約 10 件と増えた。ただしトピック全体も 53 件から 215 件に増えており、フロント系の比率は 2〜5% で上下している。2026 年はほぼゼロである。
- **発信自体は昔からある**。DeNA の「FrontEnd:DDD」（2017）、Stemmler の立場変更（2019 年の「基本的に不要」から 2022 年の「フロントにも属する」へ）、JSConf JP 2022 の「宣言的 UI 時代のクライアントサイド DDD 大考察」、martinfowler.com の Juntao Qiu（2023）、Kettmann（2024）と、数年おきに繰り返し出ている。2025〜2026 年は FSD と「AI コーディングには層構造が効く」という文脈の記事が増え、目に付きやすくなった。
- **反対方向の潮流のほうが規模は大きい**。型を共有・生成する `@trpc/server`、`openapi-typescript`、`orval` のダウンロードは FSD 系の数十〜百倍で、react 比でも伸びている。RSC 系では Next.js が Data Access Layer でクライアントに渡す DTO を作る設計を推奨しており、変換の置き場所がサーバー側に移っている。
- **主要な開発者調査には設問がない**。State of React、State of JS、State of Frontend のいずれにも FSD・Clean Architecture・DDD の採用を問う設問がなく、採用率を直接示すデータは存在しない。

まとめると、「一部の層では根強く、FSD を入口に層を切る人は増えている。ただし React 全体で mapper 派が主流になりつつあるとまでは言えない」が、データで支えられる範囲である。

## 指針

まず「フロントにドメイン層を持つか」を決め、そこから分岐する。

### ドメイン層を持つ場合

1. **API → ドメインの mapper を境界（fetch 直後か repository 相当）に置く**。ドメイン型は API 型を import しない。これは条件付きの選択ではなく、ドメイン層を持つことの前提である。
2. **ドメイン → UI の変換は画面（機能）ごとに置く**。軽ければレンダー中か `select`、重ければ画面ごとの純粋関数にする。
3. **ドメイン層を持つべきサイン**：クライアント側で強制すべき不変条件や業務ルールがある、API を自分で制御できないか頻繁に変わる、同じ判定（権限、モデレーションなど）を複数画面で使う、API の形が UI と大きく違う。

たとえば予約画面で「取消期限ちょうどに受付終了」という判定を共有する。API が返す UTC の日時文字列は境界で変換し、ドメインは期限と現在時刻を同じ単位で比較する。

```ts
// domain/reservation.ts
export type Reservation = { cancelUntilMs: number };

export function canCancel(reservation: Reservation, nowMs: number): boolean {
  return nowMs < reservation.cancelUntilMs;
}
```

```ts
// api/reservation.ts
import type { Reservation } from '../domain/reservation';

type ReservationResponse = { cancel_until: string };

export function toReservation(response: ReservationResponse): Reservation {
  const cancelUntilMs = Date.parse(response.cancel_until);
  if (Number.isNaN(cancelUntilMs)) {
    throw new Error('Invalid cancel_until');
  }
  return { cancelUntilMs };
}
```

`cancel_until` が `"2026-04-01T09:00:00Z"` なら、その 1 ミリ秒前は取消可能、同時刻は取消不可になる。日本時間を使う画面では、表示時にだけタイムゾーンを適用し、同じ期限を「18:00」と表示する。

### ドメイン層を持たない場合（サーバー状態のキャッシュとして扱う）

1. **API 型をそのまま使う**。OpenAPI 生成型や tRPC で型を共有する。
2. **ずれた箇所だけ変換関数を置く**。「日付文字列 → `Date`」「空文字 → `null`」「入れ子の平坦化」のような型の正規化で、置き場所は fetch 直後か `select`。

### どちらでも共通

- **ロケール依存の整形（日付・通貨・数値）は mapper に入れない**。レンダー時に `Intl` で整形するか、ロケールやタイムゾーンを引数で受ける純粋関数にする。整形済み文字列をキャッシュに入れると、ロケール切り替えや SSR のハイドレーション不一致で問題になる。
- **途中で移行できる**。最初はキャッシュとして扱い、ルールが育った箇所から mapper とドメイン型を足す（Fowler 記事と Stemmler の記事はどちらもこの段階的な導入を描いている）。

## まとめ

React の多数派が mapper を置かないのは、フロントにドメイン層を持たない前提だからである。ドメイン層を持つなら、API → ドメインとドメイン → UI の変換は必要で、Android と Flutter の公式ガイドもそれを推奨している。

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
- [Overview（TanStack Query）](https://tanstack.com/query/latest/docs/framework/react/overview)
- [Data layer（Android Developers）](https://developer.android.com/topic/architecture/data-layer)
- [Guide to app architecture（Flutter）](https://docs.flutter.dev/app-architecture/guide)
- [Client-Side Architecture: Layers（Khalil Stemmler）](https://khalilstemmler.com/articles/client-side-architecture/layers/)
- [Does DDD Belong on the Frontend?（Khalil Stemmler）](https://khalilstemmler.com/articles/typescript-domain-driven-design/ddd-frontend)
- [FrontEnd:DDD（Takepepe, 2017）](https://speakerdeck.com/takefumiyoshii/frontend-ddd)
- [宣言的 UI 時代のクライアントサイド DDD 大考察（JSConf JP 2022）](https://speakerdeck.com/guvalif/client-side-ddd-in-the-age-of-declarative-ui)
- [How to Think About Security in Next.js（Next.js Blog）](https://nextjs.org/blog/security-nextjs-server-components-actions)
- [npm downloads API](https://github.com/npm/registry/blob/main/docs/download-counts.md)
- [Hydration Errors（TanStack Start）](https://tanstack.com/start/latest/docs/framework/react/guide/hydration-errors)
- [mastodon/mastodon](https://github.com/mastodon/mastodon)、[bluesky-social/social-app](https://github.com/bluesky-social/social-app)、[twentyhq/twenty](https://github.com/twentyhq/twenty)、[backstage/backstage](https://github.com/backstage/backstage)、[getsentry/sentry](https://github.com/getsentry/sentry)、[calcom/cal.com](https://github.com/calcom/cal.com)、[supabase/supabase](https://github.com/supabase/supabase)
