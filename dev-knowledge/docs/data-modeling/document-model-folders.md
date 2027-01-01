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
| 保存キーを `name` から `title` に変えたい | 新しい保存型と旧形式のファイルの読み込み処理 | タイトルの意味と編集操作 |
| 一覧では長いタイトルを省略したい | 一覧に表示する文字列の作り方 | 編集画面とファイルに残る全文 |

例えば一覧の表示用に省略した文字列で文書を上書きすると、次に開いたときにタイトルの末尾が消える。表示時にだけ短くすれば、保存処理に手を入れずに済む。表示用の型を一つ追加するか、表示用の関数だけで済ませるかは、ほかにまとめたい表示項目があるかで決められる。

### 2. 同じ値を受け取っても、許せる状態が違うか

タイトル欄を全選択して削除した瞬間、空文字は自然な入力状態だ。一方、確定済みの文書にはタイトルが必須だとする。旧ファイルではタイトル欄に空文字を保存できたとする。この場合、空文字に対する三つの判断はどれも正しい。

```text
入力欄     → 空のまま入力を続ける
旧ファイル → 空文字として読み取る
確定文書   → タイトル必須で確定不可
```

確定時の検査をキー入力のたびに適用すると、最後の一文字を消せなくなる。逆に、入力できる値をすべて確定時にも許せば、空のまま確定できてしまう。入力途中の値を受け取る場所と、確定した文書を作る場所を区別すれば、どの時点でルールを適用するかが明確になる。

### 3. 分けた型をどこに置くか

| 状況 | 配置例 | この構成で分かること |
| --- | --- | --- |
| 画面とデータを分ければ十分で、保存内容も編集内容と一致する | `views/` と `models/Document` | 画面から独立して文書を扱う場所が分かる。型を兼用できる |
| 入出力の構造が変わり始めたが、関連する型はまだ少ない | `models/Document` と `models/DocumentFileV1` | 型名から用途を区別できる。同じフォルダに置いたまま個別に変更できる |
| 旧形式のファイルの読み込みや外部 API の変更が編集処理に波及する | `domain/Document` と `infra/models/DocumentFileV1` | 文書のルールと、互換性を保つ対象を別々に追える |
| 文書・設定・履歴の保存形式をそれぞれ独立してバージョン管理する | `infra/document/format/` と `infra/settings/format/` | 対象ごとに過去の保存型と移行処理をたどれる |

`domain/` と `models/` を同じ階層に置くなら、「このプロジェクトの `models/` は保存用の型だけを扱う」など、対象を説明できるようにする。そこに API 応答や画面表示用の型も集まり始めたら、`persistence/`、`api/`、`presentation/` のように用途を名前に出すと迷いが減る。

## 指針

### フォルダを作る前に、依存の向きを決める

編集ルールとファイルの互換性を独立して保ちたい仕様書エディタを例にする。V1 では `name`、V2 では `title` を保存する。矢印は左側の処理が右側の型を参照する向きを示す。

```text
移行処理 ──→ DocumentFileV1
         └─→ DocumentFileV2

Mapper   ──→ DocumentFileV2
         └─→ Document

文書生成 ──→ Document
         └─→ DocumentTitle
```

`MigrateV1ToV2` は `infra/migrations/` に置く。この改名に必要な情報は、V1 と V2 のファイル仕様にそろっている。移行処理でキーを揃えたら、保存型と文書を対応付ける処理（Mapper）が V2 の `title` を取り出し、文書の生成処理に渡す。文書を確定する側がファイル形式のバージョンごとに分岐する必要はない。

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
├── mappers/
│   └── DocumentMapper
└── OpenDocument
```

V1 しかない時点では、Mapper が V1 の `name` を読み取る。V2 を導入したら、旧キーを知る処理を V1 の検査と移行に限定し、Mapper は V2 の `title` だけを扱う。この変更でドメイン側のコードは変わらない。フォルダを分けても `Document` が `DocumentFileV1` を直接参照していると、V1 のサポートを終了するときに編集側を直すことになる。

`OpenDocument` はここでは、ファイルの検査、移行、ドメイン変換を順に呼び出す読み込み処理を指す。ファイル選択や画面を開く手順まで含むユースケースは、この処理を利用する側に置く。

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

`Document.create` と `DocumentFileV2.is` はどちらも値を検査する。しかし、前者が従うのは確定時のルール、後者が従うのはファイル仕様だ。検査関数を持つことや、コンパニオンオブジェクトにまとめたことだけでは置き場所は決まらない。

<details>
<summary>TypeScript の実装例を開く（コンパニオンオブジェクトと Mapper）</summary>

ここでは V1 の検査と移行を終え、V2 の値が手元にあるところから考える。V2 を直接開く場合にも同じ Mapper を使える。型と同じ名前のオブジェクトに、その型に関係する操作をまとめている。短く示すため、タイトルの型は文書と同じファイルに記載した。

```ts
// src/domain/Document.ts
declare const validTitle: unique symbol;
type DocumentTitle = string & { readonly [validTitle]: true };
export type Document = Readonly<{ title: DocumentTitle }>;

