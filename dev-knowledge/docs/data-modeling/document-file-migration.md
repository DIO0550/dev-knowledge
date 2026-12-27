---
title: 旧形式の文書を読み込み時に移行し、保存時のバージョンを明示する
sidebar_label: 文書ファイルのマイグレーション
tags: [typescript, migration, domain-modeling, mapper, architecture]
---

## TL;DR

- 旧ファイルを開くときは、ファイル形式のバージョンとデータ構造を確かめ、メモリ上で現行形式に変換してから編集ルールを適用する。ディスク上のファイルを更新するタイミングは別に決める。
- マイグレーションがあっても、現行の保存型と編集用の型は兼用できる。両者の変更理由が違うなら、現行の保存型も独立させる。
- 未対応のバージョンのファイルを既知の形式として保存すると情報を失い得る。読み込みを止めるか、読み取り専用にする。

## 背景・射程

仕様書エディタで、タイトルの保存キーを `name` から `title` に変更する。ここではファイル形式のバージョン（`version`）とタイトルだけを保存する小さなファイルを使う。章などを含む実ファイルでは、それらも検証と変換の対象になる。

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

アプリのバージョンとファイル形式のバージョンは独立している。編集画面の表示名を変更するだけなら、ファイル側は `name` のままでもよい。V1 しか配布していない段階で、仮の V2 や V3 を定義する必要もない。

## 判断軸・比較

### 「開く」処理はどこで何を呼ぶか

保存を担当するモジュールに「ファイルを読み、編集できる文書を返す」入口を用意する。ここではその入口を `openDocument` と呼ぶ。YAML を解析した後、どの順で処理を呼び出すかを追ってみる。

```text
YAML を解析した値（未検証）
  ↓
decodeFile（V1 または V2 を検査）
  ↓
toCurrent
  ├─ V1 なら migrateV1ToV2 を呼ぶ
  └─ V2 ならそのまま返す
  ↓
DocumentMapper.toDomain
  ├─ V2 の title を取り出す
  └─ Document.create(title) を呼ぶ
  ↓
文書、または生成エラー
```

`toCurrent` までの処理は、ファイルの仕様だけで書ける。`DocumentMapper.toDomain` が保存用の値とドメインの間をつなぎ、`Document.create` が今のルールで文書を作れるか判定する。呼び出す順番を管理する `openDocument` が、タイトルの条件をもう一度検査する必要はない。

| 処理 | 知っていること | 知らずに済むこと |
| --- | --- | --- |
| 構造を検査する `decodeFile` | 対応するバージョン、必須のキーと値の型 | タイトルが業務上有効か |
| V1 を V2 に移行する `migrateV1ToV2` | V1 の `name` と V2 の `title` が対応すること | 文書の作り方、ファイルのパス |
| 変換する `DocumentMapper` | V2 のどの値を文書の生成処理に渡すか | V1 の読み方 |
| 文書を作る `Document.create` | タイトルが空白だけなら拒否すること | YAML の構文、ファイル形式のバージョン、旧キー |

### V1 のドメインモデルも用意するのか

`name` が `title` に変わっても、利用者にとっては同じ表題だ。このため、V1 のファイル仕様を `DocumentFileV1` として残しても、編集用の `DocumentV1` を再現する必要はない。V1 と V2 の違いを保存側で吸収すれば、新規作成と読み込みで一つの `Document` を使える。

ただし、V1 には承認記録がなく、V2 では承認状態が必須なら、項目名の置き換えだけでは決まらない。次のように判断を分ける。

1. 読み込み側が旧ファイルから「承認記録なし」という事実を取り出す。
2. ドメイン側が「記録なしで承認済みと扱えるか」を判定する。例えば業務規則に従い「要確認」を返す。
3. 読み込み側がその結果を反映する。判断材料が足りなければ、変換を止めて利用者に確認する。

このとき、ドメインの判定に渡すのは承認の根拠になる情報だ。`version === 1` という判定をドメインの承認ルールに含めずに済む。

## 指針

### バージョンごとの構造の検査と文書の検証を分ける

