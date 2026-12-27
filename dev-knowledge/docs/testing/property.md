---
title: プロパティベーステストは入力の範囲と常に成立する性質を組にする
sidebar_label: プロパティベーステスト
sidebar_position: 23
tags: [testing, property-based-testing, typescript, fast-check]
---

## TL;DR

- プロパティテスト（property-based testing、PBT）は、入力の作り方とすべての対象入力に期待する性質を記述し、生成した具体例で反例を探す。
- 失敗したら縮小された例で原因を調べる。性質が緩すぎると、誤った実装も通る。

## 概要・対象

小計からクーポン額を引き、余った割引は捨てる。金額は 0〜100,000 円の整数。送料・税・返金は含めない。小計 800 円に 100 円引きなら 700 円だが、この 1 例だけでは過剰な割引を見逃す。

## 仕組み・仕様

### 失敗を再現する

空の作業用ディレクトリで Node.js 24 と pnpm を使う。以下は fast-check 4.11.1 で確認した例だ。

```bash
pnpm init
pnpm add -D fast-check@4.11.1
```

`property.mts` に次を保存し、`node property.mts` で実行する。最初は意図的に下限の処理を抜いてある。

```ts
import fc from 'fast-check'
import assert from 'node:assert/strict'

function payable(total: number, coupon: number) {
  return total - coupon
}

const yen = fc.integer({ min: 0, max: 100_000 })
const bounded = fc.property(yen, yen, (total, coupon) => {
  const result = payable(total, coupon)
  assert.ok(result >= 0 && result <= total)
})
fc.assert(bounded, { seed: 42, numRuns: 100 })
```

`yen` は値の生成と失敗時の縮小に使う。`fc.property` は小計と割引額を別々に受け取り、`fc.assert` が性質を検査する。上の条件では 2 回目で失敗し、18 回の縮小を経て次の反例が残った。

```text
Counterexample: [0,1]
```

小計 0 円に 1 円引きを適用すると −1 円になる。縮小（shrinking）は失敗を保ちながら例を単純化する処理で、全入力での最小性までは保証しない。実行ログの `seed` と `path` を同じ版・生成器の `fc.assert` に渡せば縮小後の失敗を再現できる。

### 修正後に、検査の弱さも試す

`payable` の戻り値を `Math.max(0, total - coupon)` にすると 100 回を通過する。しかし `return 0` にしても元の検査は通る。範囲の制約は「割引なしなら小計と同額」を含んでいない。次を追加する。

```ts
assert.equal(payable(0, 1), 0)
assert.equal(payable(800, 100), 700)
fc.assert(fc.property(yen, total => {
  assert.equal(payable(total, 0), total)
}))
```

| 性質の候補 | 言える前提 | 見逃す例 |
| --- | --- | --- |
| 割引が増えても請求額は増えない | 他の条件が同じ | ずっと 0 円 |
| 十分な割引なら 0 円 | 上限や最低支払額がない | 割引が小さい場合の誤り |
| 割引 0 円なら小計と一致 | 手数料なし | 割引を常に無視する実装 |

## 使いどころ・注意点

発見した反例は業務意図が分かる固定例にも残す。例示用に固定した seed は他の値も探索したい運用では外し、失敗ログを保存する。試行の成功は数学的な証明にはならない。

有効な注文だけを試すなら、商品とその商品の上限以内の数量を組にして生成する。大量の候補を後から除外すると、試行を使い切る前に破棄回数の上限に達し得る。無効入力で拒否される性質は別に定義する。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [例示・パラメータ化テスト](./examples.md) ｜ [メタモルフィックテスト](./metamorphic.md) ｜ [ファズテスト](./fuzz.md) ｜ [モデルベーステスト](./model.md)

## 参考

- [fast-check — What is Property-Based Testing?](https://fast-check.dev/docs/introduction/what-is-property-based-testing/)
- [fast-check — Parameters（seed、path、numRuns）](https://fast-check.dev/docs/api/interfaces/Parameters/)
