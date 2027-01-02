# データ品質保証

基準: v31。信頼性は、収集された事実の構造的整合性、分類の意味的正確性、統計的解釈の妥当性の3層に分ける。

## 1. 構造的検証

`log_analysis/quality` は選択済みのアダプターの照合処理で元JSONLを再走査する。収集元とセッションIDごとの正本候補をサイズ・mtime・探索順で選び、元ログの値と読み取り専用モデルからの独立集計を比較する。ユーザー実データの件数・トークン総量をハードコードしない。

| 確認対象 | 検証内容 | 不一致時 |
|---|---|---|
| SQLite integrity | PRAGMA integrity_check | error |
| 外部キー | PRAGMA foreign_key_check | error |
| 元ファイルのJSON解析 | 途中の不正レコード等 | error |
| メタデータ欠損 | セッションID/cwdなし | warning |
| 不足セッション | 候補ログとDB ID集合差 | error |
| 余分なDBセッション | 元にないDB行 | warning |
| 出典 | 出典欠損、未登録アダプター、ルート内の ID と版の不一致 | error |
| 選択範囲 | 選択したエージェント以外に属する DB 行 | warning |
| 正本パス | セッション毎の正本とDBパス | error |
| トークンの照合 | Codex の単調な累積総量は末尾値、Claude Code は同一応答の最終使用量から再計算した値を SUM(total_tokens) と比較する | error |
| 累積リセット | 総トークン累積が減少するセッション | warning、手動確認 |
| トークン算術 | total ≠ input+output、cached>input、reasoning>output、負値 | warning（現行SQLのNULL比較は判定対象外） |
| 付加情報の有無 | agent_meta・behavior_metaの欠損 | warning |

収集時にも累積差分とlast_token_usageの不一致（mismatch）、リセット、入力欠損を警告としてカウントする。検証の期待値は元ログ、SQLiteの不変条件から構成する。

## 2. イベントと分類の構造的検証

行為と使用量の対応は主キー・外部キーに加え、元の使用量行、収集元ごとの対応方式、ソース側の根拠行を検査する。Codex は不一致のない累積差分と対応可能な構造化行、Claude Code は応答単位の使用量と外側呼出行を要求する。ブラウザでは正本から除外された根拠行を含む更新を帰属不明に戻す。照合が通っても自然言語の目的や区間ベースの関連付けの精度は別途評価する。

工程分析の品質検証では、工程候補 ID と先行コマンド・結果行の参照順を検査する。合成ログで結果を対応させるケース、複数ツール応答で結果対象を特定できないケース、複数根拠の使用量を分割しないケースを検証する。工程推定率と単一工程への帰属率は記録の捕捉を示す。意味上の精度や改善候補の必要性は、元ログ・成果を確認した手動評価が必要になる。

`quality` の分類検証は、アダプターが元ログから抽出したインベントリと、保存された観測行・分析ビューを照合する。

| 検証 | 内容 |
|---|---|
| Structured event identity/content mismatch | 行番号・thread/item・fingerprint・種別の集合差 |
| Canonical structured identity mismatch | Pythonでのcanonical選択とSQLビューの集合差 |
| Structured / Canonical behavior event mismatch | raw/canonical完了イベントとobserved_event行の照合 |
| classification partition mismatch | CommandExecution・CollabAgentToolCall・SubAgentActivityそれぞれに対応する分類が1件あること |
| Conflicting structured identities | 同一thread/itemで異なるfingerprintが存在しないこと |
| Duplicate structured copies excluded | raw−canonical件数と除外数一致（重複が存在すること自体はerrorでない） |
| Explicit user event line mismatch | 出典確認済みの人間指示・DB行番号の照合 |
| Tool call line mismatch / Tool classification partition mismatch | ツール呼出の行番号と分類済み・未分類への分割の一致 |
| Explicit user events present | 明示的人間指示が存在するか。未検出はwarning |
| Behavior classification version mismatch | 現行分類バージョンとの不一致 |
| Work file / canonical work file evidence mismatch | 行動から得たファイル根拠と保存行・canonicalビューの一致 |
| Work phase partition mismatch | フェーズ抽出と実際の行の一致 |
| Work intent provenance mismatch | 人間指示由来、許可カテゴリ、重複や不正なunknown混在を検証 |
| Observed verification evidence mismatch | 観測検証のコマンドに署名・結果が付いていること |

指示特徴量の検証は、プロファイルハッシュ・方法・版の一致、初回指示行と特徴量の再演算、指示の出典、特徴量総数を照合する。初回指示の候補がないこと自体は特徴量なしとして扱う。

