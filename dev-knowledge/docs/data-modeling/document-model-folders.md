---
title: domain と models の使い分けは変更理由から考える
sidebar_label: domain と models の分け方
tags: [architecture, domain-model, folder-structure, data-modeling, swift, typescript]
---

## TL;DR

- `domain/` はアプリが扱う概念とルールの置き場所を示す。`models/` は何かを表現する型をまとめた名前で、ドメインモデルも含み得る。
- 型を分けるか迷ったら、片方だけを変えたい場面を一つ挙げる。ファイルの項目名を変えても編集ルールが変わらないなら、保存型を独立させる理由になる。
- 型を分けることと、フォルダを分けることは別々に決められる。同じ `models/` に二つの型を置くところから始めてもよい。

## 背景・射程

文書の編集に使う `Document` と、保存ファイルを表す `DocumentFileV1` がある。前者を `domain/`、後者を `models/` に入れると、次に `DocumentTitle` を追加するときに迷う。タイトルの制約を表す型も、ドメインに属するモデルの一つだからだ。

ここで決めたいのは、`models/` が何のモデルを集める場所かだ。`domain/models/` なら業務上の概念を表す型、`infra/models/` なら外部とやり取りするデータの型、`presentation/models/` なら画面に表示する値をまとめる、といった使い方ができる。これらを全部作る必要はない。

## 判断軸・比較

### 1. 何が変わったら、この型を直すか

同じ「タイトル」に関する変更を三つ並べる。それぞれ何を変え、何をそのままにしたいかを考える。

| 変更の依頼 | 変えるもの | そのままにしたいもの |
| --- | --- | --- |
| 文書を確定するとき、空白だけのタイトルを禁止したい | 文書を確定できる条件 | 入力途中で一時的に空にできること、既存ファイルの読み方 |
| 保存キーを `name` から `title` に変えたい | 新しい保存型と旧版の読み込み処理 | タイトルの意味と編集操作 |
| 一覧では長いタイトルを省略したい | 一覧に表示する文字列の作り方 | 編集画面とファイルに残る全文 |

例えば一覧の表示用に省略した文字列で文書を上書きすると、次に開いたときにタイトルの末尾が消える。表示時にだけ短くすれば、保存処理に手を入れずに済む。表示用の型を一つ追加するか、表示用の関数だけで済ませるかは、ほかにまとめたい表示項目があるかで決められる。

### 2. 同じ値を受け取っても、許せる状態が違うか

タイトル欄を全選択して削除した瞬間、空文字は自然な入力状態だ。一方、確定済みの文書にはタイトルが必須だとする。旧ファイルではタイトル欄に空文字を保存できたとする。この場合、空文字に対する三つの判断はどれも正しい。

```text
入力欄     空文字を保持できる      → 続けて入力できる
旧ファイル 文字列として読み取れる  → 値を取り出せる
確定文書   タイトルが必要          → 確定を拒否する
```

確定時の検査をキー入力のたびに適用すると、最後の一文字を消せなくなる。逆に、入力できる値をすべて確定時にも許せば、空のまま確定できてしまう。入力途中の値を受け取る場所と、確定した文書を作る場所を区別すれば、どの時点でルールを適用するかが明確になる。

### 3. 分けた型をどこに置くか

| 状況 | 配置例 | この構成で分かること |
| --- | --- | --- |
| 画面とデータを分ければ十分で、保存内容も編集内容と一致する | `views/` と `models/Document` | 画面から独立して文書を扱う場所が分かる。型を兼用できる |
| 入出力の構造が変わり始めたが、関連する型はまだ少ない | `models/Document` と `models/DocumentFileV1` | 型名から用途を区別できる。同じフォルダに置いたまま個別に変更できる |
| 旧版の読み込みや外部 API の変更が編集処理に波及する | `domain/Document` と `infra/models/DocumentFileV1` | 文書のルールと、互換性を保つ対象を別々に追える |
| 文書以外に設定や履歴も独自の版を持つ | `infra/document/format/` と `infra/settings/format/` | 対象ごとに過去の保存型と移行処理をたどれる |

`domain/` と `models/` を同じ階層に置くなら、「このプロジェクトの `models/` は保存用の型だけを扱う」など、対象を説明できるようにする。そこに API 応答や画面表示用の型も集まり始めたら、`persistence/`、`api/`、`presentation/` のように用途を名前に出すと迷いが減る。

## 指針

### フォルダを作る前に、依存の向きを決める

編集ルールとファイルの互換性を独立して保ちたい仕様書エディタを例にする。V1 では `name`、V2 では `title` を保存する。矢印は左側の処理が右側の型を参照する向きを示す。

```text
旧版を移行する処理 ──→ DocumentFileV1、DocumentFileV2
保存型と文書の変換 ──→ DocumentFileV2、Document
文書を確定する処理 ──→ Document、DocumentTitle
```

