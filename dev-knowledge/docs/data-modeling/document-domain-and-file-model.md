---
title: 保存形式を移行してから文書のドメインモデルを作る
sidebar_label: 保存形式の移行とドメイン変換
tags: [data-modeling, ddd, domain-model, migration, mapper]
---

## TL;DR

- 仕様書エディタで旧ファイルを開くときは、まず読み込み側で `DocumentFileV1` を `DocumentFileV2` に移行する。この時点で手元にあるのは、まだ保存用のデータだ。
- 次に、変換処理（Mapper）が V2 からタイトルを取り出し、`Document.create` に渡す。文書のルールを満たしたとき、初めて編集用の `Document` ができる。
- この設計では、ドメイン側にファイル形式のバージョンを判定する処理も、V1 から V2 への移行処理も置かない。

## 背景・射程

「ログイン機能」という仕様書を開く。旧アプリは表題を `name`、現行アプリは `title` という項目に保存する。利用者がどちらのファイルを開いても、同じ文書を編集できるようにしたい。

ここではファイルの構造を表す型を **保存型**、アプリが扱う文書とそのルールを表すものを **ドメインモデル** と呼ぶ。この例では `DocumentFileV1` と `DocumentFileV2` はどちらも保存型で、ドメインモデルは `Document` 一つだ。まずタイトルだけに絞って、値を追ってみる。

```text
旧保存型（DocumentFileV1）
{version: 1, name: "ログイン機能"}
    ↓ ① 保存形式を移行する
現行の保存型（DocumentFileV2）
{version: 2, title: "ログイン機能"}
    ↓ ② Mapper が表題だけを渡す
Document.create("ログイン機能")
    ↓ ③ 文書のルールを満たした
編集用の文書（Document）
{title: "ログイン機能"}
```

① では項目名が `name` から `title` に変わり、ファイル形式のバージョン（`version`）が 1 から 2 に上がる。② でドメインに渡るのは文字列「ログイン機能」だけだ。③ で文書を作るときには、それが V1 の `name` だったか、V2 の `title` だったかを知る必要がない。ここまでの処理はメモリ上で完結し、元ファイルは V1 のまま残る。

## 判断軸・比較

### 移行に成功しても文書を作れないのはなぜか

「タイトルは文字列として保存する」「空白だけのタイトルでは文書を確定できない」という二つの仕様がある。旧ファイルの `name` を変えて試すと、両者が別の判断だと分かる。

| V1 の `name` | 保存形式の検査と移行 | ドメインでの文書の生成 |
| --- | --- | --- |
| `"ログイン機能"` | V2 の `title` に文字列を移す | 成功。文書を編集できる |
| `"   "`（空白だけ） | 成功。空白も文字列なので、そのまま移す | 失敗。タイトルの入力を求められる |
| `123`（数値） | V1 の構造に合わないため、移行前に止める | 呼び出さない |

空白を見つけた移行処理が勝手に「無題」と補えば、新規作成では拒否されるタイトルが、旧ファイルを開いたときだけ別の値で確定してしまう。空白を許すか、何を既定値にするかは文書側の仕様として決める。

この違いは、仕様を一つずつ変えてみると分かりやすい。保存キーを `name` から `title` に変えても、空白を拒否する条件は変わらない。逆に、明日からタイトルを 100 文字以内に制限しても、V1 から V2 に文字列を移す処理は変わらない。101 文字の旧タイトルをどう直すかは、文書を作るときに扱う。

### ファイル形式のバージョンをドメインで判定すると何が起きるか

仮に `Document.create(file)` が `file.version` を調べ、V1 なら `file.name`、V2 なら `file.title` を使うとする。すると V1 の読み込みを廃止するだけで、文書を作る関数を修正することになる。新規作成の呼び出し元も、まだ保存していない文書にファイル形式のバージョンを付ける必要が出てくる。

代わりに `Document.create(title)` とすれば、三つの経路が同じ入口に合流する。

| 操作 | 文書を作る前に行うこと | ドメインへの入力 |
| --- | --- | --- |
| V1 を開く | V1 を検査し、V2 に移行して `title` を取り出す | `Document.create("ログイン機能")` |
| V2 を開く | V2 を検査し、`title` を取り出す。移行は不要 | `Document.create("ログイン機能")` |
| 新規作成 | 入力欄からタイトルを受け取る。保存型は不要 | `Document.create("ログイン機能")` |

保存時は逆向きに、Mapper が `Document` から保存する項目を選び、`version: 2` を付ける。V1 から開いた文書も、現行形式で保存する限り V1 へ戻す処理は要らない。V1 での保存も必要なら、編集内容を V1 で表現できるかを確認する。

### ファイル形式のバージョンと文書の改訂番号を区別する

仕様書の表紙には「第7版」と書かれている。この文書を V1 から V2 に移行しただけで「第8版」にすべきだろうか。

| 値 | 何が起きたときに変わるか | どこで使うか |
| --- | --- | --- |
| ファイル形式のバージョン `version: 1 → 2` | アプリが読み書きするデータ構造を変えた | ファイルの読み込み・移行・保存 |
| 仕様書の改訂番号 `revision: 7` | 利用者が改訂を承認したときに進める、と業務で決めた | 文書の承認・履歴管理 |

