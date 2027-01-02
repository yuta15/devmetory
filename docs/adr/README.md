# Architecture Decision Records

0001〜0007 は v31 の実装と、これまでの議論から再構成した ADR です。0008 以降は変更時の設計判断を記録します。これらの判断を変更する場合は、新しい ADR で置き換え理由を記録します。

| ADR | 決定 | 状態 |
|---|---|---|
| [0001](0001-project-boundary.md) | Contexaから独立したエージェント分析プロジェクト | 方針案 |
| [0002](0002-local-execution.md) | ローカル完結・外部分析APIなし | 現行採用 |
| [0003](0003-sqlite-snapshots.md) | SQLiteと静的スナップショットを分析データ契約にする | 現行採用 |
| [0004](0004-source-normalization.md) | ログ差分・セッション正本・構造化IDで正規化する | 現行採用 |
| [0005](0005-deterministic-classification.md) | 観測優先・決定論的分類と特徴量 | 現行採用 |
| [0006](0006-comparison-methodology.md) | 条件付き近傍・中央値による比較 | 現行採用 |
| [0007](0007-dashboard-design.md) | ReactとMaterial Designベースの分析UI | 現行採用 |
| [0008](0008-agent-adapters-and-hooks.md) | エージェントアダプター、共通データ契約、ローカル Hook | 採用 |
| [0009](0009-modular-monolith.md) | Core のモジュラーモノリス、SQLite の所有権と依存規則 | 採用 |
| [0010](0010-analysis-navigation.md) | 分析条件の共有と比較対象を保った画面間遷移 | 採用 |
| [0011](0011-purpose-activity-outcome.md) | 目的・行為・結果と使用量の関連付け | 採用 |
| [0012](0012-process-analysis.md) | 工程別コストと改善候補の根拠 | 採用 |
| [0013](0013-local-analysis-performance.md) | ローカル分析処理の配置を決める条件 | 静的配信を継続・API は計測待ち |

新ADRの書式: タイトル、状態、記録日、背景、判断、代替案、結果・制約、関連文書。正式な承認者・採用日が不明な場合は捏造しない。

- [0014 — 主要指標のローカル API と工程の根拠](0014-local-metrics-api.md)
- [0015 — タスク指標と表示時の元ログ参照](0015-task-ledger-evidence.md)
