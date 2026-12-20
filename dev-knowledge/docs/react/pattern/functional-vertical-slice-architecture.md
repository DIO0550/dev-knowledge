---
title: Functional Vertical Slice は機能配置・層依存・Shell 集約で構成する
sidebar_label: Vertical Slice 構成
tags: [react, frontend-architecture, project-structure, functional-core-imperative-shell, vertical-slice]
---

## TL;DR

- Functional Vertical Slice Architecture（FVSA）は、Colocation（変更単位で機能ごとに置く）、Layering（横断関心事は水平層に置き依存の向きを制御）、Functional Core / Imperative Shell（純粋な計算と副作用を分ける）の 3 原則を組み合わせた構成である。
- 新規性は「FSD や bulletproof-react の機能分割」に「各スライスの内側を Core と Shell に分ける」軸を足した点にある。FSD のような固定 segment（`ui/` `model/` `api/`）は最初から切らない。
- hooks とコンポーネントは Shell 側に寄せ、業務ルール・状態遷移は純粋関数に出す。外部レスポンスの検証と変換は Data Access 層の境界で行う。
- 2026-12 時点で公開直後の 1 記事＋作者のテンプレートが実装例で、コミュニティで定着した名称ではない。考え方の部品（FCIS、FSD、bulletproof-react）はそれぞれ実績がある。

## 概要・対象

- 対象：imaimai17468 氏の Zenn 記事「Functional Vertical Slice Architecture というフロントエンドアーキテクチャのすすめ」（2026-12-05 公開）と、作者のテンプレートリポジトリ `imaimai-front-templete` の guidance 文書。
- 記事の本文は約 12 万文字で、末尾の「既存設計との関係」節の後半（Bulletproof React のツリー以降）は今回読めていない。
- React（RSC を含む）を想定しているが、原則自体はフレームワーク非依存である。

## 仕組み・仕様

### 3 つの原則

| 原則 | 決めるもの | 出典 |
| --- | --- | --- |
| Colocation | コードの置き場所。基準は「何が一緒に変更されるか」 | Kent C. Dodds の Colocation など |
| Layering | 機能をまたぐ関心事の置き場所と依存の向き | Layered / Clean Architecture |
| Functional Core, Imperative Shell | コードの振る舞い（純粋か副作用か） | Gary Bernhardt「Boundaries」 |

記事は「FCIS はコードの配置を決めるものではなく、振る舞いを規定するもの」と位置づけている。つまり置き場所は Colocation と Layering が決め、FCIS は各ファイルの中身の性質を縛る。

### 層とディレクトリ

```text
src/
├── app/          # Application: ルーティング、Feature の合成、初期化
├── features/     # Features: 縦スライス
│   ├── checkout/
│   │   ├── CheckoutForm.tsx   # Core（純粋な View）
│   │   ├── calculate.ts       # Core（価格計算）
│   │   ├── calculate.test.ts
│   │   ├── schema.ts          # Core（入力検証）
│   │   ├── action.ts          # Shell（ユースケース実行）
│   │   └── index.ts
│   └── search/
│       ├── SearchForm.tsx
│       ├── filter.ts          # Core
│       ├── query.ts           # Shell（取得・キャッシュ制御）
│       └── index.ts
├── domain/       # Domain: モデル、不変条件、共通ルール
├── data/         # Data Access: 取得、永続化、外部データの変換
└── shared/       # Shared: ui/ lib/（Core）、infrastructure/（Shell）
```

### 依存ルール

| 許可 | 禁止 |
| --- | --- |
| App → Feature | Feature → Feature（合成は App で行う） |
| Feature → Domain / Shared | Domain → Data |
| Feature → Data（Shell からだけ） | Domain → React |
| Data → Domain / Infrastructure | Core → Shell |
| Feature 内の Shell → Core | |

作者のテンプレートでは、これを独自の oxlint ルール（feature 境界、層境界など）で機械的に強制している。

### React での FCIS

記事が示す React 側の具体策は 2 つである。

1. **派生値は state にしない**：`useState` と `useEffect` で絞り込み結果を持つ代わりに、レンダー中に `products.filter(...)` で計算する（react.dev の「You Might Not Need an Effect」と同じ線）。
2. **状態遷移は純粋関数にし、更新要求だけ Shell に残す**：

