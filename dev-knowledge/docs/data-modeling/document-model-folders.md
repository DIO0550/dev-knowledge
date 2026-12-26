---
title: 文書の型を編集用と保存用でフォルダに分ける
sidebar_label: 文書の型とフォルダ構成
tags: [typescript, tauri, swift, folder-structure, architecture, domain-model]
---

## TL;DR

- TypeScript と Tauri で仕様書を編集するなら、編集ルールは `domain/Document.ts`、ファイルの構造は `infra/models/DocumentFileV1.ts` に置くと区別しやすい。
- 同名の `type` と `const` に型と操作をまとめるコンパニオンオブジェクトは両方で使える。所属を決めるのは、その操作がどの仕様に従うかだ。
- Swift の `Models/` が含む範囲はプロジェクトごとに違う。フォルダ名に加えて、ファイルの版や外部ライブラリをどこで参照しているかを見る。

## 背景・射程

「ログイン機能」というタイトルを持つ仕様書を開く。`Document.create` は空白だけのタイトルを拒否し、`DocumentFileV1.is` はファイルに数値の `version: 1` と文字列の `name` があるかを調べる。どちらも「型に付随する検査」だが、前者は新規作成でも使い、後者は旧ファイルの読み込みで使う。

以下は TypeScript 側で YAML を解析して版を移行し、Tauri 経由でファイルの読み書きを行う構成例である。Rust 側のコードを `src-tauri/` に置き、フロントエンドの `src/` 内はアプリの責務に合わせて分ける。

## 判断軸・比較

### Swift の Models フォルダには何が入るか

Apple の SwiftUI 教材には、ロジックやデータを `Models/`、画面を `Views/` にまとめる例がある。Markdown エディタの mktext では、ファイルの読み書きを実装する `MarkdownDocument.swift` と、解析済みの要素やその位置を表す `MarkdownElement.swift` が両方とも `Models/` の下にある。

この構成で見分けやすいのは画面とデータの違いだ。一方、`domain/` と `infra/` を上位に置く構成では、同じ `models/` という名前でも `infra/models/` に入る型は外部とのやり取りに使うものに絞れる。

| 置き場所 | 選ぶ場面 | 注意点 |
| --- | --- | --- |
| `models/` | 小さなアプリで画面とデータを分けたい | 編集用・保存用の区別は型名や依存先から読む |
| `infra/models/` | 永続化する対象が主に文書だけ | `DocumentFileV1` のように保存対象と版を名前に出す |
| `infra/document/models/` | 設定やキャッシュにもそれぞれ保存型がある | 文書の移行処理も `infra/document/` にまとめると追いやすい |
| `infra/document/format/` | 形式ごとの仕様や検証処理を探すことが多い | 同じ型を `models/` と `format/` の両方には置かない |

### コンパニオンオブジェクトはどちらの層にも置ける

TypeScript では同じ名前を型と値に使える。型を使う側は `Document` と書き、値を作る側は `Document.create(...)` と書く。この書き方を保存型にも適用してみる。

```ts
// src/domain/Document.ts
export type Document = Readonly<{ title: string }>;

export const Document = {
  create(title: string): Document | "BlankTitle" {
    if (title.trim().length === 0) {
      return "BlankTitle";
    }
    return { title };
  },
};
```

```ts
// src/infra/models/DocumentFileV1.ts
export type DocumentFileV1 = Readonly<{ version: 1; name: string }>;

export const DocumentFileV1 = {
  is(raw: unknown): raw is DocumentFileV1 {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return false;
    }
    if (!("version" in raw) || raw.version !== 1) {
      return false;
    }
    if (!("name" in raw) || typeof raw.name !== "string") {
      return false;
    }
    const keys = Object.keys(raw);
    if (keys.length !== 2) {
      return false;
    }
    return keys.includes("version") && keys.includes("name");
  },
};
```

この例の V1 は `version` と `name` だけを許す。`{ version: 1, name: " " }` は `DocumentFileV1.is` を通るが、`Document.create` は空白だけのタイトルを拒否する。「読めるファイルだが、このままでは文書を作れない」と利用者に伝えられる。

## 指針

### 最初は V1 だけ置く

```text
src/
├── domain/
│   └── Document.ts
├── application/
│   ├── OpenDocument.ts
│   └── SaveDocument.ts
└── infra/
    ├── models/
    │   └── DocumentFileV1.ts
    ├── mappers/
    │   └── DocumentMapper.ts
    ├── repositories/
    │   └── YamlDocumentRepository.ts
    └── tauri/
        └── FileSystem.ts
```