この例では移行後も第7版のままだ。改訂番号はファイルにも保存するが、番号を進める条件はドメインが決める。ファイルに書かれる項目を一律にドメインから除くと、この違いが失われる。

## 指針

### いつ二段階の変換が必要か

| 状況 | 読み込み方 |
| --- | --- |
| まだ V1 しか存在しない | V1 の構造を検査し、必要な値を直接ドメインに渡す。将来の保存型は用意しない |
| V1 と V2 に対応し、現行形式を共通の入口にしたい | V1 だけ V2 に移行し、V2 用の Mapper を共用する。この記事の例に当たる |
| V1 と V2 の差が小さく、バージョンごとに値を読み取れば十分 | V1 から `name`、V2 から `title` を取り出し、それぞれ同じ生成処理を呼べる。中間の V2 オブジェクトは省ける |
| 現行の保存内容と編集内容が一致する | 検証後の値をそのまま編集に使える。移行があっても、同じ項目を写すためだけの Mapper は要らない |

バージョンをどこで判定するかと、変換途中で V2 のデータを作るかは別々に決められる。どの方法でも、文書を作る側はファイル形式のバージョンを意識せずに済む。

### どの判断をドメインに残すか

ファイル形式を変えても利用者にとって意味が残る判断を探す。例えば「V1 には承認記録がない」という事実を取り出すのは読み込み側の仕事だ。その文書を承認済みと扱えるかは、業務上の承認条件で決まる。移行の途中でその判断が必要なら、読み込み側が記録の有無などを渡してドメインのルールを使う。

また、ファイル形式のバージョンごとの仕様を比較し、変換でどの情報が失われるかを利用者に示す製品なら、変換自体がドメインの中心になり得る。「移行処理は必ずドメインの外」と一般化せず、そのアプリで利用者が何を判断したいかを見る。

### 編集を始めてからは文書全体のルールが働く

ここからは例に章と参照を加える。利用者が章を削除できるかは、ファイル形式のバージョンにかかわらず同じ手順で決められる。

次の仕様書では、章の削除によるリンク切れを禁止しているとする。

```text
ログイン機能
├─ 認証       id = auth
└─ 画面遷移   参照先 = auth

参照あり → 「認証」の削除を拒否
参照なし → 「認証」を削除できる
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

### 実装例で、何を分けているかを確かめる

Apple の SwiftUI 公式サンプルでは `ChecklistDocument` がファイルを読み書きし、`Checklist` が項目の集まりを表す。JSON から直接 `Checklist` を復元し、保存にも `Checklist` のスナップショットを使う。ここでは読み書きの担当を分けつつ、内容を表す型を兼用している。

| 実装 | 実際に分けているもの | 設計に生かせる点 |
| --- | --- | --- |
| ProseMirror | 文書の木構造に対して、各ノードがどんな子を持てるかをスキーマで定める | 段落内に置ける要素の制限は、編集中にも必要なルールになる |
| tldraw | 図形・ページ・接続情報を `document`、選択やカメラ位置を `session` に区分する。図形の削除時には関連する接続情報も取り除く | 選択状態を保存しても、共有する図の一部にする必要はない |
| JupyterLab | `IModel` が内容と変更通知を担い、`IContext` が保存や復元を仲介する。同じファイルをノートブックとしてもテキストとしても開ける | どのモデルが必要かは利用者の編集操作によって変わる |

これらは文書を扱う実装例で、各製品が DDD を採用しているという意味ではない。

形式に書かれた制約が編集にも関わる例もある。OpenAPI 3.1.1 の `operationId` は、指定する場合に API 全体で一意である必要がある。YAML でも JSON でもこの制約は変わらない。API 仕様書エディタなら、操作を複製したときにも重複を調べたい。

## まとめ

保存側は古いファイルから現在の形式で値を取り出す。ドメインはその値で文書を作ってよいかを判断する。変換の境目を確認するには、新規作成でも旧ファイルの読み込みでも同じ文書のルールが働くかを試す。

## 続けて読む

- [バージョンの判定、移行に失敗したときの扱い、再保存の実装](./document-file-migration.md)
- [domain と models を分ける判断基準](./document-model-folders.md)
- [編集中の一時状態をドメインとして扱うべきか](./編集中の一時状態draftとboundsをドメインとして扱うべきか.md)

## 参考

- Martin Fowler [Domain Model](https://martinfowler.com/eaaCatalog/domainModel.html) ／ [DDD Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html)
- Martin Fowler [Data Mapper](https://martinfowler.com/eaaCatalog/dataMapper.html)（データベースとメモリ上のオブジェクトを分ける考え方を、ここでは文書ファイルに応用した）
- Apple [Building a document-based app with SwiftUI](https://developer.apple.com/documentation/swiftui/building-a-document-based-app-with-swiftui)
- [ProseMirror Guide — Schemas](https://prosemirror.net/docs/guide/#schema)
- [OpenAPI Specification 3.1.1 — Operation Object](https://spec.openapis.org/oas/v3.1.1.html#operation-object)
- tldraw [Persistence](https://tldraw.dev/sdk-features/persistence) ／ [Side effects](https://tldraw.dev/sdk-features/side-effects)
- JupyterLab [Documents](https://jupyterlab.readthedocs.io/en/stable/extension/documents.html)