```ts
// Core: 新しい状態を返すだけ
export function addToCart(cart: Cart, product: Product): Cart {
  return { ...cart, items: [...cart.items, { productId: product.id, qty: 1 }] };
}
```

```tsx
// Shell: React に接着するだけ
const handleAdd = (product: Product) => setCart((cart) => addToCart(cart, product));
```

記事は `useReducer` も「この分離を自然に表現する仕組みの一つ」としている。テンプレートの guidance はさらに踏み込み、「1 フック 1 関心事」「`useMount` のようなライフサイクルラッパー禁止」「状態遷移は export した純粋関数にし、テストはその関数を直接呼ぶ」「親に残すのは `useState`・ハンドラ・JSX だけ」と定めている。

### データ取得と変換

記事は「データ取得方法は Data Access に閉じ込め、外部レスポンスの実行時検証やドメインモデルへの変換もこの境界で行う」としている。ただし手書きの mapper を必須とはしておらず、テンプレートでは「手書きのマッピングではなく Schema でデコードする」（Effect の Schema）方針である。API 型から表示用型への ViewModel 変換は扱っていない。

### テスト戦略

- Core：モックなしの単体テスト（例：プレミアム会員 10% 割引の計算）。
- Shell：外部システムとの結合テスト。
- 重要なユーザー操作：E2E かコンポーネントテスト。

記事自身が「純粋関数の単体テストだけで正しさを保証できるわけではない」と断ったうえで、Core を厚く Shell を薄くするほど外部なしでテストできる範囲が増える、と述べている。テンプレートはファイルごとのブランチカバレッジ 100% とミューテーションテストを課している。Storybook は記事にもテンプレートにも出てこない。

## 使いどころ・注意点

### 既存手法との位置関係

| 手法 | FVSA との差 |
| --- | --- |
| Vertical Slice Architecture（Jimmy Bogard） | 水平層をほぼ捨てる。FVSA は Domain / Data / Shared の水平層を残す |
| Feature-Sliced Design | 層 × slice × segment の 3 軸。FVSA は segment を固定せず、代わりに Core / Shell の軸を持つ。Data Access 層を持つ点で記事自身が「FSD そのものではなく FSD を参考にした構成」としている |
| bulletproof-react | 構成は「非常に近い」と記事が評価。bulletproof-react は feature 内を `api/` `components/` `hooks/` `stores/` `utils/` で分けるが、純粋性の規律は持たない |
| Clean Architecture | 依存性逆転と純粋性は別物。抽象に依存しても I/O するリポジトリを呼ぶユースケースは純粋ではないので、FCIS では取得済みの値を Core に渡す |
| PASTA Architecture（.NET） | VSA ＋ FCIS の先行例で思想は最も近い。ただし水平層を否定する点が異なる |

### 採用判断

- **向いている**：業務ルール（価格計算、権限判定、状態遷移）がフロントに一定量あり、それを React なしでテストしたいプロダクト。
- **過剰になりやすい**：CRUD が中心で、ロジックの大半がサーバー側にある画面。Core に置く計算がほとんど残らず、層分けのコストだけが増える。
- **名称について**：公開から日が浅く、はてなブックマーク数件・言及ほぼなしの段階である。「FVSA を採用している」と言っても通じないので、チーム内では「feature 分割 ＋ FCIS ＋ 依存ルールの lint」と中身で説明したほうがよい。

## 参考

- [Functional Vertical Slice Architecture というフロントエンドアーキテクチャのすすめ（Zenn）](https://zenn.dev/imaimai17468/articles/c786a7991bc272)
- [imaimai-front-templete（作者のテンプレート）](https://github.com/imaimai17468/imaimai-front-templete)
- [Boundaries（Gary Bernhardt）](https://www.destroyallsoftware.com/talks/boundaries)
- [Vertical Slice Architecture（Jimmy Bogard）](https://www.jimmybogard.com/vertical-slice-architecture/)
- [Feature-Sliced Design](https://feature-sliced.design/)
- [bulletproof-react](https://github.com/alan2207/bulletproof-react)
- [PASTA Architecture](https://github.com/dnovhorodov/pasta-arch)
- [Applying Functional Core and Imperative Shell in Practice（Rico Fritzsche）](https://ricofritzsche.me/applying-functional-core-and-imperative-shell-in-practice/)
- [You Might Not Need an Effect（react.dev）](https://react.dev/learn/you-might-not-need-an-effect)
