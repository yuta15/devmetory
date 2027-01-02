# データモデル

v31 の分析契約を複数の収集元で使用する。物理スキーマの正本は `log_analysis/storage/_schema.py`。データ管理用の2表は `save_quality` の初回実行時に作成する。

## 論理的な所有権と更新境界

| データ | 所有者と更新経路 |
|---|---|
| 元ログ、元セッション ID、ソース別観測 | 外部のエージェントが所有し、アダプターが読み取り専用で正規化・照合する |
| `sessions`、`session_sources`、`token_usage_events`、`agent_meta`、`activity`、`structured_events` | 収集が対象・正本・置換を決め、セッションリポジトリが書き込む |
| `behavior_meta`、`behavior`、`work_file_events`、`analysis_meta`、`prompt_meta`、`prompt_features` | 分類・アダプターの処理結果を、収集が同一セッションの投影としてリポジトリに渡す |
| `collection_origin`、スキーマと分析ビュー | 保存が互換性、初期化、DB の系統を管理する |
| `quality_checks`、`classification_inventory` | 品質検証が内容を決定し、ローカル検証フローが `save_quality` で両表を一括置換する |
| 通知キュー、配信用コピー | 通知キューは Hook 管理が所有するローカルファイル。配信用コピーはスナップショット処理が保存の複製 API で作成する |

セッションの置換と外部キーで連動する削除は1トランザクションで行う。付加情報は活動、行動、指示特徴量のステージごとにセーブポイントで保護する。ステージ失敗時はその部分を戻し、次の収集で補う。解析中に元ファイルが変わった場合はセッション全体の置換を戻す。

検証と監査サンプルは読み取り専用 SQL モデルを使い、一連の照会を同じ読取トランザクションで実行する。分析サーバーの読み取りモジュールは同じテーブル・ビュー契約を持つ公開用コピーを参照する。配信処理は DB ロック中に品質表を記録し、エラーがなければ SQLite のバックアップを各配置先へアトミックに置く。

## 1. データの粒度

| 単位 | 定義 |
|---|---|
| セッション | アダプター固有のセッション ID と作業ディレクトリ。Codex は既存 ID、Claude Code は `claude-code:<native_id>` を内部キーに使う |
| ソース行 | JSONLの1始まりの行番号 |
| トークンイベント | Codex の token_count の累積差分、または Claude Code の応答使用量。同一イベント数としてリクエスト数を比較しない |
| 使用量と行為の対応 | 1使用量イベント対0〜複数の根拠行。セッション内だけで対応付ける |
| 活動イベント | 指示・コンテキスト・ツール呼出等の観測記録 |
| 構造化アイテム | item_completed。元スレッドとアイテムIDを持ち得る |
| 行動 | 1つのソース行から抽出された操作。行数とは1対1ではない |
| ファイル操作 | 1セッション、1ソース行、1操作種別、1パスあたり1件 |
| 特徴量 | 初回人間指示の単語ハッシュと頻度 |

```mermaid
erDiagram
    sessions ||--|| session_sources : has
    sessions ||--o{ token_usage_events : has
    token_usage_events ||--o{ usage_activity_links : relates_to
    sessions ||--o| agent_meta : has
    sessions ||--o{ activity : has
    sessions ||--o| behavior_meta : has
    sessions ||--o{ behavior : has
    sessions ||--o{ structured_events : has
    sessions ||--o{ work_file_events : has
    sessions ||--o| analysis_meta : has
    sessions ||--o| prompt_meta : has
    prompt_meta ||--o{ prompt_features : contains
```

`agent_meta.parent_id`は論理的な親参照。外部キー制約はなく、収集範囲外や欠損もあり得る。品質・分類在庫表はDB/検証範囲の集計別表。

## 2. テーブル辞書

INTEGER/TEXTはSQLiteの宣言型。下記に挙げた列名はv31実装と対応する。