export const Document = {
  create(title: string): Document | "BlankTitle" {
    if (title.trim().length === 0) {
      return "BlankTitle";
    }
    return { title: title as DocumentTitle };
  },
};
```

```ts
// src/infra/models/DocumentFileV2.ts
export type DocumentFileV2 = Readonly<{ version: 2; title: string }>;

export const DocumentFileV2 = {
  is(raw: unknown): raw is DocumentFileV2 {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return false;
    }
    if (!("version" in raw) || raw.version !== 2) {
      return false;
    }
    if (!("title" in raw) || typeof raw.title !== "string") {
      return false;
    }
    const keys = Object.keys(raw);
    if (keys.length !== 2) {
      return false;
    }
    return keys.includes("version") && keys.includes("title");
  },
};
```

`{ version: 2, title: " " }` はファイルの検査を通るが、文書を作るときに `BlankTitle` になる。Mapper は V2 の `title` を文書の生成処理に渡す。V1 の `name` を扱う処理はここにはない。

```ts
// src/infra/mappers/DocumentMapper.ts
import { Document } from "../../domain/Document";
import type { DocumentFileV2 } from "../models/DocumentFileV2";

export const DocumentMapper = {
  toDomain(file: DocumentFileV2) {
    return Document.create(file.title);
  },
  toFile(doc: Document): DocumentFileV2 {
    return { version: 2, title: doc.title };
  },
};
```

</details>

## まとめ

「保存形式だけを変える」「表示文言だけを変える」「確定条件だけを変える」という三つの変更を試す。無関係な型まで直す必要があれば、先に変換の場所と依存関係を見直し、それを読み取れるフォルダ名を選ぶ。

## 続けて読む

- [空欄の代替表示と表示用モデルの置き場所](./ui-display-models.md)
- [保存形式を移行してからドメインモデルを作る理由](./document-domain-and-file-model.md)
- [V1 から V2 への移行と再保存の実装例](./document-file-migration.md)
- [TypeScript で型と同名のコンパニオンを作る](../typescript/companion-objectパターンで型と同名名前空間を統一する.md)

## 参考

- Martin Fowler [Presentation Domain Data Layering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html) ／ [Data Mapper](https://martinfowler.com/eaaCatalog/dataMapper.html)
- Apple [Import models with Core ML](https://developer.apple.com/tutorials/develop-in-swift/custom-models-with-core-ml)（SwiftUI のフォルダ構成例）
- mktext [MarkdownDocument.swift](https://github.com/jelmersnoeck/mktext/blob/5a4f698d1f40e7ba505a25f3c090cf8c4f9af84a/mktext/Models/MarkdownDocument.swift) ／ [MarkdownElement.swift](https://github.com/jelmersnoeck/mktext/blob/5a4f698d1f40e7ba505a25f3c090cf8c4f9af84a/mktext/Models/MarkdownElement.swift)
- TypeScript [Declaration Merging — 型・値・名前空間の区別](https://www.typescriptlang.org/docs/handbook/declaration-merging.html)
- iOS Clean Architecture + MVVM [通信時の型と変換](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Data/Network/DataMapping/MoviesResponseDTO%2BMapping.swift) ／ [映画の型](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Domain/Entities/Movie.swift) ／ [一覧の表示用の型](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Presentation/MoviesScene/MoviesList/ViewModel/MoviesListItemViewModel.swift)