この改名に必要な情報は、V1 と V2 のファイル仕様にそろっている。移行処理でキーを揃えたら、保存型と文書を対応付ける処理（Mapper）が現行版のタイトルを取り出し、文書の生成処理に渡す。文書を確定する側がファイルの版ごとに分岐する必要はない。

この依存関係をフォルダで表すなら、例えば次のようになる。拡張子は省略した。

```text
domain/
├── Document
└── DocumentTitle
infra/
├── models/
│   ├── DocumentFileV1
│   └── DocumentFileV2
├── migrations/
│   └── MigrateV1ToV2
└── mappers/
    └── DocumentMapper
```

V1 しかない時点では V2 と移行処理を省ける。型を兼用する場合は Mapper も不要なことがある。逆に、フォルダを分けても `Document` が `DocumentFileV1` を直接参照していると、旧版を廃止するたびに編集側を直すことになる。

### Swift の二つの実例を比べる

Apple の SwiftUI 教材には、ロジックやデータを `Models/`、画面を `Views/` にまとめる例がある。Markdown エディタの mktext も、ファイルを読み書きする `MarkdownDocument.swift` と解析済みの要素を表す `MarkdownElement.swift` を同じ `Models/` に置いている。型の役割を分けても、フォルダを共有できる例だ。

一方、Swift の映画検索サンプル iOS Clean Architecture + MVVM では、同じ公開日が三つの形で登場する。

| 置き場所 | 公開日の表現 | その表現が必要な理由 |
| --- | --- | --- |
| `Data/Network/` | API の `release_date` を `String?` として受け取る | 通信相手のキーと日付形式を解釈する |
| `Domain/Entities/` | `Movie.releaseDate` は `Date?` | 文字列の書式を意識せず、日付として扱う |
| `Presentation/` | 一覧項目の `releaseDate` は `String` | 日付を表示用に整形し、未定なら案内文を出す |

API の日付形式だけが変われば通信側の変換を、未定時の文言だけが変われば表示側を直せる。公開日の意味が変わらない限り `Movie` を変更せずに済む。

### 型と操作をまとめる書き方はどの層でも使える

`Document.create` と `DocumentFileV1.is` はどちらも値を検査する。しかし、前者が従うのは確定時のルール、後者が従うのはファイル仕様だ。検査関数を持つことや、コンパニオンオブジェクトにまとめたことだけでは置き場所は決まらない。

<details>
<summary>TypeScript の実装例を開く（コンパニオンオブジェクトと Mapper）</summary>

ここでは V1 だけを扱い、タイトルの検査は `Document.create` にまとめた。型と同じ名前のオブジェクトに、その型に関係する操作をまとめている。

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

`{ version: 1, name: " " }` はファイルの検査を通るが、文書を作るときに `BlankTitle` になる。この二つをつなぐ Mapper は `name` と `title` の対応だけを扱う。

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

</details>

## まとめ

「保存形式だけを変える」「表示文言だけを変える」「確定条件だけを変える」という三つの変更を試す。無関係な型まで直す必要があれば、先に変換の場所と依存関係を見直し、それを読み取れるフォルダ名を選ぶ。

## 続けて読む

- [編集用のドキュメントと保存型を分ける基準](./document-domain-and-file-model.md)
- [V1 から V2 への移行と再保存の実装例](./document-file-migration.md)
- [TypeScript で型と同名のコンパニオンを作る](../typescript/companion-objectパターンで型と同名名前空間を統一する.md)

## 参考

- Martin Fowler [Presentation Domain Data Layering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html) ／ [Data Mapper](https://martinfowler.com/eaaCatalog/dataMapper.html)
- Apple [Import models with Core ML](https://developer.apple.com/tutorials/develop-in-swift/custom-models-with-core-ml)（SwiftUI のフォルダ構成例）
- mktext [MarkdownDocument.swift](https://github.com/jelmersnoeck/mktext/blob/5a4f698d1f40e7ba505a25f3c090cf8c4f9af84a/mktext/Models/MarkdownDocument.swift) ／ [MarkdownElement.swift](https://github.com/jelmersnoeck/mktext/blob/5a4f698d1f40e7ba505a25f3c090cf8c4f9af84a/mktext/Models/MarkdownElement.swift)
- TypeScript [Declaration Merging — 型・値・名前空間の区別](https://www.typescriptlang.org/docs/handbook/declaration-merging.html)
- iOS Clean Architecture + MVVM [通信時の型と変換](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Data/Network/DataMapping/MoviesResponseDTO%2BMapping.swift) ／ [映画の型](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Domain/Entities/Movie.swift) ／ [一覧の表示用の型](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Presentation/MoviesScene/MoviesList/ViewModel/MoviesListItemViewModel.swift)
