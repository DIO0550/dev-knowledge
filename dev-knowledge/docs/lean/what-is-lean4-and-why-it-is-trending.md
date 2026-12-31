---
title: Lean 4 は証明を機械検査する言語で AI 時代の検証基盤になっている
sidebar_label: Lean 4 の概要と注目の理由
tags: [lean, formal-verification, theorem-proving, ai, functional-programming]
---

## TL;DR

- Lean 4 は「プログラミング言語」と「定理証明支援系」を 1 つにした関数型言語である。依存型で仕様（命題）を型として書き、その証明を書くと小さなカーネルが機械的に正しさを検査する。ネイティブコードにもコンパイルできる。
- 盛り上がりの理由は「AI は間違えるが、Lean の証明は機械で検査できる」という組み合わせにある。2024 年の AlphaProof（IMO 銀相当）以降、AI の数学的成果は Lean の証明付きで発表するのが標準になり、2026 年にはフェルマーの最終定理の全形式化（約 1,300 万行、11 日）やリーマン予想の Lean 検証済み証明の発表まで起きた。
- 産業側でも AWS（Cedar の認可エンジン、re:Invent 2026 の Project C2）、Microsoft（SymCrypt の Rust 化と Aeneas）などが採用しており、「AI が書いたコードを証明で裏付ける」用途に向かっている。
- ただし「Lean が通った＝正しい」ではない。カーネルのバグ（2026 年 7 月に偽のコラッツ反証を通した）と、定理の主張（statement）の書き間違いの 2 つが残るリスクで、外部チェッカーと人間による主張のレビューが必要である。
- 開発者が始めるなら VS Code の Lean 4 拡張を入れ、『Functional Programming in Lean』から入るのが公式推奨ルートである。

## 概要・対象

- 対象：Lean 4（2023 年 9 月に 4.0 正式リリース。2026 年 10 月時点で 4.35 系）。Lean 3 以前とは互換性がない別物である。
- 開発：Leonardo de Moura が Microsoft Research で開発を始め（2013 年）、現在は非営利の Lean FRO（Focused Research Organization、2023 年 7 月設立）が本体を開発している。数学ライブラリ Mathlib はコミュニティ（と 2025 年発足の Mathlib Initiative）が保守する。
- 「リーン開発（Lean software development）」とは無関係である。

## 仕組み・仕様

### 1 つの言語でプログラムと証明を書く

Lean は依存型を持つ純粋関数型言語で、「命題は型、証明はその型の値」（Curry–Howard 対応）という考え方に立つ。普通の関数定義と、その関数についての定理を同じファイルに並べて書ける。

```lean
def sum : List Nat → Nat
  | [] => 0
  | x :: xs => x + sum xs

#eval sum [1, 2, 3]  -- 6（普通に実行できる）

-- 「連結してから合計しても、別々に合計して足しても同じ」という仕様
theorem sum_append (xs ys : List Nat) : sum (xs ++ ys) = sum xs + sum ys := by
  induction xs with
  | nil => simp [sum]
  | cons x xs ih => simp [sum, ih, Nat.add_assoc]
```

- `theorem` の型（`:` の右側）が仕様、`by` 以下が証明である。`induction` や `simp` は**タクティク**と呼ばれ、証明の組み立てを半自動化する命令である。
- 証明が間違っていればコンパイルエラーになる。テストは「試した入力で正しい」ことしか言えないが、証明は「すべての `xs` と `ys` で正しい」ことを保証する。
- エディタ（VS Code 拡張）上で、カーソル位置ごとに「残りの証明ゴール」がリアルタイムに表示される。この対話性が Lean の書き味の中心である。

### 信頼の根拠は小さなカーネル

Lean のフロントエンド（エラボレータ、タクティク、マクロ）は大きく複雑だが、最終的に生成された証明項はカーネル（C++ 約 8,000 行規模）だけが検査する。タクティクや AI がどれだけ怪しい手順で証明を作っても、カーネルが受理しなければ通らない。これが「AI の出力を信頼できる形に変換する」仕組みの核である。

さらにエクスポートした証明を、Lean 本体とは別実装のチェッカー（Rust 製の nanoda、con-leche など）で再検査することもできる。Lean FRO は 2026 年後半のロードマップで `lake check` 系コマンドと、主張の一致を確かめる Comparator を標準配布に入れる計画を出している。

### 実用言語としての側面

- C を経由してネイティブコードにコンパイルされ、Lean 自身のコンパイラやエラボレータも Lean で書かれている（セルフホスト）。
- 衛生的マクロとメタプログラミングで、言語の構文やタクティクをユーザーが拡張できる。
- 自動証明の強化が続いている。`grind`（v4.22、2025 年 8 月。SMT ソルバ風の自動証明）、`bv_decide`（ビットベクトル問題を SAT で解く検証済みブラスター）など。標準ライブラリにも検証済みの `HashMap` / `TreeMap` が入っている。
- パッケージマネージャ兼ビルドツールは Lake、ツールチェーン管理は elan（Rust の rustup 相当）である。

