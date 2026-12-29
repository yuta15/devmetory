# Architecture Decision Records

以下は v31 の実装と、これまでの議論から再構成したADRです。過去に正式文書として承認された記録ではありません。実装済みの選択は「現行採用（事後整理）」、プロジェクト分離は「方針案」と記します。これらの判断を変更する場合には、新ADRで置き換え理由を記録します。

| ADR | 決定 | 状態 |
|---|---|---|
| [0001](0001-project-boundary.md) | Contexaから独立したエージェント分析プロジェクト | 方針案 |
| [0002](0002-local-execution.md) | ローカル完結・外部分析APIなし | 現行採用 |
| [0003](0003-sqlite-snapshots.md) | SQLiteと静的スナップショットを分析データ契約にする | 現行採用 |
| [0004](0004-source-normalization.md) | ログ差分・セッション正本・構造化IDで正規化する | 現行採用 |
| [0005](0005-deterministic-classification.md) | 観測優先・決定論的分類と特徴量 | 現行採用 |
| [0006](0006-comparison-methodology.md) | 条件付き近傍・中央値による比較 | 現行採用 |
| [0007](0007-dashboard-design.md) | ReactとMaterial Designベースの分析UI | 現行採用 |

新ADRの書式: タイトル、状態、記録日、背景、判断、代替案、結果・制約、関連文書。正式な承認者・採用日が不明な場合は捏造しない。