| テーブル | 主キー/制約 | 列と意味 |
|---|---|---|
| sessions | session_id PK、path UNIQUE NOT NULL、cwd NOT NULL | session_id TEXT、path TEXT（正規化されたJSONL絶対パス）、cwd TEXT、repository TEXT、branch TEXT、started_at TEXT、mtime_ns INTEGER、size INTEGER |
| collection_origin | singleton=1 | origin_id TEXT。DB の系統を表す生成時の UUID。コンピューター名や利用者名を含まず、バックアップ間で引き継ぐ |
| session_sources | session_id PK、(agent,native_id) UNIQUE | agent TEXT、native_id TEXT、adapter_version INTEGER。セッションの削除に連動する |
| token_usage_events | (session_id,event_no) PK、timestamp NOT NULL | session_id TEXT、event_no INTEGER（元ログ行番号）、timestamp TEXT、input_tokens / cached_input_tokens / cache_write_input_tokens / output_tokens / reasoning_output_tokens / total_tokens INTEGER、source TEXT、mismatch INTEGER |
| usage_activity_links | (session_id,event_no,line_no) PK、(session_id,event_no) FK、ON DELETE CASCADE | line_no は関連する操作の根拠行、method は codex_window または assistant_response。使用量は token_usage_events に保持 |
| agent_meta | session_id PK | session_id、parent_id、role、source は TEXT |
| activity | (session_id,line_no) PK | session_id TEXT、line_no INTEGER、timestamp/kind/name/call_id/model/effort TEXT |
| behavior_meta | session_id PK | session_id TEXT、version INTEGER（現行12） |
| behavior | 明示PKなし | session_id TEXT、line_no INTEGER、timestamp/kind/target TEXT、amount INTEGER。1ログ行から複数行生成 |
| structured_events | (session_id,line_no) PK | session_id TEXT、line_no INTEGER、thread_id/item_id/turn_id/event_type/timestamp TEXT、started_ms/completed_ms INTEGER、status TEXT、exit_code INTEGER、fingerprint TEXT |
| work_file_events | (session_id,line_no,operation,path) PK | session_id TEXT、line_no INTEGER、timestamp/operation/path/category/scope/evidence TEXT（全列NOT NULL）。operationはread/edit、evidenceはobserved/static |
| analysis_meta | session_id PK、version/profile_hash/method NOT NULL | session_id TEXT、version INTEGER（現行1）、profile_hash TEXT、method TEXT |
| prompt_meta | session_id PK、line_no/feature_count/method NOT NULL | session_id TEXT、line_no INTEGER（初回明示指示の行）、feature_count INTEGER（語の総頻度）、method TEXT |
| prompt_features | (session_id,feature) PK、各列NOT NULL、count>0 | session_id TEXT、feature TEXT（SHA-256）、count INTEGER |
| quality_checks | 明示PKなし | name/expected/actual/status TEXT（最後の検証結果を置換） |
| classification_inventory | name PK | name TEXT、count INTEGER（分類・出典などの在庫数） |

sessionsを参照する付加表は外部キーON DELETE CASCADE。prompt_featuresはprompt_metaを参照する（CASCADE）。個別の列がNOT NULLと宣言されていない場合、欠損を持ち得る。

インデックス: event_time(token_usage_events.timestamp)、behavior_session(behavior.session_id,timestamp)、structured_identity(structured_events.thread_id,item_id)、work_file_time(work_file_events.timestamp)。

## 3. ビュー

| ビュー | 入力・規則 |
|---|---|
| analysis_events | token_usage_events JOIN sessions、cwd・repository・local_dayを追加。local_dayは+9hのJST日付 |
| canonical_structured_events | 同一thread_id・item_id・fingerprintの行を1件に絞る。session_id=thread_idを最優先、次にsession_idとline_no。識別子欠損時はソース行単位で保持。同じIDでfingerprintが異なる事象は残すが検証error |
| analysis_behavior | 構造化イベントと関連するbehaviorはcanonicalなソース行のみ。それ以外のbehaviorを保持 |
| analysis_work_files | 同じcanonical条件でwork_file_eventsを絞る |

rawな構造化イベントを保持したまま分析ビューで重複を抑える。token_usage_eventsの重複抑制（同じセッションIDの正本選択）とは別の処理であり、異なるセッション間のトークンの引継ぎ重複を一般的には証明・排除していない。

対応表はセッションリポジトリが行動データと一括置換する。Codex で正本ビューから対応行が一つでも除外される場合、元の使用量を帰属不明にする。集計では対応表との JOIN が作る行を足さず、各使用量イベントを一度だけ集計する。対応表のないスナップショットは使用量と行為の関連付けなしとして読める。

- `codex_window` はターン開始または直前の使用量更新以降に外側呼出と結果の組が一つあり、結果が次の使用量更新の直前にある場合に限る。呼出 ID の一致と、呼出・結果の間にある完了イベントのスレッド ID・ターン ID・アイテム ID を確認する。使用量はリセットや不一致のない累積差分で、直近値と総量が一致するものを対象にする。
- `assistant_response` は Claude Code の使用量と同じ応答キーを持つツール呼出を関連付ける。ストリーム中の同じツール ID は最初の行を根拠にし、ID がない場合や他の応答と ID を共有する場合は、その応答の使用量を帰属不明にする。

