---
title: 旧版の文書を読み込み時に移行し、保存する版を明示する
sidebar_label: 文書ファイルのマイグレーション
tags: [typescript, migration, domain-modeling, mapper, architecture]
---

## TL;DR

- 旧ファイルを開くときは、版と構造を確かめ、メモリ上で現行形式に変換してから編集ルールを適用する。ディスク上のファイルを更新するタイミングは別に決める。
- マイグレーションがあっても、現行の保存型と編集用の型は兼用できる。両者の変更理由が違うなら、現行の保存型も独立させる。
- 対応していない版を既知の形式として保存すると情報を失い得る。読み込みを止めるか、読み取り専用にする。

## 背景・射程

仕様書エディタで、タイトルの保存キーを `name` から `title` に変更する。ここでは項目が版とタイトルだけの小さなファイルを使う。章などを含む実ファイルでは、それらも検証と変換の対象になる。

```yaml
# 旧アプリが保存した V1
version: 1
name: ログイン機能
```

```yaml
# 新アプリが保存する V2
version: 2
title: ログイン機能
```

アプリのリリース番号とファイルの版は独立している。編集画面の表示名を変更するだけなら、ファイル側は `name` のままでもよい。V1 しか配布していない段階で、仮の V2 や V3 を定義する必要もない。

## 判断軸・比較

### マイグレーションを持つ二つの実装

| 実装 | 旧形式をどう扱うか | 変換後に何を使うか |
| --- | --- | --- |
| tldraw | テキスト図形の `align` を `textAlign` に改名し、別の移行で `text` を `richText` に変換する | 保存用の `SerializedStore<R>` は編集用ストアとレコード型 `R` を共有する。スナップショットにはスキーマ情報も加わる |
| Jupyter | `nbformat` の V3 → V4 変換で複数のワークシートを一つのセル列にまとめ、見出しセルを Markdown セルに変える | JupyterLab の編集用 `NotebookModel` は `fromJSON` と `toJSON` で入出力用の `INotebookContent` と変換する |

tldraw が共有するのは個々のレコード型だ。ストア全体が保存ファイルと同じ型という意味ではない。JupyterLab では、旧版を変換したことと次回保存時に使う版を利用者に知らせる処理も確認できる。

自分のアプリでも、現行の保存形式を `{ version: 2, data: Document }` と定めれば、外側で版を管理しながら中身の型を兼用できる。この場合、`Document` に必須項目を足すと既存の V2 にその項目がない問題が生じる。互換性のために既定値を決めるか、保存仕様を変えるかを検討する。

### 変換の根拠をたどる

```text
開く
  YAML の文字列
    ↓ YAML を解析し、版ごとに構造を検証
  V1 なら name を title に移す
  V2 ならそのまま使う
    ↓ 現行の保存形式（V2）
  Document.create でタイトルを検証
    ↓
  編集中の Document

保存する
  Document → V2 の項目を選ぶ → YAML に変換 → 書き込み
```

| 変換 | 判断の根拠 | 担当する処理 |
| --- | --- | --- |
| YAML の文字列を解析する | 字句や構文の規則 | ファイルの読み取り |
| V1 の `name` を V2 の `title` に移す | 過去に配布したファイル仕様 | 保存形式のマイグレーション |
| タイトルが空白だけの文書を拒否する | 新規作成・改名・読み込みで共有する文書のルール | ドメインモデルでの文書の生成 |
| V2 の値を取り出して `Document.create` を呼ぶ | 保存型と編集用の型の対応 | 保存型と編集用の型を対応付ける Mapper |

例えば旧版の申請書に承認記録がないとき、単に `approved: true` を補うと「承認済み」の文書が増えてしまう。何を承認の根拠にするかは業務ルールなので、ドメイン側で定義し、移行処理から利用する。判断材料が足りない文書を要確認として扱う設計もある。

## 指針

### 版ごとの検証と文書の検証を分ける

V1 の `name` が空白だけの文字列だった場合を考える。文字列なので V1 の検査を通り、V2 の `title` にもそのまま移せる。しかし、現在のアプリが空白だけのタイトルを禁止していれば、文書を作る段階で失敗する。

どの段階で失敗したかが分かれば、利用者に案内する内容も変わる。例えば、解析できないファイルなら形式の確認を促す。タイトルだけが問題なら、読み込んだ値を保持したまま新しいタイトルの入力を求め、もう一度文書を作ればよい。

<details>
<summary>TypeScript の実装例を開く（V1・V2 の検証、移行、編集用の型への変換）</summary>

以下のコードは TypeScript 5.6（ES2022）を想定し、順に一つのモジュールとして読める。入力は YAML パーサーが返した、文字列をキーに持つ通常のデータを想定する。`as DocumentFileV1` と書くだけでは実行時の検査にならない。

