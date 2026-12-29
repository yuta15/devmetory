# データモデル

基準: v31。物理スキーマの正本は `collector.SCHEMA`, `activity.SCHEMA`, `behavior.SCHEMA`, `structured.SCHEMA`, `work.SCHEMA`, `prompt_features.SCHEMA` および検証SQL。データ管理用2表は検証実行時に作成される。

## 1. データの粒度

| 単位 | 定義 |
|---|---|
| セッション | ログのsession_meta.id。作業ディレクトリとともに記録 |
| ソース行 | JSONLの1始まりの行番号 |
| トークンイベント | 累積値が変化し正規化された token_count の差分記録。APIリクエスト数ではない |
| 活動イベント | 指示・コンテキスト・ツール呼出等の観測記録 |
| 構造化アイテム | item_completed。元スレッドとアイテムIDを持ち得る |
| 行動 | 1つのソース行から抽出された操作。行数とは1対1ではない |
| ファイル操作 | 1セッション、1ソース行、1操作種別、1パスあたり1件 |
| 特徴量 | 初回人間指示の単語ハッシュと頻度 |

```mermaid
erDiagram
    sessions ||--o{ token_usage_events : has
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
| token_usage_events | (session_id,event_no) PK、timestamp NOT NULL | session_id TEXT、event_no INTEGER（元ログ行番号）、timestamp TEXT、input_tokens / cached_input_tokens / cache_write_input_tokens / output_tokens / reasoning_output_tokens / total_tokens INTEGER、source TEXT、mismatch INTEGER |
| agent_meta | session_id PK | session_id、parent_id、role、source は TEXT |
| activity | (session_id,line_no) PK | session_id TEXT、line_no INTEGER、timestamp/kind/name/call_id/model/effort TEXT |
| behavior_meta | session_id PK | session_id TEXT、version INTEGER（v31時点10） |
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

## 4. トークンの意味

| フィールド | 意味 |
|---|---|
| input_tokens | 入力トークン（キャッシュ済みを含む） |
| cached_input_tokens | 入力トークンのうちキャッシュヒットとして報告された部分 |
| cache_write_input_tokens | ログに存在するキャッシュ書込入力。現行主要UIの総量に独立加算しない |
| output_tokens | 出力トークン（推論分を含む） |
| reasoning_output_tokens | 出力トークンの内数として記録された推論分 |
| total_tokens | 入力+出力を基本とする報告総量または差分。既知の入力・出力から補完する場合あり |
| source | delta / mixed / reset/last（差分・直近値補完・リセット時） |
| mismatch | 同じイベントの累積差分とlast_token_usageの値が不一致なら1 |

合理性条件: total=input+output、cached≦input、reasoning≦output。NULLがある場合は完全な内訳として扱わない。reasoningの0はログ上の0であり実際の推論がなかったとの証明ではない。金額・請求量・利用枠の計算値とは区別する。

## 5. 分類・出典

activity.kindの代表値: user_message、user_message_child、user_message_fallback、context、tool_call、tool_result、token_count等。agent_metaではparent_idまたはsource=subagentで子とし、cli/vscode/exec/appServer/app_serverをメインの識別根拠とする。他を種別不明とする。

behavior.kind、target、amountは意味が種別によって異なる。例: `read_file` のtarget=パス、`git_detail` のtarget=サブコマンド、`work_phase` のtarget=フェーズ、`duration_ms` のamount=ミリ秒、`unknown_detail` のtarget=診断理由。無条件にamountを合計しない。

## 6. 時間、更新、プライバシー

- イベントtimestampはUTCのISO形式に正規化。日・月・時間の表示はJST。sessions.started_atはsession_metaの値を保持。
- 更新時はセッション配下の行を削除・再挿入する。セッションとデータの関連付けに主キーを使う。
- DBをそのまま配信コピーとして外部に公開しない（cwd、パス、リポジトリURL、ログ行番号、ハッシュ等を含む）。
- DBは元ログから再生成可能な分析用データ。現行のCREATE IF NOT EXISTSは一般的なマイグレーション機構ではない。将来互換性を壊す際は再収集/移行手順を定める。
