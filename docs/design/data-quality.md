# データ品質保証

基準: v31。信頼性は、収集された事実の構造的整合性、分類の意味的正確性、統計的解釈の妥当性の3層に分ける。

## 1. 構造的検証

`log_analysis/validate.py` は元JSONLを再走査し、同一セッションIDの正本候補をサイズ・mtimeで選択する。DBから別経路で集計し、一致を比較する。ユーザー実データの件数・トークン総量をハードコードしない。

| 確認対象 | 検証内容 | 不一致時 |
|---|---|---|
| SQLite integrity | PRAGMA integrity_check | error |
| 外部キー | PRAGMA foreign_key_check | error |
| 元ファイルのJSON解析 | 途中の不正レコード等 | error |
| メタデータ欠損 | セッションID/cwdなし | warning |
| 不足セッション | 候補ログとDB ID集合差 | error |
| 余分なDBセッション | 元にないDB行 | warning |
| 正本パス | セッション毎の正本とDBパス | error |
| 累積トークンの照合 | 単調な総量ログのみ。各セッションの末尾累積値とSUM(total_tokens)を比較し、全体も集計 | error |
| 累積リセット | 総トークン累積が減少するセッション | warning、手動確認 |
| トークン算術 | total ≠ input+output、cached>input、reasoning>output、負値 | warning（現行SQLのNULL比較は判定対象外） |
| 付加情報の有無 | agent_meta・behavior_metaの欠損 | warning |

収集時にも累積差分とlast_token_usageの不一致（mismatch）、リセット、入力欠損を警告としてカウントする。検証の期待値は元ログ、SQLiteの不変条件から構成する。

## 2. イベントと分類の構造的検証

`log_analysis/classification_quality.py` は原ログを再読込し以下を比較する。原ログ照合とDB内部の照合を組み合わせる。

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

`prompt_features.audit` はプロファイルハッシュ・方法・版の一致、初回指示行と特徴量の再演算、指示の出典、特徴量総数を照合する。初回指示の候補がないこと自体は特徴量なしとして扱う。

原ログからの再計算は一部が独立実装、一部が収集と同じ分類関数を再利用する。分類関数自体の誤りまでは検出できない。

## 3. 出力と公開条件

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

Python unittest: collector、validate、structured、behavior、classification_quality、work、prompt_features等を合成JSONLで検証。フロントエンド: 作業分類・集計、類似度、欠損、近傍、比較期間の独立性、数値入力、ReactのSSR描画、EChartsのSVGおよび棒/線の座標一致を検証。

v31提供時点にPython 29件、フロントの回帰テスト、TypeScript型チェック、ビルドが成功した。実ログでの精度評価とブラウザ上の全画面目視確認は未完。テスト件数は変更により増減する。

## 6. 既知の限界・改善候補

- セッション正本のサイズ/mtimeは便宜的な選択基準であり、切断、ロールオーバー等の真の履歴完全性を証明しない。
- 異なるセッション間で共有されたトークン履歴の全てを識別できない。リセット時の正確な累積再構成は未保証。
- ログが増加中の状態では走査時点の違いが整合性に影響する。欠損したイベントは復元できない。
- 読取対象パス・手法のルールは構文パターンに依存する。コマンド解釈・分類範囲を越える処理は不明。
- 指示provenanceが欠落した形式では人間指示の真数を計測できない。
- パス、識別子、単語・コマンドのハッシュは機微情報になり得る。本文除去は完全な匿名化ではない。
- ローカルDBの自動削除・マイグレーション・排他制御は現行の保証対象外。