`OpenDocument` が開く手順を管理し、`YamlDocumentRepository` が読み込みを実装する。`FileSystem` が返すテキストを解析し、`DocumentFileV1.is` で確認した後に Mapper が `name` を `Document.create` に渡す。保存時は Mapper が書き出す項目を選ぶ。型を兼用できて変換がなければ、専用の Mapper は省ける。

上の構成では、二つの型を両方とも知っているのが Mapper だ。V1 の間は次のように書ける。

```ts
// src/infra/mappers/DocumentMapper.ts
import { Document } from "../../domain/Document";
import type { DocumentFileV1 } from "../models/DocumentFileV1";

export const DocumentMapper = {
  toDomain(file: DocumentFileV1) {
    return Document.create(file.name);
  },
  toFile(doc: Document): DocumentFileV1 {
    return { version: 1, name: doc.title };
  },
};
```

`DocumentFileV1` は引数と戻り値の型にだけ使うので `import type` で足りる。一方、`Document` は `create` を呼ぶために実行時にも必要だ。保存キーの `name` はドメインに持ち込まずに済む。

### V2 が必要になったときの差分

保存キーを `name` から `title` に変更するときは、V1 の定義を残したまま次のように変更する。

| ファイル | 変更する内容 |
| --- | --- |
| `infra/models/DocumentFileV1.ts` | 過去の `name` を引き続き読めるように保つ |
| `infra/models/DocumentFileV2.ts` | `title` を要求する型と検査を追加する |
| `infra/migrations/MigrateV1ToV2.ts` | V1 の値から V2 の値を作る純粋関数を追加する |
| `infra/repositories/YamlDocumentRepository.ts` | 読み込み時に版を判定し、V1 にだけ変換を適用する |
| `infra/mappers/DocumentMapper.ts` | V2 と `Document` の対応、保存時に使う版を更新する |
| `domain/Document.ts` | タイトルの意味が同じなら変更は不要 |

### import の向きで確認する

```text
DocumentMapper ─────→ Document
       └────────────→ DocumentFileV2
MigrateV1ToV2 ──────→ DocumentFileV1
       └────────────→ DocumentFileV2
```

矢印は左のモジュールが右の型や関数を参照することを示す。ドメインのテストを動かすのに YAML パーサーや Tauri の起動が必要になったら、`Document` の依存を見直す。ファイルの V1 → V2 変換も、オブジェクトを渡すだけでテストできる。

Rust 側で YAML の解析と移行まで済ませる設計なら、旧版の定義も Rust 側にまとめられる。TypeScript 側は IPC で受け取る値と編集用の型の対応を扱う。ファイルの版と IPC の形式は別々に変更できるため、両言語に同じ移行処理を置く必要はない。

## まとめ

`infra/models/` は小さく始めるときの候補になる。保存形式を変える作業が `infra/` で完結し、文書の編集ルールを `domain/` だけでテストできるかを配置の判断に使う。

## 続けて読む

- [編集用のドキュメントと保存型を分ける基準](./document-domain-and-file-model.md)
- [V1 から V2 への移行と再保存の実装例](./document-file-migration.md)
- [TypeScript で型と同名のコンパニオンを作る](../typescript/companion-objectパターンで型と同名名前空間を統一する.md)
- [Tauri IPC の wire 型と domain 型を分離する](../typescript/wire型とdomain型はadapter境界で分離する.md)

## 参考

- Apple [Import models with Core ML](https://developer.apple.com/tutorials/develop-in-swift/custom-models-with-core-ml)（SwiftUI のフォルダ構成例）
- mktext [MarkdownDocument.swift](https://github.com/jelmersnoeck/mktext/blob/5a4f698d1f40e7ba505a25f3c090cf8c4f9af84a/mktext/Models/MarkdownDocument.swift) ／ [MarkdownElement.swift](https://github.com/jelmersnoeck/mktext/blob/5a4f698d1f40e7ba505a25f3c090cf8c4f9af84a/mktext/Models/MarkdownElement.swift)
- TypeScript [Declaration Merging — 型・値・名前空間の区別](https://www.typescriptlang.org/docs/handbook/declaration-merging.html)
- Tauri v2 [Project Structure](https://v2.tauri.app/start/project-structure/)
