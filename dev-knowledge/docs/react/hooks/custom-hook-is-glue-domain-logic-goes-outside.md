---
title: カスタムフックは React への接着を担いドメインの計算は外の関数や store に置く
sidebar_label: カスタムフックの責務と接着役
tags: [react, custom-hooks, domain-modeling, functional-core-imperative-shell, architecture, testing]
---

## TL;DR

- 判断軸は「その処理が React の機能（state・effect・context・subscription）を必要とするか」。必要ないなら、そもそもフックにしない。react.dev も「フックを呼ばない関数に `use` を付けるな」と明言している。
- React 公式は「ドメインロジックをフックに入れるな」とは言っていない。ただし状態遷移は reducer（純粋関数）としてコンポーネントの外に出し、単体でテストできると勧めている。
- 「フックは純粋であるべき」という規則は、この論点を決めない。純粋なドメイン計算はレンダー中に走っても規則違反ではない。
- 流派は 4 つ（接着派、store 派、フック＝プレゼンター派、サーバー状態ライブラリ派）。ドメイン比重が大きい OSS（Excalidraw、Bluesky）ほど、ドメインを React の外に出してフックを薄くしている。

## 背景・射程

カスタムフックの内側に何を残すか、つまり「ビジネスルール・計算・状態遷移をフックに書くのか、state と副作用の接着だけにするのか」を検証する。

既存記事との分担は次のとおり。

- いつフックに抽出するか：[カスタムフックへの抽出基準とテスタビリティの位置づけ](./カスタムフックへの抽出基準とテスタビリティの位置づけ.md)
- フックと JSX の分離：[hooks と UI の分離原則と headless の実装 2 派](../pattern/hooksとUIの分離原則とheadlessの実装2派.md)
- この考え方を構成全体に広げたもの：[Functional Vertical Slice Architecture](../pattern/functional-vertical-slice-architecture.md)

## 判断軸・比較

### 一次資料が言っていること・言っていないこと

| 資料 | 言っていること |
| --- | --- |
| react.dev「Reusing Logic with Custom Hooks」 | 共有するのは stateful logic で、state そのものではない。`useMount` のようなライフサイクルラッパーは避ける。高レベルの具体的なユースケースに名前を付ける。時間が経てば Effect の大半はカスタムフックの中に入る。フックを呼ばない関数はフックにしない |
| react.dev「Extracting State Logic into a Reducer」 | reducer はコンポーネントに依存しない純粋関数なので、別ファイルに出して単体でテストできる。reducer は副作用を持ってはならない |
| react.dev「You Might Not Need an Effect」 | 外部システムが関わらないなら Effect は要らない。2 つのイベントハンドラで共有するロジックは普通の関数に出す |
| Dan Abramov「Why Do Hooks Rely on Call Order?」 | カスタムフックは stateful logic（state ＋ effect）をコンポーネントから取り出す単位 |
| Redux Style Guide | できるだけ多くのロジックを reducer に置く（テストしやすいから） |
| TkDodo「Creating Query Abstractions」（2026-02） | `useQuery` を包むカスタムフックは抽象として適切でない。フックはコンポーネント内でしか使えず、loader や prefetch、`useSuspenseQuery` で再利用できない。`queryOptions` を第一選択にする |

「Components and Hooks must be pure」の純粋性は、冪等であること、レンダー中に副作用を起こさないこと、外部を変更しないことを指す。ドメイン計算がフック内にあっても違反ではないので、「フックは純粋であるべきだからドメインを持つな」という論法は成り立たない。根拠にできるのは「フックを呼ばないならフックにするな」と「reducer は外に出してテストできる」の 2 点である。

### 4 つの流派

| 流派 | 主張 | 代表的な出典 |
| --- | --- | --- |
| 接着派（Functional Core / Imperative Shell） | フックは薄いシェル。ドメインは純粋関数かクラスに置く | martinfowler.com の Juntao Qiu 記事、Alex Bespoyasov「hooks は合成の道具でロジックの置き場ではない」、Johannes Kettmann の `src/domain/` |
| store 派 | 業務ロジックは reducer・slice・store の action に置き、フックは selector で読むだけ | Redux Style Guide、Zustand（action は store に同居が推奨） |
| フック＝プレゼンター派 | コンポーネントを Humble Object とみなし、ロジックはカスタムフックに集めて `renderHook` でテストする | r/reactjs「the case for writing business logic in custom hooks」、Zenn「React Behaviour パターン」 |
| サーバー状態ライブラリ派 | TanStack Query がサーバー状態を担うので、自作フック自体を薄くするか作らない | TkDodo の `queryOptions` 推し |

接着派とプレゼンター派の本当の違いは、テスト単位を React の外に置くか内に置くかである。プレゼンター派の記事でも「純粋な計算は別関数に出す」と書いたうえで「ビジネスロジックは小さなフックに切り出す」とも書いているものが多く、境界の定義そのものが揺れている。接着派ではフックもテスト不要なほど薄い humble 側に置くが、プレゼンター派ではフックこそがテスト対象になる。

### OSS の実態（2026-12 時点の default branch）

