---
title: 画面の表示ロジックは文言の変更が及ぶ範囲で置き場所を決める
sidebar_label: 表示ロジックと presentation の置き場所
tags: [react, typescript, architecture, folder-structure, domain-model, colocation]
---

## TL;DR

- 一覧で空文字を `-` にする規則は表示側に置く。編集欄には元の文字列を渡し、保存には元の値を使う。
- その行だけの文言は部品のそば、機能固有の変換は機能内、全画面で同じ約束を守る変換は共通の UI モジュールに置く。
- 表示層は役割の名前だ。既に `ui/` が表示変換も扱うならそこを使える。`components/` と `hooks/` を分け、React に依存しない表示用の型が増えたら `presentation/` が候補になる。
- 文字列だけ欲しければ関数で足りる。入力された `-` と代替の `-` を区別して描くなら、表示用の型にその違いを残す。

## 背景・射程

文書エディタに「一覧では備考が空のときにハイフンを出したい」という要望が来た。詳細画面では「未記入」と読み上げたい。編集画面では空の入力欄にそのまま文字を打ちたい。備考に利用者が本当に `-` と入力することもある。

一覧の文字列を編集欄の初期値に使うと、空だった備考が `-` で保存される。逆に、保存時に `-` をすべて空に戻すと、利用者が入力した文字も消える。表示の変換は情報を失うことがある。編集と保存は表示結果から元の値を復元せず、元のデータを直接読む。

[保存型とドメインモデルの分け方](./document-model-folders.md)で扱った文書に、画面ごとの表現を加えて考える。以下では React と TypeScript を使う。フォルダ名は設計例であり、React が要求する構成ではない。

## 判断軸・比較

### 空という同じ条件を、何のために調べるのか

| 変更したい仕様 | 判断を持つ場所 | 影響させたくないもの |
| --- | --- | --- |
| 文書の確定にはタイトルが必要 | `domains/` の確定処理 | 入力途中に全削除できること |
| 旧ファイルで省略された備考を読み取る | `infra/` や `libs/` のファイル変換 | 一覧の代替文字 |
| 入力欄を空にして確定したら設定を解除する | 機能内の入力部品で編集操作に変換 | 他の欄で空文字を保存できること |
| 一覧で空の備考に `-` を出す | 一覧の表示変換 | 保存値と編集欄の初期値 |
| 代替文字だけ色を薄くする | `components/` の描画 | 空と判定する条件 |

「この画面を取り除いても必要な規則か」を考える。文書をバッチ処理で確定してもタイトルの検査は要る。一覧のハイフンは要らない。一方、外部形式でハイフンが欠損値を表す契約なら、その解釈は入出力の責務だ。

### 表示層に専用フォルダは要るか

| 今の構成 | 最初に探す場所 | 分けるきっかけ |
| --- | --- | --- |
| 一つのカードだけが「公開日未定」を表示する | `MovieCard.tsx` の非公開関数 | 同じ仕様を一覧と検索結果で共有する |
| 機能別に UI をまとめている | `features/movies/ui/` | 画面をまたいで同じ規則を変更したい |
| 共有の入力・表示部品がある | `components/text-field/` | 描画なしで印刷プレビューの文言も組み立てたい |
| JSX、フック、表示変換を分けている | `features/movies/presentation/` | 映画の知識を必要としない規則を取り出せる |

共通化の目安は利用箇所の数だけでは決まらない。顧客一覧の電話番号と、請求一覧の入金日が偶然どちらも `-` でも、後者だけ「未入金」に変えたいなら文言を別々に決める。逆に、全表の欠損値表記がデザイン仕様で統一されているなら、最初の一表から共通部品に置く理由がある。

### React 周辺の実装を比べる

