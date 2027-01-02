# ローカル運用・検証ガイド

基準: Codex Analytics v31。既存ソースのルートに本ドキュメントを配置した状態での手順。Devmetryへのコード改名は実施していない。

## 1. 導入・起動

```bash
make setup
make test
make collect
make build
make start
```

http://127.0.0.1:8765 を開く。Python 3.11以上、uv、Node/npm、makeが必要。初回setupではPython依存とnpm依存を取得する。

## 2. 日常運用

| 操作 | コマンド | 備考 |
|---|---|---|
| 新規・更新ログ収集 | `make collect` | 増分判定。検証、配信用コピー作成を含む |
| ディレクトリ配下の収集 | `make collect DIR=/path/to/project` | 既存DBの他範囲は削除しない |
| 全対象の再解析 | `make collect FORCE=1` | 元ファイルがあれば再解析して置換する。DBを空にする操作ではない |
| 検証のみ | `make validate` | quality_checks等の結果を更新 |
| 配信用DB更新 | `make snapshot` | 検証を先に行う |
| フロントのビルド | `make build` | Vite |
| 収集＋ビルド | `make publish` | ローカルの手順。公開サービスへのアップロードではない |
| 停止 | サーバ端末で Ctrl+C | SQLiteの元DBは残る |
| テスト | `make test` | 合成データの回帰テスト、モジュール依存の検査、フロントエンドのテスト |

DATEフィルタや表示ページだけの変更はUIで行う。収集後は画面の再読込みアイコンを使用する。セッションログの時間はUTC、表示はJST。

## 3. 既存データを引き継ぐ

Core のモジュラーモノリス化では、既存のマルチエージェント DB と配信用コピーを引き継げる。この変更に伴う移行コマンド、強制再収集、Hook の再登録は不要。

v31 の Codex DB を使用する場合は、既存の `analytics.sqlite3` をバックアップする。初回の収集・検証・スナップショットで出典表を追加し、既存行を Codex に帰属させる。既存の分析行の再収集は必須ではない。旧版へ戻す場合はバックアップを復元する。

```bash
make setup
make snapshot
make build
make start
```

元ログ・プロファイルとの照合が必要なため、元のログが参照できない場合はsnapshotの検証が成功しないことがある。以前のDBだけで機械的に検証を成功とする手順は提供しない。

分類・特徴量の仕様を変更した場合は全対象を同じプロファイルで再解析。完全に別データセットにする場合は、旧DBをバックアップして別の作業ディレクトリで新規収集する。配信用DBも更新する。

開発プロセスの工程推定と改善候補を既存 DB に反映するには `make collect` を実行する。行動解析の版を更新したため、対象の元ログは増分収集でも再解析される。全対象を明示的に再解析する場合は `make collect FORCE=1` を使用する。元ログを参照できない履歴では既存の操作・使用量を表示し、新しい工程の根拠や候補が不足する。テーブル構成の変更は不要。

## 4. カスタムログルート

```bash
uv run python -m log_analysis.collector /path/to/project --root /path/to/sessions --db analytics.sqlite3
uv run python -m log_analysis.validate --root /path/to/sessions --db analytics.sqlite3 --directory /path/to/project
```

Makefile でも同じ条件を指定できる。例は `make collect AGENT=codex ROOT=/path/to/sessions DIR=/path/to/project`。独立した検証用コピーは `DB=/path/to/test.sqlite3 FRONTEND_DIR=/path/to/preview` で出力先を切り替える。 `AGENT=claude-code` の ROOT は projects 相当のディレクトリ。検証範囲を単一エージェントに絞っても、配信用コピーには DB の他の行も含まれる。

## 5. 独自プロファイル

`log_analysis/profiles/example.json` を参考にルールを作る。

```bash
make collect FORCE=1 PROFILE=log_analysis/profiles/example.json
make validate PROFILE=log_analysis/profiles/example.json
```

