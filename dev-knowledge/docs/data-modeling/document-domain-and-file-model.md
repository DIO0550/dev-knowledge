---
title: ドキュメントの編集ルールと保存形式を分けて考える
sidebar_label: 文書のドメインモデルと保存型
tags: [data-modeling, ddd, domain-model, typescript, swift]
---

## TL;DR

- 仕様書エディタで「参照先の章を消せるか」を判断する `Document` はドメインモデルの候補になる。V1 のファイルにどんな項目があるかを表す `DocumentFileV1` は永続化モデルに当たる。
- ファイルの読み書きを編集処理から切り離しても、編集用の型をそのまま保存に使える。保存専用の型を作るかは別に判断する。
- 型の構造が同じでも、編集機能とファイルの互換性を独立して管理したいなら、保存型を分ける価値がある。

## 背景・射程

仕様書エディタで「ログイン機能」の文書を開き、章を選んで削除する。次の三つの操作はいずれも画面上では「文書」に対する操作に見える。

| 操作 | 知っておく必要があること | 担当する型の例 |
| --- | --- | --- |
| 「認証」章を削除する | 他の章から参照されている章の削除を許すか | `Document` |
| 「認証」章を選択する | このウィンドウでどの章を表示しているか | `EditorSession` |
| 昔のファイルを開く | V1 では文書タイトルが `name` に入っていること | `DocumentFileV1` と読み込み処理 |

ここでいうドメインは、利用者が仕様書を作成し、編集する際の概念とルールを指す。その概念をコードで表したものがドメインモデルだ。永続化モデルは保存したデータを後から読み戻すための構造を指す。同じファイルでも、汎用テキストエディタなら編集対象は文字列であり、章同士の参照を理解する必要はない。

## 判断軸・比較

### 一つの章だけでは判断できない操作を探す

次の仕様書では、章の削除によるリンク切れを禁止しているとする。

```text
ログイン機能
├─ 認証       id = auth
└─ 画面遷移   参照先 = auth

「認証」を削除 → 「画面遷移」から参照中のため拒否
参照を外す     → 「認証」を削除できる
```

「認証」章を単独で渡されても、ほかの章から参照されているか分からない。文書全体を受け取る削除処理にすれば、他の章からの参照を調べ、削除後もリンク先が残ることを保証できる。

<details>
<summary>TypeScript の例で、削除後に残る章の参照を調べる</summary>

```ts
type Section = Readonly<{ id: string; references: readonly string[] }>;
type Document = Readonly<{ title: string; sections: readonly Section[] }>;

export function removeSection(doc: Document, id: string) {
  const remaining = doc.sections.filter(section => section.id !== id);
  if (remaining.length === doc.sections.length) {
    return { ok: false, error: "SectionNotFound" } as const;
  }
  if (remaining.some(section => section.references.includes(id))) {
    return { ok: false, error: "SectionInUse" } as const;
  }
  return { ok: true, value: { ...doc, sections: remaining } } as const;
}
```

この例は章 ID の一意性を生成時に確認済みとする。削除後に残る章だけを確認するので、削除対象の自己参照は妨げにならない。ボタン、ショートカット、一括編集のどこからでも同じルールを適用できる。

</details>

文書内の変更を一つの入口から行い、操作ごとにこの整合性を保証するなら、DDD では `Document` が集約ルートの候補になる。逆に、一つのファイルが独立して編集できる複数の図を格納していて、図をまたぐ制約がなければ、図ごとに集約を分けられる。保存するファイル数だけでは決められない。

### ファイルの操作とデータの型を別々に決める

Apple の SwiftUI 公式サンプルでは `ChecklistDocument` が読み書きを担当し、項目の集まりを `Checklist` が表す。読み込み時は JSON を直接 `Checklist` にデコードし、書き出しにも `Checklist` のスナップショットを使う。

```text
ファイルの読み書き担当    ChecklistDocument
読み込んだ内容の型        Checklist
保存時に渡す内容の型      Checklist
```