### なぜ今盛り上がっているのか

時系列で見ると、「数学コミュニティの道具」から「AI の出力検証基盤」へと役割が広がった流れになっている。

| 時期 | 出来事 |
| --- | --- |
| 2017〜 | Mathlib 開始。現在は 100 万行超の形式化数学ライブラリ |
| 2021〜2023 | Scholze の凝縮数学（Liquid Tensor Experiment）や Tao らの PFR 予想を短期間で形式化。数学者に実用性が認知される |
| 2023 年 7 月 | Lean FRO 設立。同年 9 月に Lean 4.0 正式リリース |
| 2024 年 4 月 | AWS が Cedar（認可ポリシー言語）の Lean による検証を公開 |
| 2024 年 7 月 | DeepMind の AlphaProof が Lean と Mathlib を使い IMO 銀メダル相当（論文は 2025 年 11 月に Nature 掲載） |
| 2025 年 7 月 | Harmonic の Aristotle が Lean による形式証明で IMO 金、ByteDance の Seed Prover が銀 |
| 2025 年 | ACM SIGPLAN Programming Languages Software Award、Skolem Award を受賞 |
| 2026 年 1〜5 月 | AI 支援で未解決だった Erdős 問題が次々 Lean で解かれる。Lean Eval と Comparator 公開 |
| 2026 年 7 月 | カーネルの健全性バグを突いた偽のコラッツ予想反証が発覚し、即日修正（後述） |
| 2026 年 9 月 | Anthropic が Claude のエージェント群でフェルマーの最終定理を Lean で全形式化（約 1,340 万行、11 日、標準の 3 公理のみ） |
| 2026 年 11 月 | Levent Alpöge が Claude と共同でリーマン予想の Lean 検証済み証明を発表。Lean FRO と Mathlib Initiative が共同声明で正しさを支持 |
| 2026 年 11〜12 月 | AWS が re:Invent で Project C2（LLM と Lean などの数学的検証を組み合わせたバグ探索、アーリーアクセス）を発表 |

背景にある構造は次の 3 点である。

1. **検証コストの非対称性**：AI は大量の証明やコードを生成できるが、人間が読んで確かめるのが追いつかない。Lean なら「正しいか」の判定を機械に任せ、人間は「主張が意図どおりか」だけを見ればよくなる。数学者 Buzzard はフェルマー形式化について、ボトルネックが「証明を書くこと」から「レビューすること」へ移ったと述べている。
2. **AI の学習に向いた報酬信号**：Lean の検査結果は合否がはっきりした信号なので、強化学習の報酬として使いやすい。AlphaProof や各社の Prover モデルはこれを利用している。
3. **資金と組織**：Lean FRO には AWS（2026 年 7 月に「過去最大の寄付」）、XTX Markets、Harmonic などが資金を出し、Lean ベースのスタートアップ（Harmonic、Axiom、Math Inc. など）も相次いで立ち上がっている。

## 使いどころ・注意点

### ソフトウェア開発者にとっての使い道

- **仕様の実行可能モデル＋差分テスト**：AWS Cedar の手法が参考になる。本番は Rust で書き、Lean で 10 分の 1 程度の小さな実行可能モデルを書いて性質を証明し、両者を数百万件のランダム入力で突き合わせる（差分テスト）。公開時点で Lean モデル 1,673 行・証明 5,714 行に対し Rust 実装 24,915 行で、最も複雑な検証器の健全性証明は 18 人日だった。「全部を証明する」より現実的な入り方である。
- **既存コードの検証**：Aeneas は Rust プログラムを純粋関数に変換して Lean に持ち込むツールチェーンで、Microsoft が暗号ライブラリ SymCrypt を C から検証済み Rust へ移植する取り組みで使っている。
- **AI 生成コードの裏付け**：AI に実装と一緒に証明も書かせ、Lean に検査させる流れが研究・製品の両方で進んでいる（AWS Project C2、Harmonic の検証可能コード生成など）。現時点ではまだアーリーアクセスや研究段階のものが多い。
- **関数型・依存型の学習教材**：証明をしなくても、Haskell に近い書き味の純粋関数型言語として学べる。

### 始め方

1. VS Code に Lean 4 拡張（`leanprover.lean4`）を入れ、拡張内のセットアップガイドに従う。これが公式推奨のインストール方法で、elan（ツールチェーン管理）も入る。インストールせずに試すならブラウザ版の Lean 4 Web（`live.lean-lang.org`）がある。
2. プログラマ向けには『Functional Programming in Lean』、証明から入るなら『Theorem Proving in Lean 4』を読む。
3. Mathlib を使うプロジェクトは次のように作る。`lake exe cache get` でビルド済みキャッシュを取らないと Mathlib 全体のビルドが始まって非常に時間がかかる。