プロファイルのハッシュが一致する必要があるため、全セッションに同じプロファイルを適用する。DIRを指定した場合でも全DBに対してプロファイル整合性を確認する検証が存在する。

## 6. SQLでの簡易照合

```sql
-- 登録済みセッションとトークン記録のあるセッションを区別
SELECT
  COUNT(DISTINCT s.session_id) AS registered,
  COUNT(DISTINCT t.session_id) AS with_tokens,
  SUM(t.total_tokens) AS total
FROM sessions s
LEFT JOIN token_usage_events t USING(session_id);

-- JSTの日別集計（UIの総量に対応する記録値）
SELECT
  local_day AS date,
  COUNT(DISTINCT session_id) AS sessions,
  SUM(total_tokens) AS total,
  SUM(input_tokens) AS input,
  SUM(output_tokens) AS output
FROM analysis_events
GROUP BY local_day
ORDER BY local_day;

-- ディレクトリによる収集範囲の確認
SELECT cwd, COUNT(*) AS sessions
FROM sessions GROUP BY cwd ORDER BY sessions DESC;

-- 構造化イベントのコピー除外状況
SELECT (SELECT COUNT(*) FROM structured_events) AS raw,
       (SELECT COUNT(*) FROM canonical_structured_events) AS canonical;

-- 検証結果
SELECT name, expected, actual, status FROM quality_checks;
```

実行例: `sqlite3 -header -column analytics.sqlite3`。日別セッション件数は複数日を跨ぐIDが重複するため、単純に合計して全登録数とは比較しない。

## 7. 実データを用いた意味的評価

```bash
# 人間指示・コマンド・エージェント操作の層別サンプル
uv run python -m log_analysis.audit_samples sample --output classification-samples.csv
uv run python -m log_analysis.audit_samples score classification-samples.csv

# ファイル種別・指示目的の層別サンプル
uv run python -m log_analysis.audit_samples sample --work --output work-samples.csv
uv run python -m log_analysis.audit_samples score work-samples.csv
```

sample後にCSVのexpected列を元ログを確認して手で埋める。未判定は空欄または?。人間指示・エージェント・ファイル分類は単一ラベル、コマンド・指示目的には複数カテゴリをパイプ(|)区切りで指定可能。予測・正解はスクリプトが許可するID集合から選ぶ。scoreはラベル件数、完全一致、カテゴリ別precision/recallとTP/FP/FNを出力する。分類CSVにはF1の自動出力はないため必要に応じ算出する。

```bash
# 指示＋行動類似度
make similarity-sample
# JSONのexpectedを記入後
cd frontend
node audit-similarity.mjs score ../similarity-samples.json

# 指示のみ・行動のみを別に評価
node audit-similarity.mjs sample --mode prompt --output ../prompt-samples.json
node audit-similarity.mjs sample --mode behavior --output ../behavior-samples.json
```

JSONのexpectedにはsimilar/different/unknown。スコアに引っ張られずに観測目的・行動の近さをラベル付けする。消費量はラベル判断の根拠としない。scoreは精度、再現率、F1、層別集計、未ラベル・欠損等を報告する。

両サンプル出力は既存ファイルの上書きをしない。同名で再生成する前に既存結果を別のファイルへ保管する。独自プロファイルの分析は `CODEX_ANALYTICS_PROFILE=log_analysis/profiles/example.json` をPythonコマンドに設定して同じルールで評価する。

## 8. トラブルシューティング