V1 の `name` が空白だけの文字列だった場合を考える。文字列なので V1 の検査を通り、V2 の `title` にもそのまま移せる。しかし、現在のアプリが空白だけのタイトルを禁止していれば、文書を作る段階で失敗する。

どの段階で失敗したかが分かれば、利用者に案内する内容も変わる。例えば、解析できないファイルなら形式の確認を促す。タイトルだけが問題なら、読み込んだ値を保持したまま新しいタイトルの入力を求め、もう一度文書を作ればよい。

<details>
<summary>TypeScript の実装例を開く（V1・V2 の検証、移行、編集用の型への変換）</summary>

以下のコードは TypeScript 5.6（ES2022）を想定し、順に一つのモジュールとして読める。ファイル I/O と YAML の構文解析は省き、パーサーから受け取った値を `openDocument` に渡す。`as DocumentFileV1` と書くだけでは実行時の検査にならない。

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

type FileData = DocumentFileV1 | DocumentFileV2;
type ReadError = "InvalidFile" | "UnexpectedField" | "UnsupportedVersion";

export function decodeFile(raw: unknown): FileData | ReadError {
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
      return { version: 1, name: raw.name };
    case 2:
      if (!("title" in raw) || typeof raw.title !== "string") {
        return "InvalidFile";
      }
      if (!hasOnlyKeys(raw, "title")) {
        return "UnexpectedField";
      }
      return { version: 2, title: raw.title };
    default:
      return "UnsupportedVersion";
  }
}

export function toCurrent(file: FileData): DocumentFileV2 {
  if (file.version === 1) {
    return migrateV1ToV2(file);
  }
  return file;
}
```

この例では許可するキーを二つに限定し、未知の項目を黙って捨てない。

次に現行形式から文書を作る。TypeScript は型の構造で代入の可否を判断するため、`title` がどちらも単なる文字列なら、V2 の値をそのまま `Document` として使えてしまう。ここでは検査を通った文字列だけに [Brand 型](../typescript/Brand型はunique-symbolとMappedTypeで代入不可を保証する.md) の印を付け、変換を飛ばすとコンパイルエラーになるようにした。

```ts
declare const validTitle: unique symbol;
type DocumentTitle = string & { readonly [validTitle]: true };
type Document = Readonly<{ title: DocumentTitle }>;

export const Document = {
  create(title: string): Document | "BlankTitle" {
    if (title.trim().length === 0) {
      return "BlankTitle";
    }
    return { title: title as DocumentTitle };
  },
};

export const DocumentMapper = {
  toDomain(file: DocumentFileV2) {
    return Document.create(file.title);
  },
  toFile(doc: Document): DocumentFileV2 {
    return { version: 2, title: doc.title };
  },
};

