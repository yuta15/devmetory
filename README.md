# Devmetry

AI駆動開発の活動をローカルで計測し、開発プロセスの改善につなげる分析ツール。

Devmetry は、AIコーディングエージェントの活動履歴から、トークン使用量・ユーザーの追加指示・検索、読込、変更、検証といった作業傾向を可視化します。

## 機能

- トークン・キャッシュ・人間の指示の時系列集計
- 作業分類と作業内容別の利用傾向
- 同一分類・モデル・役割・近い処理規模での作業効率比較
- 初回指示の形態素解析・TF-IDF、行動分布・遷移に基づく類似度
- 条件を揃えた期間比較、相関分析、外れ値の調査
- 行動分類、Git操作、ファイル参照重複、検証の繰り返し、エージェント操作
- 元ログとの照合、未分類・欠損の把握、手動ラベルによる精度検証

## アーキテクチャ

```mermaid
flowchart LR
    S["Codex / Claude Code のローカル JSONL"] --> C["アダプター → 共通収集・分類"]
    K["任意の完了 Hook"] --> C
    C --> DB[("SQLite")]
    S --> V["検証"]
    DB --> V
    V -->|"エラーなし"| P["SQLite スナップショット"]
    P --> H["ローカル分析 API・HTTP"]
    H --> U["React + ECharts"]
```

`make start` が同一オリジンの分析 API と画面を配信します。外部 LLM・リモート DB は不要です。初回の依存関係取得を除き、収集・分析・表示はローカルで完結します。

Core は収集、分類、保存、品質検証、Hook を公開インターフェースで接続するモジュラーモノリスです。CLI がアダプターを登録し、SQLite の読み取り専用モデルを検証と監査から利用します。依存方向と公開インターフェースは `make test` で検査します。 [アーキテクチャ](docs/design/architecture.md)

## セットアップ

前提: Python 3.11以上、uv、Node.js/npm（既存Vite依存関係に対応するバージョン）、make。現行のソースコード（Codex Analytics v31）のルートで実行します。

```bash
make setup
make test
make collect
make build
make start
```

ブラウザで http://127.0.0.1:8765 を開きます。

`make collect` は収集、検証、スナップショット更新を行います。以降は通常、再収集後に画面右上の再読み込みで更新できます。

```bash
# 一部のディレクトリに収集対象を制限（配下を含む）
make collect DIR=/path/to/project

# 全ログを再解析する
make collect FORCE=1
```

`make collect` は既定ルートから利用可能なエージェントを検出します。個別収集は `make collect AGENT=codex` または `make collect AGENT=claude-code`。複数ソースを収集した場合は、ダッシュボードの「収集元エージェント」で切り替えられます。

### Hook で収集する

```bash
make hook-install AGENT=codex
make hook-install AGENT=claude-code
make hook-status
```

利用するエージェントだけに導入します。Codex は `/hooks` から承認します。Hook は対象ログをバックグラウンドで収集します。ダッシュボードに反映するには `make snapshot` を実行して再読み込みします。解除は `make hook-uninstall AGENT=codex` など、保留中の通知の再試行は `make hook-drain` です。

既存DBの利用、検証手順、独自分類ルールは [運用ガイド](docs/operations/local-operations.md) を参照してください。

## 利用時の注意

- トークン消費量や追加指示数が大きいこと自体は、低品質・非効率・手戻りの証明ではありません。
- 従来の作業比較はセッション単位です。タスク指標は開始 ID が確認できるメイン Codex ターンを使います。1セッションは複数ターンを含み得ます。子エージェントの使用量は子のセッションに計上します。
- 構造化ログを優先しますが、古いログの静的解析・欠損・未分類も存在します。Claude Code は公開資料で確認したトップレベルの応答使用量と操作を扱い、人間指示の由来、子エージェントの内訳、作業全体の完了は未取得です。
- 分類ルール・類似度閾値は現時点の初期設定です。意味的妥当性は実データに手動ラベルを付けて評価する必要があります。
- DBや出力に本文を保存しない設計ですが、ファイルパス、リポジトリ、セッション識別子、特徴量ハッシュなどを含みます。公開・外部送信しないでください。

## ドキュメント

| 領域 | ドキュメント |
|---|---|
| プロダクト | [ビジョン](docs/product/vision.md) / [ロードマップ](docs/product/roadmap.md) |
| 機能仕様 | [収集](docs/specification/collection.md) / [分類](docs/specification/classification.md) / [分析](docs/specification/analytics.md) / [ダッシュボード](docs/specification/dashboard.md) |
| システム設計 | [アーキテクチャ](docs/design/architecture.md) / [データモデル](docs/design/data-model.md) |
| 分析・品質設計 | [分析手法・指標定義](docs/design/analysis-methodology.md) / [データ品質](docs/design/data-quality.md) / [UI設計](docs/design/ui-design.md) |
| 運用 | [ローカル運用・検証ガイド](docs/operations/local-operations.md) |
| 設計判断 | [ADR 一覧](docs/adr/README.md) |
| 開発方針 | [AGENTS.md](AGENTS.md) |

## 開発ステータス

ローカル分析の基本機能は実装済み。実ログによる分類・類似度の妥当性検証、親子エージェントを含むタスク単位のコスト、成果物との関連付けは今後の課題です。ライセンス、公開方法、正式名称は未決定です。