ブラウザの画面間連携には `session_id` を使う。分類とモデルは全観測範囲から作るセッション属性、時系列と操作件数は日時を持つ記録の集計、期間比較の掘り下げは比較に採用した ID の集合。ID が共通でも粒度は異なる。セッションの詳細は記録種別ごとに欠損を保持する。 [分析手法](analysis-methodology.md)

行動投影の版12から、`behavior.kind` に工程分析用の記録を追加する。表構成と `usage_activity_links` の粒度は維持する。

| kind | target | amount |
|---|---|---|
| `process_cue` | 工程候補 ID | NULL |
| `process_boundary` | NULL | NULL |
| `process_command_repeat` | NULL | 同一セッション内の先行コマンド行番号 |
| `process_exit_code` | NULL | 構造化コマンドの終了コード |
| `process_result` | failed / exit_zero / completed | 関連する結果のログ行番号 |
| `process_workdir` | Git 操作の起点ディレクトリ | NULL |
| `process_agent_target` | 構造化記録の対象セッション ID | NULL |

コマンド・メッセージ・結果の本文は工程分析用に保存しない。関連する先行行が正本ビューで除外された場合、分析サーバーはその対応による改善候補を作らない。

## 4. トークンの意味

| フィールド | 意味 |
|---|---|
| input_tokens | 入力トークン（キャッシュ済みを含む） |
| cached_input_tokens | 入力トークンのうちキャッシュヒットとして報告された部分 |
| cache_write_input_tokens | ログに存在するキャッシュ書込入力。現行主要UIの総量に独立加算しない |
| output_tokens | 出力トークン（推論分を含む） |
| reasoning_output_tokens | 出力トークンの内数として記録された推論分 |
| total_tokens | 入力+出力を基本とする報告総量または差分。既知の入力・出力から補完する場合あり |
| source | delta / mixed / reset/last（Codex の差分・補完・リセット時）、request（Claude Code の応答使用量） |
| mismatch | 同じイベントの累積差分とlast_token_usageの値が不一致なら1 |

合理性条件: total=input+output、cached≦input、reasoning≦output。NULLがある場合は完全な内訳として扱わない。reasoningの0はログ上の0であり実際の推論がなかったとの証明ではない。金額・請求量・利用枠の計算値とは区別する。

## 5. 分類・出典

activity.kindの代表値: user_message、user_message_child、user_message_fallback、context、tool_call、tool_result、token_count等。agent_metaではparent_idまたはsource=subagentで子とし、cli/vscode/exec/appServer/app_serverをメインの識別根拠とする。他を種別不明とする。

behavior.kind、target、amountは意味が種別によって異なる。例: `read_file` のtarget=パス、`git_detail` のtarget=サブコマンド、`work_phase` のtarget=フェーズ、`duration_ms` のamount=ミリ秒、`unknown_detail` のtarget=診断理由。無条件にamountを合計しない。

## 6. 時間、更新、プライバシー

- イベントtimestampはUTCのISO形式に正規化。日・月・時間の表示はJST。sessions.started_atはsession_metaの値を保持。
- 更新時はセッション配下の行を削除・再挿入する。セッションとデータの関連付けに主キーを使う。
- DBをそのまま配信コピーとして外部に公開しない（cwd、パス、リポジトリURL、ログ行番号、ハッシュ等を含む）。
- DBは元ログから再生成可能な分析用データ。v31 DB は出典表の初回作成時に既存セッションを Codex に帰属させる。既存キー・ビューの列は維持する。ロールバックには更新前のバックアップを使う。


## 7. ソースごとの観測範囲

| 共通の意味 | Codex | Claude Code |
|---|---|---|
| セッション・証跡 | session_meta と JSONL パス・行番号 | トップレベル JSONL のセッション ID、cwd、ブランチ、パス・行番号 |
| タスク・ターン | 観測された開始・終了、構造化アイテムの turn_id | メッセージやリクエストの記録を使用。ユーザーの職務上のタスクへの対応は未取得 |
| 人間指示 | 明示イベントまたは人間由来のメタデータ。該当する初回指示から特徴量を作る | user role は fallback。ツール結果は別種別で、人間指示・指示類似度の母集団に入れない |
| AI 応答・モデル | 応答の活動種別、モデル設定と推論レベル | 応答行と報告モデル。モデルの推論レベル・推論トークン内訳は未取得 |
| トークン | 元ログの累積・直近値 | session 内の message.id と requestId で同一応答を識別し、最後の usage を採用。requestId 欠損時は message.id を使う。message.id がない使用量は未帰属として除外 |
| ツール・コマンド・ファイル | 呼出、結果、構造化された実行・ファイル観測と保守的な静的分類 | tool_use を call ID で集約し、Bash、読み書きツール等を静的分類。活動表は1行につき先頭のツール参照、行動表は全観測呼出を保持 |
| 親子・通信 | 明示された親 ID、子由来、通信・直接呼出・終了・内部参照を別々に保持 | 親子、通信、子の使用量は未取得。トップレベルのログだけを対象とする |
| 実行区間・結果 | 観測時刻が揃う構造化アイテムに限り実行時間と終了コードを使用 | 応答や呼出・結果の記録時刻。コマンドの開始終了や終了コードは未取得 |
| 実行環境・出典 | origin_id + agent + native_id、元ログパス、行番号 | 同じ契約。端末名、CI ID、組織は集約時に明示登録する |