export function openDocument(raw: unknown) {
  const file = decodeFile(raw);
  if (typeof file === "string") {
    return { ok: false, error: file } as const;
  }

  const current = toCurrent(file);
  const doc = DocumentMapper.toDomain(current);
  if (typeof doc === "string") {
    return { ok: false, error: doc } as const;
  }
  return { ok: true, value: doc } as const;
}
```

`migrateV1ToV2` は旧形式と新形式だけを知る。`Document.create` は入力が V1、V2、新規作成のどれかを知らずに同じ判断をする。`DocumentMapper.toFile` で項目を列挙すれば、後で編集用の索引を追加しても保存されない。

</details>

### 開く操作と上書きする操作を分ける

ここでは V1 を開いても元のファイルは書き換えず、保存時に V2 を出力する。旧アプリでも開く必要があるなら、初回は「V2 として別名で保存」を提示する。V1 への書き戻しも保証するなら、逆変換できない編集をどう伝えるかまで決める。単に `version` を 1 に戻すだけでは V1 の読込処理は `name` を見つけられない。

保存するときは、未知の項目やコメントを残す必要も確認する。拡張項目を許す仕様なら、編集しなかった項目も読み戻して保存できる仕組みが要る。YAML のコメントや書式を維持したい場合、値だけを取り出して新しいファイルを組み立てると、その情報が失われる。

| 確かめる入力・操作 | 期待する結果 |
| --- | --- |
| V1 の `name: ログイン機能` と V2 の `title: ログイン機能` を開く | 同じ編集用の値になる。V2 に V1 用の改名は適用しない |
| V1 で `name` が数値、または `version` が欠落 | `InvalidFile`。V1 と推測して読み進めない |
| V1 の `name` が空白だけの文字列 | 形式の変換は成功し、文書の生成時に `BlankTitle` になる |
| 未対応の `version: 3`、または対応するバージョンに未知の項目がある | `UnsupportedVersion` または `UnexpectedField`。保存へ進まない |
| V1 を開いて閉じる | 元ファイルの内容が変わらない |
| V1 を開き、V2 として保存して再度開く | 編集内容が同じで、保存データに旧キー `name` が残らない |

将来 V3 が必要になったら、V1 → V2 の入力例と期待値を残し、V2 → V3 を追加する。各段階のテストに加え、対応する最も古いバージョンのファイルを現行アプリで読み込めることもテストする。過去の型を現行型から `Pick` などで導出すると、現行型を変えた瞬間に過去の契約まで変わり得る。

### 現行の保存型を独立させるかは実装によって異なる

| 実装 | 旧形式をどう扱うか | 変換後に何を使うか |
| --- | --- | --- |
| tldraw | テキスト図形の `align` を `textAlign` に改名し、別の移行で `text` を `richText` に変換する | 保存用の `SerializedStore<R>` は編集用ストアとレコード型 `R` を共有する。スナップショットにはスキーマ情報も加わる |
| Jupyter | `nbformat` の V3 → V4 変換で複数のワークシートを一つのセル列にまとめ、見出しセルを Markdown セルに変える | JupyterLab の編集用 `NotebookModel` は `fromJSON` と `toJSON` で入出力用の `INotebookContent` と変換する |

tldraw が共有するのは個々のレコード型だ。ストア全体が保存ファイルと同じ型という意味ではない。JupyterLab では、旧形式のファイルを変換したことと、次回の保存に使うファイル形式のバージョンを利用者に知らせる処理も確認できる。

自分のアプリでも、現行の保存形式を `{ version: 2, data: Document }` と定めれば、外側でファイル形式のバージョンを管理しながら中身の型を兼用できる。この場合、`Document` に必須項目を足すと既存の V2 にその項目がない問題が生じる。互換性のために既定値を決めるか、保存仕様を変えるかを検討する。

## まとめ

「旧形式のファイルを読める」「現行のルールで編集できる」「旧アプリで再び開ける」は別々の保証だ。必要な保証を決めてから、保存型の共有範囲と書き込み方を選ぶ。

## 続けて読む

- [マイグレーションで得た保存型からドメインモデルを作る理由](./document-domain-and-file-model.md)
- [domain と models の分け方と移行処理の置き場所](./document-model-folders.md)

## 参考

- tldraw [Store の保存型と読み込み処理](https://github.com/tldraw/tldraw/blob/4ef85f2787670b6eaaf5e4f94786dac1bac9bd93/packages/store/src/lib/Store.ts) ／ [テキスト図形の移行処理](https://github.com/tldraw/tldraw/blob/4ef85f2787670b6eaaf5e4f94786dac1bac9bd93/packages/tlschema/src/shapes/TLTextShape.ts)
- Jupyter [nbformat の変換 API](https://nbformat.readthedocs.io/en/latest/api.html) ／ [V3 から V4 への変換](https://github.com/jupyter/nbformat/blob/cfb73afdd2a7f358953f2a34f747fd0d0e9d6288/nbformat/v4/convert.py)
- JupyterLab [NotebookModel の入出力と保存時のバージョンの案内](https://github.com/jupyterlab/jupyterlab/blob/88e8203f85997960fa3f6f0a20b7eb7e6921bf49/packages/notebook/src/model.ts)
- TypeScript [Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility.html) ／ [Everyday Types — Type Assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions)