| 実例 | 実際に確認できる場所 | 何を共有しているか |
| --- | --- | --- |
| [Ant Design Pro の表](https://github.com/ant-design/pro-components/blob/a8bf430bc112422802cd962ab1733d3b9464f1c2/src/table/utils/cellRenderToFromItem.tsx#L365-L374) | `src/table/utils/` | 読み取り時の通常のテキストセルで空文字・`null`・`undefined` を代替表示にする。[表の既定値](https://github.com/ant-design/pro-components/blob/a8bf430bc112422802cd962ab1733d3b9464f1c2/src/table/Table.tsx#L110)は `-` |
| [React-admin](https://github.com/marmelab/react-admin/blob/c197790410ba36ca98335babdf8faf436c66b67a/packages/ra-ui-materialui/src/field/TextField.tsx#L24-L38) | `field/TextField.tsx` | 表示部品が `emptyText` を受け取り、翻訳も扱う |
| [Bulletproof React](https://github.com/alan2207/bulletproof-react/blob/master/apps/react-vite/src/utils/format.ts) ／ [Next.js の教材](https://github.com/vercel/next-learn/blob/main/dashboard/final-example/app/lib/utils.ts) | `src/utils/format.ts` ／ `app/lib/utils.ts` | 日付や金額を文字列にする関数 |
| [Grafana の変換](https://github.com/grafana/grafana/blob/6c8f7c0aed3cbe45a488d3e908048ab1a76a35db/packages/grafana-data/src/field/displayProcessor.ts#L190-L219)と[表のセル](https://github.com/grafana/grafana/blob/6c8f7c0aed3cbe45a488d3e908048ab1a76a35db/packages/grafana-ui/src/components/Table/Cells/DefaultCell.tsx#L24-L51) | `grafana-data` と `grafana-ui` | 文字列・色・接頭辞などをまとめた表示用の値をセルが受け取る |

Feature-Sliced Design では `ui/` に日付フォーマッターも含める。`utils/` や `lib/` の意味もプロジェクトごとに違う。例えば `libs/` を外部との境界と決めたアプリでは、Next.js の教材と同じ名前に寄せるとファイル変換と表示変換が混ざる。

他の環境でも選択肢は複数ある。[Swift の映画検索サンプル](https://github.com/kudoleh/iOS-Clean-Architecture-MVVM/blob/a68da3e3faad7b221c4015e8aea92ba784666278/ExampleMVVM/Presentation/MoviesScene/MoviesList/ViewModel/MoviesListItemViewModel.swift)は `Presentation/` の一覧用モデルで公開日未定の文言を決める。[Apple の Food Truck](https://github.com/apple/sample-food-truck/blob/main/FoodTruckKit/Sources/Order/Order.swift#L112-L124) は注文モデルの算出プロパティで日付を整形し、[Now in Android](https://github.com/android/nowinandroid/blob/2982e63cb691ad49cd009aab43dc206fee6699c2/core/ui/src/main/kotlin/com/google/samples/apps/nowinandroid/core/ui/NewsResourceCard.kt#L277-L296)は `core/ui/` のカードと同じファイルに日付の関数を置く。

## 指針

### 文字列だけを返すか、表示用の型を作るか

ここでは不在と空文字を同じ見た目にし、空白だけの文字列はそのまま残す。`??` だけでは空文字は置き換わらない。`trim()` を使うと空白を別扱いにする仕様が加わる。

```ts
function formatNote(value: string | null | undefined): string {
  if (value == null || value === "") return "-";
  return value;
}
```

表示色や読み上げ方も変えるなら、`formatNote(value) === "-"` では判定できない。本物のハイフンも一致するためだ。次の例では既存の `Option<string>` を受け取る。`Option` は値の在否、`OptionText` はこの画面で代替表示を使うかを表す。例を単独で試せるよう、`Option` の定義も最小限だけ示す。

```ts
type Option<T> =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "some"; value: T }>;

type OptionText =
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "value"; value: string }>;

const OptionText = {
  create(source: Option<string>): OptionText {
    if (source.kind === "none") return { kind: "empty" };
    if (source.value === "") return { kind: "empty" };
    return { kind: "value", value: source.value };
  },

  toText(text: OptionText): string {
    return text.kind === "empty" ? "-" : text.value;
  },
};
```

型と同名のオブジェクトに生成と変換をまとめる方法は表示側でも使える。`empty` のときに任意の文字列を持てないので、`isEmpty: true` と `value: "入力済み"` が同居する矛盾を避けられる。

```tsx
function NoteCell({ note }: { note: Option<string> }) {
  const text = OptionText.create(note);
  if (text.kind === "empty") {
    return (
      <span className="muted">
        <span aria-hidden="true">{OptionText.toText(text)}</span>
        <span className="sr-only">未記入</span>
      </span>
    );
  }
  return <span>{text.value}</span>;
}
```

`sr-only` は見た目だけを隠し、読み上げ用のテキストを残す CSS クラスとする。表示情報は props だけから計算できるので、`useState` や `useEffect` で同期する必要はない。ロケールを Context から取る場合はフックで取得し、書式を決める関数には引数で渡せる。

| 元の値 | 表示の種類 | 一覧 | 編集欄の初期値 |
| --- | --- | --- | --- |
| `none` | `empty` | 薄い `-` | `""` |
| `some("")` | `empty` | 薄い `-` | `""` |
| `some("-")` | `value` | 通常の `-` | `"-"` |
| `some("0")` | `value` | 通常の `0` | `"0"` |

`none` と `some("")` を保存時に区別するなら、未編集のまま閉じたときは元の値を保持する。明示的に消したときの操作を「設定解除」と「空文字の設定」のどちらにするかも、入力欄ごとに決める。

### 構成例に当てはめる

架空の文書エディタで、共有の `components/` は JSX、`hooks/` は状態と操作、`utils/` は用途に依存しない操作、`types/` はロジックのない型、`libs/` は外部との境界を担当しているとする。ここに React を import しない表示変換の置き場を追加する案が次だ。

```text
src/
├── app/
├── features/editor/
│   ├── components/
│   ├── presentation/error-location/index.ts
│   └── features/
│       ├── properties/
│       │   ├── components/
│       │   └── presentation/field-caption/index.ts
│       └── styles/
│           ├── domains/
│           ├── components/
│           └── presentation/style-row/index.ts
├── domains/            # 単位・文書・描画データ・編集状態
├── services/           # 複数のドメイン操作を組み合わせる
├── presentation/
│   └── option-text/
│       ├── index.ts
│       └── __tests__/
├── components/
├── hooks/
├── libs/
├── utils/
└── types/
```

この構成では `presentation/` の担当を表示用の純粋な変換に絞る。一般に表示層にはビューや状態管理も含められる。ここでは既に専用の置き場があるため、そこは動かさない。

| 変換 | 配置例 | 判断に必要な知識 |
| --- | --- | --- |
| 備考が空なら代替表示にする | 共通の `option-text/` | 全一覧で合意した空欄表示だけ |
| エラー位置を「12 文字目」「文書全体」と表示する | エディタの `error-location/` | 検証エラーの位置の種類 |
| 「未指定（既定値は左寄せ）」「選択値が不揃い」を切り替える | プロパティ編集の `field-caption/` | 既定値と複数選択の状態 |
| 配色の一覧に「90°・3 色」と縮小見本を出す | スタイル一覧の `style-row/` | 色の定義と一覧の表示幅 |

未指定と不揃いを先に `none` に変換すると、共通の `OptionText` では区別を取り戻せない。機能側で意味を判定し、同じ扱いでよいところだけを共有する。また、文書の描画データは印刷にも使う。編集パネルだけで使う「3 色」という省略表現を描画データに書き込むと、印刷時に元の色を参照できなくなる。

### 依存方向を決めてから移す

| モジュール | 参照してよいものの例 | 持ち込まないもの |
| --- | --- | --- |
| 共通の `presentation/` | `Option`、汎用の単位変換、型 | 文書固有のルール、React、ファイル操作 |
| 機能内の `presentation/` | 共通の表示変換、必要なドメイン型、自機能の型 | 別機能の内部、JSX、イベント処理 |
| 共通の `components/` | 共通の表示変換、React | 文書固有の型や処理 |
| 機能内の `components/` | 自機能の表示変換、共通部品、フック | ファイル形式の解釈 |
| `domains/` と `services/` | 値の制約、編集操作 | 表示変換への依存 |

既存の機能を移すなら、まず一覧の行を作る処理から `valueText` とプレビューの計算だけを切り出す。クリック時の更新や CSS クラスは部品に残す。モジュール外からは `index.ts` 経由で読み、必要なら lint で逆向きの import を防ぐ。表示だけの修正で保存処理や他の機能のテストまで変わるなら、依存の向きを再確認する。

## まとめ

「ハイフンを未記入に変えたい」と言われたとき、どこまで変わってほしいかで置き場所を決める。元の値と表示用の値を分けておけば、見た目を変えても編集や保存の意味を保てる。

## 参考

- React [レンダー時に計算できる情報の扱い](https://react.dev/learn/you-might-not-need-an-effect) ／ [フォルダ構成に関する旧 FAQ](https://legacy.reactjs.org/docs/faq-structure.html)
- Next.js [Project structure and organization](https://nextjs.org/docs/app/getting-started/project-structure) ／ Angular [機能単位での整理](https://angular.dev/style-guide)
- Feature-Sliced Design [Slices and segments](https://feature-sliced.design/docs/reference/slices-segments) ／ Bulletproof React [Project structure](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md)
- Martin Fowler [Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html) ／ Flutter [Compass のパッケージ構成](https://docs.flutter.dev/app-architecture/case-study)
- 関連記事 [値オブジェクトをどこに置くか](./value-object-folder-structure.md) ／ [コンポーネント専用フックの置き場所](../react/pattern/Featureフォルダ構成でコンポーネント専用hookはどこに置くか.md)