`ChecklistDocument` と `Checklist` が二つあることだけを見て「保存専用のデータ型がある」とは判断できない。**読み書きの担当**と**変換前後のデータ型**をそれぞれ確認する。

| 実装 | 実際に分けているもの | 設計に生かせる点 |
| --- | --- | --- |
| ProseMirror | 文書の木構造に対して、各ノードがどんな子を持てるかをスキーマで定める | 段落内に置ける要素の制限は、編集中にも必要なルールになる |
| tldraw | 図形・ページ・接続情報を `document`、選択やカメラ位置を `session` に区分する。図形の削除時には関連する接続情報も取り除く | 選択状態を保存しても、共有する図の一部にする必要はない |
| JupyterLab | `IModel` が内容と変更通知を担い、`IContext` が保存や復元を仲介する。同じファイルをノートブックとしてもテキストとしても開ける | どのモデルが必要かは利用者の編集操作によって変わる |

これらは文書を扱う実装例で、各製品が DDD を採用しているという意味ではない。

## 指針

### 同じ構造の型を二つ作るか

保存済みのファイルが `{ title: "ログイン機能" }` で、編集側でも同じ値を使っているとする。次の変更を想像すると判断しやすい。

| 変更の予定 | 選択と理由 |
| --- | --- |
| 読み込んだ値を検証し、同じ項目だけを編集・保存する | 型を兼用できる。全項目をそのままコピーするだけの変換を省ける |
| 編集側に参照検索用の索引を追加する | 保存項目を明示する。再計算できる索引がファイルへ紛れ込むのを防ぐ |
| 編集側の `title` を `heading` に変えるが、ファイルは `title` のままにする | 保存型を固定し、変換関数で名前を対応付ける。ファイルの版を上げずに済む |
| 保存形式の改訂そのものを比較・変換するツールを作る | V1 と V2 の差や変換時の情報損失が利用者の関心事になる。版ごとの仕様がドメインになり得る |

TypeScript は構造で型の互換性を判断する。同じ形の型に別名を付けても相互代入は防げない。入力を検査する関数と保存項目を選ぶ関数を通す設計にし、検証済みの値だけを受け取りたい場合は [Brand 型で生成経路を限定する](../typescript/Brand型はunique-symbolとMappedTypeで代入不可を保証する.md) 方法もある。

### 保存形式に規定されたルールもドメインになり得る

OpenAPI 3.1.1 では、指定した `operationId` は API 全体で一意である必要がある。YAML でも JSON でも条件は同じだ。API 仕様書エディタで操作を複製したときに重複を検出したいなら、この検査は保存時だけでなく編集時にも使う。一般的な YAML パーサーに任せても、二つの操作が同じ ID を持つことは検出できない。

## まとめ

「保存形式を変えても残る編集ルールは何か」と「編集側を変えても固定したいファイルの約束は何か」を問い分ける。前者はドメイン、後者は保存型を設計する手がかりになる。

## 続けて読む

- [旧ファイルを開くときのマイグレーションと保存方針](./document-file-migration.md)
- [domain と models を分ける判断基準](./document-model-folders.md)
- [編集中の一時状態をドメインとして扱うべきか](./編集中の一時状態draftとboundsをドメインとして扱うべきか.md)

## 参考

- Martin Fowler [Domain Model](https://martinfowler.com/eaaCatalog/domainModel.html) ／ [DDD Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html)
- Apple [Building a document-based app with SwiftUI](https://developer.apple.com/documentation/swiftui/building-a-document-based-app-with-swiftui)
- [ProseMirror Guide — Schemas](https://prosemirror.net/docs/guide/#schema)
- [OpenAPI Specification 3.1.1 — Operation Object](https://spec.openapis.org/oas/v3.1.1.html#operation-object)
- tldraw [Persistence](https://tldraw.dev/sdk-features/persistence) ／ [Side effects](https://tldraw.dev/sdk-features/side-effects)
- JupyterLab [Documents](https://jupyterlab.readthedocs.io/en/stable/extension/documents.html)
- TypeScript [Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility.html)