```ts
type DocumentFileV1 = Readonly<{ version: 1; name: string }>;
type DocumentFileV2 = Readonly<{ version: 2; title: string }>;

export function migrateV1ToV2(file: DocumentFileV1): DocumentFileV2 {
  return { version: 2, title: file.name };
}

function hasOnlyKeys(raw: object, field: string) {
  const keys = Object.keys(raw);
  if (keys.length !== 2) {
    return false;
  }
  return keys.includes("version") && keys.includes(field);
}

export function readFileData(raw: unknown) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return "InvalidFile";
  }
  if (!("version" in raw) || !Number.isInteger(raw.version)) {
    return "InvalidFile";
  }

  switch (raw.version) {
    case 1:
      if (!("name" in raw) || typeof raw.name !== "string") {
        return "InvalidFile";
      }
      if (!hasOnlyKeys(raw, "name")) {
        return "UnexpectedField";
      }
      return migrateV1ToV2({ version: 1, name: raw.name });
    case 2:
      if (!("title" in raw) || typeof raw.title !== "string") {
        return "InvalidFile";
      }
      if (!hasOnlyKeys(raw, "title")) {
        return "UnexpectedField";
      }
      return { version: 2, title: raw.title } as const;
    default:
      return "UnsupportedVersion";
  }
}
```

この例では許可するキーを二つに限定し、未知の項目を黙って捨てない。

次に現行形式から文書を作り、保存するときは出力する項目を明示する。

```ts
type Document = Readonly<{ title: string }>;

const Document = {
  create(title: string): Document | "BlankTitle" {
    if (title.trim().length === 0) {
      return "BlankTitle";
    }
    return { title };
  },
};

export function openDocument(raw: unknown) {
  const file = readFileData(raw);
  if (typeof file === "string") {
    return { ok: false, error: file } as const;
  }
  const doc = Document.create(file.title);
  if (typeof doc === "string") {
    return { ok: false, error: doc } as const;
  }
  return { ok: true, value: doc } as const;
}

export function toFile(doc: Document): DocumentFileV2 {
  return { version: 2, title: doc.title };
}
```

`migrateV1ToV2` は旧形式と新形式だけを知る。`Document.create` は入力が V1、V2、新規作成のどれかを知らずに同じ判断をする。`toFile` で項目を列挙すれば、後で編集用の索引を追加しても保存されない。

</details>

### 開く操作と上書きする操作を分ける

ここでは V1 を開いても元のファイルは書き換えず、保存時に V2 を出力する。旧アプリでも開く必要があるなら、初回は「V2 として別名で保存」を提示する。V1 への書き戻しも保証するなら、逆変換できない編集をどう伝えるかまで決める。単に `version` を 1 に戻すだけでは V1 の読込処理は `name` を見つけられない。

保存するときは、未知の項目やコメントを残す必要も確認する。拡張項目を許す仕様なら、編集しなかった項目も読み戻して保存できる仕組みが要る。YAML のコメントや書式を維持したい場合、値だけを取り出して新しいファイルを組み立てると、その情報が失われる。

| 確かめる入力・操作 | 期待する結果 |
| --- | --- |
| V1 の `name: ログイン機能` と V2 の `title: ログイン機能` を開く | 同じ編集用の値になる。V2 に V1 用の改名は適用しない |
| V1 で `name` が数値、または版が欠落 | `InvalidFile`。V1 と推測して読み進めない |
| V1 の `name` が空白だけの文字列 | 形式の変換は成功し、文書の生成時に `BlankTitle` になる |
| 未対応の `version: 3`、または既知の版に未知の項目がある | `UnsupportedVersion` または `UnexpectedField`。保存へ進まない |
| V1 を開いて閉じる | 元ファイルの内容が変わらない |
| V1 を開き、V2 として保存して再度開く | 編集内容が同じで、保存データに旧キー `name` が残らない |

将来 V3 が必要になったら、V1 → V2 の入力例と期待値を残し、V2 → V3 を追加する。各段階のテストに加え、最古の対応ファイルを現行版で読み直すテストを持つ。過去の型を現行型から `Pick` などで導出すると、現行型を変えた瞬間に過去の契約まで変わり得る。

## まとめ

「旧版を読める」「現行のルールで編集できる」「旧アプリで再び開ける」は別々の保証だ。必要な保証を決めてから、保存型の共有範囲と書き込み方を選ぶ。

## 続けて読む

- [編集用のドキュメントと保存型を分ける基準](./document-domain-and-file-model.md)
- [domain と models の分け方と移行処理の置き場所](./document-model-folders.md)

## 参考

- tldraw [Store の保存型と読み込み処理](https://github.com/tldraw/tldraw/blob/4ef85f2787670b6eaaf5e4f94786dac1bac9bd93/packages/store/src/lib/Store.ts) ／ [テキスト図形の移行処理](https://github.com/tldraw/tldraw/blob/4ef85f2787670b6eaaf5e4f94786dac1bac9bd93/packages/tlschema/src/shapes/TLTextShape.ts)
- Jupyter [nbformat の変換 API](https://nbformat.readthedocs.io/en/latest/api.html) ／ [V3 から V4 への変換](https://github.com/jupyter/nbformat/blob/cfb73afdd2a7f358953f2a34f747fd0d0e9d6288/nbformat/v4/convert.py)
- JupyterLab [NotebookModel の入出力と保存時の版の案内](https://github.com/jupyterlab/jupyterlab/blob/88e8203f85997960fa3f6f0a20b7eb7e6921bf49/packages/notebook/src/model.ts)
- TypeScript [Everyday Types — Type Assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions)
