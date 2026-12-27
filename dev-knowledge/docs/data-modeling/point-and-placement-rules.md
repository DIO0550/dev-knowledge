---
title: 座標の正しさは Point が守り、配置の可否は図形と用紙で決める
sidebar_label: Point と配置ルールの境界
tags: [ddd, value-object, canvas-editor, domain-modeling, typescript]
---

## TL;DR

- 図面の座標に固有の単位や精度があり、複数の編集操作が頼るなら、`Point` を `domains/geometry/` に置く理由がある。
- 図面上のどこでも成り立つ条件は座標型に、図形の大きさや用紙に依存する条件は配置の操作に持たせる。
- 同じ形の数値でも画面と図面では原点や単位が違う。変換前の座標をそのまま渡せないよう型を分けると、ズーム時の取り違えを検出できる。

## 背景・射程

幅 100、高さ 80 の用紙に、幅 20、高さ 10 の付箋を置く。座標は左上が原点で、右と下が正方向とする。回転はなく、用紙の端にぴったり接する配置は許す。編集領域は用紙の外にも広がり、ドラッグ中は付箋を一時的に外へ出せる。

この仕様で `(90, 20)` は正しい座標だろうか。

| 場面 | 計算 | 結論 |
| --- | --- | --- |
| ドラッグ中の左上を記録する | x と y は有限 | 有効な座標 |
| 幅 20 の付箋を確定する | 右端は 90 + 20 = 110 | 用紙から 10 はみ出すので拒否 |
| 幅 10 の付箋を確定する | 右端は 90 + 10 = 100 | 用紙に収まるので受理 |
| 幅 120 の用紙に幅 20 の付箋を確定する | 右端は 110 | 用紙に収まるので受理 |

同じ座標に対する答えを変えたのは付箋と用紙だ。`Point.create` で用紙内かを判定すると、ドラッグ時に必要な負の座標を失い、しかも右端のはみ出しは見逃す。

## 判断軸・比較

### 座標を作る、変換する、配置を決める

画面のピクセルを図面上の単位に変えるところから追う。画面上で図面の原点が `(20, 10)` にあり、倍率が 2 なら、画面上の `(200, 50)` は図面上で `((200 − 20) ÷ 2, (50 − 10) ÷ 2) = (90, 20)` になる。

```ts
type ScreenPoint = Readonly<{ space: "screen"; x: number; y: number }>

class Point {
  readonly space = "document"

  private constructor(readonly x: number, readonly y: number) {
    Object.freeze(this)
  }

  static create(x: number, y: number): Point | undefined {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return undefined
    }
    return new Point(x, y)
  }

  equals(other: Point): boolean {
    return this.x === other.x && this.y === other.y
  }
}

function toDocument(p: ScreenPoint, origin: ScreenPoint, zoom: number) {
  if (!Number.isFinite(zoom) || zoom <= 0) {
    return undefined
  }
  return Point.create((p.x - origin.x) / zoom, (p.y - origin.y) / zoom)
}
```

`Point.create(-5, 20)` は成功する。等しさは同じ図面座標系での x、y の一致と定めた。別々に生成した点の比較には `equals` を使う。ポインターが「近い」と感じる許容幅はズームで変わるため、選択時の当たり判定で扱う。

### 配置の判定はどこから呼ぶか

次の関数では、寸法はすでに正の有限値として確認済みとする。付箋の左上と右下を調べるだけで、軸に平行な矩形全体が収まるかが決まる。

```ts
type Size = Readonly<{ width: number; height: number }>

function canPlace(at: Point, note: Size, page: Size): boolean {
  if (at.x < 0 || at.y < 0) {
    return false
  }
  if (at.x + note.width > page.width) {
    return false
  }
  return at.y + note.height <= page.height
}
```

| 処理 | 置き場所の例 | その処理が知ること |
| --- | --- | --- |
| `Point.create` と `equals` | `domains/geometry/Point.ts` | 図面座標の表現と等しさ |
| `toDocument` | `editor/viewport/toDocument.ts` | 表示倍率と原点のずれ |
| `canPlace` | `domains/layout/canPlace.ts` | 用紙に収めるという編集仕様 |
| `Document.placeNote` | `domains/document/Document.ts` | 対象の付箋と用紙を取得し、許可されたときだけ位置を更新する |

ドラッグ中は `canPlace` の結果を枠の色に反映できる。確定時は文書側でも現時点の寸法で判定する。キーボード移動や貼り付けでも同じ操作を通せば、ドラッグ処理だけに制約を書いたときの抜け道がなくなる。

### どこまでが汎用の幾何計算か

「矩形 A が矩形 B に収まるか」は幾何計算として再利用できる。「印刷用の付箋は収める。作業用のメモは外に置ける」は編集製品の方針だ。仕様が増えたら前者を `Rect.containsRect` に切り出し、後者を `canPlace` に残す。用紙の外を許す仕様に変わっても、包含判定の数学的な意味は変わらない。

一方、「図面上の座標はすべて 0.5 刻み」という仕様なら、`Point.create` で表現可能な値を絞れる。「Shift を押す間だけ 0.5 刻みに吸着する」なら、キーボード操作の設定を見て入力側で丸める。前者でも変換途中に端数が出るなら、未確定の座標を保持し、丸め方を決めてから確定用の点を作る。

## 指針

実装を選ぶときは、ライブラリに任せられる部分と、製品が決める部分を具体的な値で確かめる。

- Rust の euclid 0.22.14 は `Point2D<T, U>` の `U` に単位を持たせ、画面と図面の混同を型で防げる。単位に別の型を指定したときに効く仕組みだ。付箋を用紙から出せるかは利用側が決める。
- Penpot は `common/src/app/common/geom/` に点と矩形の実装を置く。`point.cljc` には加算や距離計算があり、`rect.cljc` の `make-rect` は数値の幅と高さをそれぞれ最低 0.01 に補正する。これはその実装で選んだ下限だ。幅 0 の選択範囲に意味があるツールに同じ補正を入れると、点や線を面積のある矩形に変えてしまう。

値の補正を決める前に、入力をそのまま残す場面、補正して採用する場面、操作を拒否する場面を分ける。数量で拒否を選ぶ例は [値オブジェクトが守るルール](./value-object-invariants.md)、汎用計算を切り出す時期は [フォルダの分け方](./value-object-folder-structure.md) を参照。

## まとめ

座標を作れたことと、そこに置いてよいことは別々に検証できる。同じ点で付箋の幅だけを変えるテストを書くと、どちらにルールを置くべきかが見える。

## 参考

- [euclid 0.22.14 — 単位による座標系の区別](https://docs.rs/euclid/0.22.14/euclid/)
- [Penpot — point.cljc](https://github.com/penpot/penpot/blob/e5613dd5bbf72645c6eae7a45cc6e086578217f4/common/src/app/common/geom/point.cljc#L93-L220)
- [Penpot — rect.cljc の make-rect](https://github.com/penpot/penpot/blob/e5613dd5bbf72645c6eae7a45cc6e086578217f4/common/src/app/common/geom/rect.cljc#L38-L70)