| 症状 | 確認 |
|---|---|
| DBが見つからない | make collect / make snapshot / make build、起動ディレクトリ |
| UIに古い値が出る | 直下・frontend/public・frontend/distのコピーの生成時刻、UI再読込、検証errorの有無 |
| セッション件数が想定より少ない | DIR、期間、通常メインと全登録の違い、同一IDのコピー選択、トークンなしセッション |
| 総トークンが原ログ集計と異なる | 累積値を重複加算していないか、正本IDの比較、対象ディレクトリ・期間の一致、リセット/欠損 |
| 人間指示が0/未取得 | provenance・旧明示イベント、種別不明、fallbackの取得状況。未取得を人間の操作なしと断定しない |
| 比較候補が少ない | 期間全体の記録・同分類・モデル/推論レベル・役割・±規模差・類似度・欠損を確認 |
| 期間比較で差分なし | A/Bの実際の日付、共通規模区間の件数、基準0、モデル条件 |
| 分類が変わらない | FORCE=1、PROFILEの一致、旧DBを誤って表示していないか |
| npm installの警告・ビルド失敗 | Node/npmの互換性、依存のインストールスクリプトの承認設定。承認する場合は実際の処理を確認 |

## 9. データ保護

DB、ログ、監査サンプル、node_modules、distなどはGit管理対象外とする。既存.gitignoreの対象を確認し、別名の個人データやサンプルもcommitしない。成果物を共有する際は、DBを同梱しない。

サーバをlocalhost以外へ公開しない。リモート閲覧を提供する場合は認証、アクセス制御、暗号化、プライバシー設計を別途検討する。


## 10. Hook の導入・復旧

```bash
make hook-install AGENT=codex
make hook-install AGENT=claude-code
make hook-status
make hook-drain
make snapshot
make hook-uninstall AGENT=codex
```

- 対応下限は Codex CLI 0.180.0、Claude Code 2.1.0。導入前に `--version` とユーザーの JSON 設定を検査する。Hook 導入はエージェントのインストールを伴わない。Codex は `/hooks` で各登録を確認・承認する。Claude Code の Hook は、CLI が適用する設定の優先順位、信頼、管理ポリシーに従う。 [Codex Hooks](https://developers.openai.com/codex/hooks) [Claude Code Hooks](https://code.claude.com/docs/en/hooks)
- `hook-status` は設定に存在するイベントと未処理ファイル数を示す。CLI 内の有効化、信頼、管理ポリシーは各 CLI 内で確認する。 `make setup` はアプリの依存関係を導入する。
- ユーザー設定の既存内容は保持する。変更前の内容は同じディレクトリの `hooks.json.devmetry.bak` または `settings.json.devmetry.bak` へアクセス権を絞って保存する。設定は一時ファイルから置換する。失敗時はエラーを確認し、必要に応じてバックアップとの差分を確認して復元する。現在の設定に後から加わった変更があればそちらも保持する。
- Hook コマンドは設定時点のチェックアウトと Python の位置を解決する。別端末、チェックアウト移動、仮想環境を作り直した場合は再設定する。独自プロファイルを使う場合は収集・検証と同じ `PROFILE` を `hook-install` に渡す。プロファイルの異なる DB への書き込みは保留する。
- Hook が更新するのは既定の元 DB。DB・通知ファイルはローカルに置く。 `hook-drain` で保留中のファイルを再読し、 `make snapshot` の後にブラウザを再読み込みする。対象ログの保持期間切れや未対応のログ配置が原因の場合は、対象を確認して手動収集する。Codex の既定探索には `archived_sessions` が含まれない。
- クラッシュやタイムアウトで追いかけ収集が途切れても、書き込み済みの通知は後から再処理できる。異常な通知 JSON が残った場合は `analytics.sqlite3.hooks/` 内の対象ファイルを調べる。通知には ID とパスが含まれるため共有しない。


## ダッシュボードの起動

`make build` の後で `make start` を実行する。集計 API を含む配信は Node.js で動作する。開発中に Vite を使う場合は、分析サーバーを既定ポート8765で起動してから `cd frontend && npm run dev` を実行する。既存 DB のターン ID と最新版の工程候補は `make collect FORCE=1` で再収集する。

タスクと操作分析の読込データ量を既存 DB に補うには、元ログがある環境で `make collect` を実行する。分類版14への更新は変更判定に含まれる。表示時に参照するユーザー指示・コマンドには、公開時と同じ元ログが必要。ログが更新されたら再収集後に画面を再読み込みする。