| リポジトリ | フックの中身 |
| --- | --- |
| Bluesky social-app | DM の状態機械とルール（楽観的更新、リアクション上限など）は React 非依存の `Convo` クラス（約 1,800 行）にあり、React なしでテストされている。Provider 側は `useSyncExternalStore(convo.subscribe, convo.getSnapshot)` と `useEffect` での接着だけ |
| Excalidraw | 整列・衝突判定などは `packages/element` の関数群で、パッケージの runtime 依存に react がない。`hooks/` は `useOutsideClick` などブラウザや UI のユーティリティばかり |
| Mastodon | reducers / selectors / actions に業務ロジックを置く store 派。`useRelationship` は selector で読み、なければ dispatch するだけ |
| Twenty | 接着型（atom や context を集めて純粋関数 `buildRecordInputFromFilter` に渡す）と、フック内の `useCallback` に位置入れ替え計算を直書きする型が混在 |
| cal.com | Booker の状態遷移は zustand store、判定は `utils/` の純粋関数。一方でスロット変換を `useMemo` 内に直書きしたフックもある |
| bulletproof-react | 素の fetch 関数 → `queryOptions` → 薄い `useXxx` の 3 段。権限判定は純粋な `POLICIES` テーブルで、`useAuthorization` が接着する |

大規模な OSS でも、フック内に業務寄りの処理を直書きした箇所は普通に混在している。「ドメインはフックの外」は傾向であって、徹底されたルールではない。

## 指針

1. **React の機能が要らない計算・判定・バリデーションは純粋関数にする**。4 流派のどれでもほぼ合意がある。
2. **複雑な状態遷移は reducer か store に置く**。フックは `useReducer` や `useStore` でつなぐだけにする。`setState((s) => transition(s, input))` の形でもよい。
3. **外部システムとの同期（購読、タイマー、ブラウザ API、WebSocket）はフックの本来の守備範囲**。ただし長寿命の状態機械は、React 非依存のクラスや store にして `useSyncExternalStore` で接着すると、React なしでテストできる。
4. **サーバー状態は TanStack Query などに任せる**。カスタムフックで `useQuery` を包むより、`queryOptions` を共有する。
5. **UI ローカルな振る舞い（開閉、フォーカス、行移動）はフック内に直接書いてよい**。ここはプレゼンター派の主張が最も成り立つ領域で、外に出す利益が小さい。
6. **迷ったら「このフックから業務ロジックを抜いても、フックとして意味が残るか」で判定する**。残るなら接着として健全で、抜いたら空になるならロジックの置き場所を見直す。

### 在庫の引き当てを React の外で試す

在庫が 0 なら引き当てを拒む。この規則を関数に置くと、最後の 1 個を引き当てた結果も、在庫が尽きた場合も、コンポーネントを描画せずに確かめられる。

```ts
// stock.ts
export function reserveOne(available: number): number {
  if (available === 0) {
    return 0;
  }
  return available - 1;
}
```

```ts
// useStock.ts
import { useState } from 'react';
import { reserveOne } from './stock';

export function useStock(initialStock: number) {
  const [available, setAvailable] = useState(initialStock);
  return { available, reserve: () => setAvailable(reserveOne) };
}
```

在庫数には 0 以上の整数を渡す。ボタンを 2 回押すと、React は更新関数に直前の在庫を順に渡す。初期値が 1 なら `reserveOne(1)` は 0、次の `reserveOne(0)` も 0 になる。

## まとめ

カスタムフックの責務は「React に接着すること」であり、ドメインの計算はフックの外に置くのが一次資料と大規模 OSS の多数派である。ただし公式が禁止しているわけではなく、UI ローカルな振る舞いや小さな画面ではフック内に書く実例も多い。

## 参考

- [Reusing Logic with Custom Hooks（react.dev）](https://react.dev/learn/reusing-logic-with-custom-hooks)
- [Extracting State Logic into a Reducer（react.dev）](https://react.dev/learn/extracting-state-logic-into-a-reducer)
- [You Might Not Need an Effect（react.dev）](https://react.dev/learn/you-might-not-need-an-effect)
- [Components and Hooks must be pure（react.dev）](https://react.dev/reference/rules/components-and-hooks-must-be-pure)
- [Why Do React Hooks Rely on Call Order?（overreacted）](https://overreacted.io/why-do-hooks-rely-on-call-order/)
- [A Complete Guide to useEffect（overreacted）](https://overreacted.io/a-complete-guide-to-useeffect/)
- [Redux Style Guide](https://redux.js.org/style-guide/)
- [Practice with no store actions（Zustand）](https://zustand.docs.pmnd.rs/learn/guides/practice-with-no-store-actions)
- [Creating Query Abstractions（TkDodo）](https://tkdodo.eu/blog/creating-query-abstractions)
- [Modularizing React Applications with Established UI Patterns（martinfowler.com）](https://martinfowler.com/articles/modularizing-react-apps.html)
- [Explicit Design, Part 5. App Composition（Alex Bespoyasov）](https://dev.to/bespoyasov/explicit-design-part-5-app-composition-4nod)
- [Path To A Clean(er) React Architecture Part 7: Domain Logic（Johannes Kettmann）](https://dev.to/jkettmann/path-to-a-cleaner-react-architecture-part-7-domain-logic-lg)
- [React Behaviour パターン（Zenn）](https://zenn.dev/hotari/articles/9638270d213605)
- [How to test custom React hooks（Kent C. Dodds）](https://kentcdodds.com/blog/how-to-test-custom-react-hooks)
- [bluesky-social/social-app](https://github.com/bluesky-social/social-app)、[excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)、[mastodon/mastodon](https://github.com/mastodon/mastodon)、[twentyhq/twenty](https://github.com/twentyhq/twenty)、[calcom/cal.com](https://github.com/calcom/cal.com)、[alan2207/bulletproof-react](https://github.com/alan2207/bulletproof-react)