原ログからの再計算は一部が独立実装、一部が収集と同じ分類関数を再利用する。分類関数自体の誤りまでは検出できない。

## 3. 出力と公開条件

検証は各結果を返し、ローカルの検証フローが次の二表を単一トランザクションで置換する。

- quality_checks: 期待値、実測値、pass/warning/error。
- classification_inventory: ソース構造化イベント、canonicalイベント、除外コピー、指示出典・特徴量取得件数などの在庫情報。
- warningは手動調査を促す。errorは `log_analysis/validate.py` の非0終了となり、Makefileでの後続snapshot生成を停止する。
- データ管理画面の品質情報は最後の検証、収集DBの範囲であり、現在のUIの日付範囲だけを検証した結果ではない。
- DIR付き検証とDB全体に対する検証項目が混在する。分類バージョンや一部の整合性は全DBで検証される。同一プロファイルを全DBで使う。

## 4. 分類の意味的精度

検証passは正しい作業内容・類似性を証明しない。実ログは利用者のローカル環境で、人間が正解ラベルを記録する。

分類サンプル: `uv run python -m log_analysis.audit_samples sample --work` で出力したCSVの元ログパス・行番号を参照して、ファイル分類、指示目的の期待カテゴリIDを入力する。複数候補を評価する場合はスクリプトが示す形式を確認する。 `score` で結果を確認する。

類似度サンプル: `make similarity-sample`（combinedが既定）、またはaudit-similarity.mjsのsampleでprompt/behavior等を指定する。最大250セッションのサンプルから低スコア・閾値以上・高スコア・欠損の層を抽出する。

評価の観点:

- 欠損・未ラベル・判定不能を別に数え、評価可能な範囲を明示。
- 類似性ラベルは「similar」「different」「unknown」。消費量が似ることと、指示/操作の類似性を混同しない。
- precision=TP/(TP+FP)、recall=TP/(TP+FN)、F1=2PR/(P+R)。算出可能なラベルあり組を評価する。
- 分類識別率（何らかの分類がついた比率）と正答率は別。
- 層別抽出した評価値は自然頻度の全ログへそのまま一般化できない。ルール調整データと検証データを可能なら別にし、母集団・モデル・閾値・版・日付を記録する。
- v31に実データでの意味的精度の確定値・合格閾値はない。これは今後の評価計画。

具体的な実行方法は [ローカル運用](../operations/local-operations.md)。

## 5. 回帰テスト

Python の unittest は合成 JSONL による収集・分類・照合、書込ステージのロールバック、エラー時の配信抑止、モジュール依存を検証する。フロントエンドは作業分類・集計、類似度、欠損、近傍、比較期間の独立性、数値入力、React の SSR 描画、ECharts の SVG および棒と線の座標一致を検証する。

アダプター移行では固定した Codex 実ログから変更前後に独立に再収集し、既存の分析・分類・品質インベントリのテーブルとビューを重複を含めて比較した。Claude Code の使用量・キャッシュ・重複・欠損、Hook 設定の保全、遅延と並行再収集は合成入力で検証する。実ログでの意味的精度評価、Claude Code の実機確認は今後の課題。

Core のモジュラーモノリス化でも、固定した Codex 実ログから再収集し、スキーマ、収集 DB、配信用 DB、検証結果を比較した。比較単位は重複を含む全行で、新規生成する DB の系統 ID は比較対象外とした。 [ADR 0009](../adr/0009-modular-monolith.md)

## 6. 既知の限界・改善候補

- セッション正本のサイズ/mtimeは便宜的な選択基準であり、切断、ロールオーバー等の真の履歴完全性を証明しない。検証がサイズとmtimeの同値候補を扱うときは、最初に探索した候補を選ぶため、アダプターの探索順に依存する。
- 異なるセッション間で共有されたトークン履歴の全てを識別できない。リセット時の正確な累積再構成は未保証。
- ログが増加中の状態では走査時点の違いが整合性に影響する。欠損したイベントは復元できない。
- 読取対象パス・手法のルールは構文パターンに依存する。コマンド解釈・分類範囲を越える処理は不明。
- 指示provenanceが欠落した形式では人間指示の真数を計測できない。
- パス、識別子、単語・コマンドのハッシュは機微情報になり得る。本文除去は完全な匿名化ではない。
- 出典の追加移行と同じ DB に対する Devmetry プロセスの排他を行う。元ログが消えたセッションの自動削除と、Devmetry 以外のアプリの書き込みとの同期は保証範囲外。

読込データ量は非負整数で、同一セッション・同一行・同一パスの読込根拠と対応し、測定値が重複しないことを検証する。ログ出力の打ち切り、整形、実ファイルとの一致はこの検証の対象外。