```bash
lake +leanprover-community/mathlib4:lean-toolchain new my_project math
cd my_project
lake exe cache get
```

### 「Lean が通った＝正しい」ではない理由

- **カーネルのバグ**：2026 年 7 月、コラッツ予想の反証を名乗る Lean プロジェクトが公開されたが、実際はネストした帰納型の扱いにあったカーネルの健全性バグを突いて `False` を証明していた。`sorry` も追加公理も使っておらず、独立チェッカー nanoda の旧版もすり抜けた。報告から約 1 時間で修正 PR が出て、同日 4.32.2 で修正された。高い信頼性は「小さなカーネル」と「複数の独立チェッカー」の組み合わせで担保すべきものである。
- **主張の書き間違い**（misformalization）：証明が正しくても、定理の主張が意図と違えば意味がない。AI に証明させる場合は特に、主張（`theorem` の型）と、そこで使う定義を人間がレビューする必要がある。リーマン予想の件でも、Lean FRO らは「Mathlib に既にあり専門家が確認済みの定義に対する証明であること」を 2 つの独立ツールで確認したうえで支持声明を出している。
- **使用している公理の確認**：`#print axioms 定理名` で、証明が `sorryAx` や独自の公理に依存していないかを確かめられる。
- **人間の理解とは別物**：フェルマーの形式化は数学的に新しい知見を何も加えていない（Buzzard）。リーマン予想の証明も人間が読める形に直すと膨大で、Alpöge 本人も一部を完全には理解していないと述べている。正しさの保証と、理解・説明はまた別の課題である。

## まとめ

Lean 4 は「仕様を型で書き、証明をコンパイラに検査させる」言語で、AI が大量の証明やコードを出す時代に「機械で確かめられる正しさ」を担う基盤として一気に注目された。開発者は、小さな実行可能モデルの証明と差分テストを組み合わせる形から試すのが現実的である。その際も、カーネルや外部チェッカーの更新と、主張そのもののレビューは人間側の責任として残る。

## 参考

- [Lean 公式サイト](https://lean-lang.org/)
- [Lean FRO の沿革（About）](https://lean-lang.org/fro/about/)
- [The Lean FRO Year 4 - Part 1 Roadmap（2026 年 9 月〜2027 年 2 月）](https://lean-lang.org/fro/roadmap/y4-1)
- [The State of Lean（Leo de Moura、Lean Together 2026）](https://leodemoura.github.io/files/LeanTogether2026.pdf)
- [Lean (proof assistant) - Wikipedia](https://en.wikipedia.org/wiki/Lean_(proof_assistant))
- [Functional Programming in Lean](https://lean-lang.org/functional_programming_in_lean/)
- [Theorem Proving in Lean 4](https://lean-lang.org/theorem_proving_in_lean4/)
- [Using mathlib4 as a dependency（mathlib4 Wiki）](https://github.com/leanprover-community/mathlib4/wiki/Using-mathlib4-as-a-dependency)
- [Lean Into Verified Software Development（AWS Open Source Blog、2024 年 4 月）](https://aws.amazon.com/blogs/opensource/lean-into-verified-software-development)
- [How We Built Cedar: A Verification-Guided Approach（arXiv）](https://arxiv.org/abs/2407.01688)
- [Aeneas（Lean use cases）](https://lean-lang.org/use-cases/aeneas)
- [AI achieves silver-medal standard solving IMO problems（Google DeepMind、2024 年 7 月）](https://deepmind.google/discover/blog/ai-achieves-silver-medal-standard-solving-international-mathematical-olympiad-problems/)
- [Aristotle: IMO-level Automated Theorem Proving（arXiv）](https://arxiv.org/abs/2510.01346)
- [The man paid to prove Fermat by hand says Claude did it in 11 days（The Next Web、2026 年 9 月）](https://thenextweb.com/news/anthropic-claude-fermat-last-theorem-lean-buzzard)
- [Lean Community Certifies Levent Alpöge's Claude-Assisted Proof Of The Riemann Hypothesis As Correct（OfficeChai、2026 年 11 月）](https://officechai.com/ai/lean-community-certifies-levent-alpoges-claude-assisted-proof-of-the-riemann-hypothesis-as-correct/)
- [コラッツ予想の反証が Lean カーネルのバグを突いたものだった件（GIGAZINE 英語版、2026 年 8 月 3 日）](https://gigazine.net/gsc_news/en/20260803-collatz-lean-kernel-bug)
- [Don't trust Lean4 alone（LessWrong、2026 年 9 月）](https://www.lesswrong.com/posts/jgmmMa7AqJNausrqx/don-t-trust-lean4-alone)
- [At re:Invent, AWS accelerates agentic coding with mathematical bug hunting tools and self-learning agents（SiliconANGLE、2026 年 11 月）](https://siliconangle.com/2026/11/30/at-reinvent-aws-accelerates-agentic-coding-with-mathematical-bug-hunting-tools-and-self-learning-agents/)
