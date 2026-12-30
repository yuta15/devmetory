# ADR 0008 — エージェントアダプターとローカル収集通知

- 状態 — 採用。v31 データを移行元とする。
- 記録日 — 2026-12-30

## 背景

従来は収集、検証、指示特徴量がそれぞれ Codex の JSONL を直接解釈していた。使用量の粒度、指示の由来、親子関係、完了の意味はエージェントによって異なる。ソースを追加しても、既存の分類、類似度、統計の定義を維持する必要がある。

## 判断

- 既知のアダプターを Python の登録表に明示する。探索、メタデータ、トークン正規化、観測行、元ログからの独立集計、Hook 設定をアダプターが受け持つ。SQLite 書き込み、分類、検証集約、配信は Core の機能別モジュールに置く。
- 共通の使用量と活動は v31 の表に投影する。既存 Codex の ID は維持し、追加エージェントは名前空間を付ける。型の意味が違うイベントは列の NULL と出典で表現する。
- 両 CLI の `Stop` は応答の終了、`SessionEnd` はセッションが閉じる時点での最終照合の合図とする。通知は作業の合否や完了件数に変換しない。対象ファイルを再読し、SQLite の公開用コピーは明示的な検証後に更新する。
- CLI のユーザー設定を明示コマンドで変更する。登録コマンドには導入時の Python・チェックアウト・ログルートを埋め込み、起動時の作業ディレクトリから独立させる。別端末や移動後は同じコマンドで再生成する。
- ネットワーク転送とエクスポート用モデルは後続作業とする。送信単位、再送、機密の扱いを先に定義する。 [将来の集約設計](../design/architecture.md#将来のサーバー集約)

## 代替案

| 案 | 採用しなかった理由 |
|---|---|
| Python entry point、外部バイナリの自動ロード | 対象が少なく、明示登録で拡張できる。自動実行、互換性、配布の管理が増える |
| すべてを単一の汎用イベント表に移す | Codex v31 のビューと既存分析の検証まで巻き込む。用途を持つ既存の正規化行を契約にできる |
| 常駐プロセス、ポーリングのみ、Hook 内で全件処理 | 起動管理、反映遅延、CLI の待ち時間のいずれかが増える。対象ログの遅延再読と手動回収を組み合わせる |
| Hook の本文をそのまま収集、完了時にモデルに要約させる | 生ログとの重複、追加推論、機密の保存が発生する |
| OTLP を正本にして最初から送信 | ソースの順位、プロファイル、証跡、NULL の意味は Devmetry 側に必要。端末外へ送るデータ契約も未確定 |

## 結果と残課題

保存先は単一のローカル SQLite。Hook 受付は短時間のプロセスで、追いかけ収集は有限の再試行を行う。通知の欠落、追いかけ時間以降の書き込み、ログ保持期限、アーカイブ、稼働中の別アプリによる設定編集には運用上の制約がある。Codex の実ログには回帰比較を行い、Claude Code は公開資料と合成ログの範囲を対応範囲とする。 [ローカル運用](../operations/local-operations.md) [収集仕様](../specification/collection.md)

## 調査資料

- Codex はユーザーの `hooks.json` でコマンドを登録し、実行前に管理対象外 Hook の承認を求める。 `Stop` と `SessionEnd` は別のライフサイクル。 [Codex Hooks](https://developers.openai.com/codex/hooks)
- Claude Code ではユーザー設定の Hook が JSON を受け取る。トランスクリプトの書き込みは通知より遅れる場合がある。 [Claude Code Hooks](https://code.claude.com/docs/en/hooks) [設定の優先順位](https://code.claude.com/docs/en/settings) [セッション保存](https://code.claude.com/docs/en/how-claude-code-works)
- Claude のキャッシュ読み書きと通常入力は別項目。トランスクリプトでは一つの応答の中間スナップショットが複数行に現れる公開事例を確認した。 [Anthropic のキャッシュ入力定義](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) [ストリーム重複の事例](https://github.com/ccusage/ccusage/issues/888)
- OTel の Agent/Inference/Tool span は連携先での観測に使える。OTLP の送達確認と再試行は、分析データセットの重複排除を代替しない。 [GenAI Agent Spans](https://github.com/open-telemetry/semantic-conventions/blob/main/docs/gen-ai/gen-ai-agent-spans.md) [GenAI Attributes](https://opentelemetry.io/docs/specs/semconv/registry/attributes/gen-ai/) [OTLP](https://opentelemetry.io/docs/specs/otlp/)