Claude Code の総入力は通常入力、キャッシュ読み込み、キャッシュ書き込みの合計。全項目が非負整数で揃う場合にだけ入力量を確定し、総量は入力と出力が揃う場合に確定する。キャッシュ列は入力の内数。記録がない内訳は NULL のまま保持する。ストリーミングの最終 usage を採用する規則はローカル記録に限る。セッションを跨ぐフォークや先行履歴の再掲を一般的に識別する保証はない。分析画面で収集元を絞れる。 [設計判断と調査資料](../adr/0008-agent-adapters-and-hooks.md)

## 観測境界の追加案

物理テーブル名・版は初回の収集実装時に決める。次の論理契約を追加し、既存の使用量と正本ビューは基準として維持する。

| 投影 | 識別・保持する情報 |
|---|---|
| 観測ターン | DB 系統・収集元・ネイティブスレッド ID・ネイティブターン ID。開始・終了の時刻と出典行、終了・中断・片端欠損・競合の状態。Codex では開始・終了・中断を同じスレッドと turn_id で対応付け、正本の順序と競合を検証する。ID が足りない境界は証跡として保持し、確定ターン件数に入れない |
| 作業とターンの所属 | 明示的な作業 ID と名前空間がある場合だけ、複数の観測ターンを結ぶ。所属の出典・方法・版を記録。対応がない場合の表示単位は観測ターンまたはセッション |
| 委譲関係 | 起点の正本操作と親ターン、受け手のスレッド、照合できる場合は受け手のターン、関係種別、出典行。親 ID はスレッド間の関係。委譲元ターンは正本呼出の turn_id と受け手識別子を根拠にし、受け手のターンは独立して照合する |
| 使用量・操作の所属 | 使用量は既存の `(session_id,event_no)`、操作は正本の根拠行を参照。明示 ID、検証済みの境界照合、曖昧、未帰属を識別。帰属はイベントあたり高々1件。複数候補は一つに配分せず、候補根拠と未帰属の使用量を区別 |
| コンテキスト観測 | 出典行と時刻、モデル・ターン/リクエストの関連、報告上限、直接占有量、圧縮種別。取得できる値だけ保持し、圧縮の同一性を確認できた表現のみ統合 |

ログ形式の解釈は各アダプターが行い、公開正規化行に出典を付与する。storage が既存の置換トランザクションでセッション内の投影を更新する。クロスセッション関係は読取モデルで突合し、収集順に依存せず、孤立・循環・競合では帰属を確定しない。子の自己使用量を正本イベントから一度数え、親への既包含・履歴再掲・所有不明の区間が解決しない場合はタスク全体値を出さず、観測範囲を示す。終了・中断はログ上のライフサイクルとして扱う。再開は同じ ID の証跡を更新し、新しい ID の作業所属は明示根拠を待つ。Hook は収集開始の通知として扱う。旧データは未取得として読めるようにし、追加投影はセッション単位で再収集する。ログ本文、ツール引数や出力を追加保存しない。


Codex アダプター版2から、開始・終了・中断の活動行では `activity.call_id` に検証可能な非空のターン ID を格納する。ツール行の `call_id` は既存の呼出 ID で、行種別によって識別する。旧投影ではターン ID は欠損で、再収集後に取得できる。行動投影版13ではリリースと要件整理の工程手がかりを追加した。既存テーブルの列は変わらない。

### タスク画面で使う観測行

タスク ID は `activity.call_id`、用途ごとの一意な参照は `session_id` と開始行を使う。タスクの消費量、時間、操作集計は分析サーバーで導出する。ファイルの正規化パスは既存の `analysis_work_files` で照合し、`analysis_behavior` の同一行・同一パスの読込・編集出現数を使って反復を保持する。

分類版14は `behavior` に `read_bytes` を追加する。 `target` は対応する読込ファイルの正規化パス、`amount` はログに記録された出力の UTF-8 バイト数。構造化イベントの正本選択は `analysis_behavior` で適用する。測定可能な空出力は 0、粒度や対応が足りない読込には行を作らない。既存の SQLite テーブルとセッション単位の置換を利用する。
