# システムアーキテクチャ

基準: v31。論理的責務の設計を記述し、現行のPythonモジュール群とReact SPAを実装構造として示す。将来のアダプタ分離等は [ロードマップ](../product/roadmap.md) に記載する。

## 1. 構成

ログの収集・変換・検証・スナップショット生成は `log_analysis/` に配置する。分類プロファイルは同パッケージの `profiles/`、Pythonテストは `tests/` に置く。ルートの `Makefile` から各モジュールを実行し、収集結果はプロジェクト直下の `analytics.sqlite3` に保存する。

```mermaid
flowchart TB
    subgraph PC["利用者のローカルPC"]
        L["~/.codex/sessions/**/*.jsonl"]
        subgraph COL["log_analysis/ の収集・変換"]
            C["collector.py"]
            A["activity.py / structured.py"]
            B["behavior.py / shell_scan.py / js_extract.cjs"]
            W["work.py / prompt_features.py"]
            R["profiles/*.json"]
            C --> A
            C --> B
            C --> W
            R --> W
        end
        L --> C
        C --> DB[("analytics.sqlite3")]
        L --> Q["log_analysis/validate.py + log_analysis/classification_quality.py"]
        DB --> Q
        Q -->|"成功: error 0"| S["log_analysis/snapshot.py"]
        DB --> S
        S --> F[("frontend/public / dist: SQLite")]
        F --> H["python -m http.server :8765"]
        UI["React SPA"] -->|"同一オリジン fetch"| H
        H --> UI
        UI --> SQL["sql.js / WASM"]
        SQL --> M["分類・統計・類似度（TypeScript）"]
        M --> E["MUI / ECharts"]
    end
```

HTTPは静的アセット配信のみ。Web API、常時起動する収集サービス、データベースサーバ、クラウドサービスは不要。初回に依存関係を取得する環境が必要。

## 2. 主要責務

| モジュール | 責務 |
|---|---|
| log_analysis/collector.py | ファイル探索、セッション識別、累積値→差分値、DBへの保存、増分更新 |
| log_analysis/structured.py | 構造化イベント・人間指示の識別、観測操作の抽出、canonicalビュー |
| log_analysis/activity.py | 活動記録、モデル、推論レベル、エージェントメタ情報 |
| log_analysis/behavior.py | 観測/静的操作の整理、種別、分類バージョン |
| log_analysis/shell_scan.py | シェルコマンドの安全な静的分割 |
| log_analysis/js_extract.cjs | TypeScriptのASTでJavaScriptツール参照を抽出。コード評価なし |
| log_analysis/work.py | ファイル種別、指示目的、フェーズ、検証シグネチャのルール |
| log_analysis/prompt_features.py | Janome・英語単語処理、ハッシュ化、特徴量保存と照合 |
| log_analysis/validate.py | ログ・DBの整合性、検証結果保存 |
| log_analysis/classification_quality.py | 構造化イベント、指示、分類パーティション等の照合 |
| log_analysis/snapshot.py | SQLite backup APIによる公開用コピー |
| log_analysis/audit_samples.py | 分類・指示目的のサンプリングとラベル評価 |
| frontend/audit-similarity.mjs | 類似度サンプリングとラベル評価（UIの純粋関数を共有） |
| frontend/src/main.tsx | SQLite読込、フィルタ、状態管理、画面・集計 |
| frontend/src/work-analysis.ts / work-metrics.ts | 作業分類と分析 |
| frontend/src/similarity.ts | 指示/行動類似度、近傍抽出、比較ロジック |
| frontend/src/statistics.ts / period-analysis.ts | 統計量、相関、比較区間 |
| frontend/src/charts.tsx / trend-charts.tsx | 可視化、複合グラフの共通処理 |
| frontend/src/*-view.tsx 等 | ユーザー向けの各分析画面 |

## 3. データの流れ

1. JSONLをセッション単位で走査し、正本候補を決定する。
2. コアのセッション/トークンを保存する。活動・行動・特徴量の段階は分離して保存し、失敗時の再収集を可能にする。
3. 収集結果を元ログと照合し、DBの整合性と分類パーティションを検証する。
4. 検証エラーがなければコピーを生成し、静的HTTPで配信する。
5. ブラウザはsql.jsでコピーを読み込み、配列に変換してDBハンドルを閉じる。
6. Reactの状態とメモ化した集計・分析を使用して、日時・ディレクトリ条件で表示を再計算する。

```mermaid
sequenceDiagram
    actor User
    participant C as Collector
    participant L as JSONL
    participant D as SQLite
    participant V as Validate
    participant S as Snapshot
    participant U as UI
    User->>C: make collect
    C->>L: scan / read
    C->>D: 置換保存（コア・付加情報）
    C->>V: make snapshot の前段
    V->>L: 元情報の照合
    V->>D: 整合性確認・検証結果保存
    alt error なし
      V->>S: 続行
      S->>D: backup
      S-->>U: 配信用DB
      User->>U: 再読み込み
      U->>U: DB読込・集計
    else error あり
      V-->>User: 終了コード非0
    end
```

## 4. 責務境界・依存関係

- 分析時にCodexのログやソースコードへブラウザが直接アクセスする必要はない。収集層が利用可能な観測情報へ正規化する。
- 生ログの内容を永続化せず、必要なメタデータ・分類結果・統計的特徴を保存する。
- データ品質検証は収集処理の成果を検証する。ただし分類・特徴量の再演算の一部は同一関数を共有するため、意味的な正解の独立検証ではない。
- ContexaやGitHubは実行に必要なコンポーネントではない。
- 現行は物理的に一つのローカルアプリケーション。クリーンアーキテクチャの厳密な依存規則やプラグイン契約を実装した構成ではない。

## 5. 非機能要件・制約

| 領域 | 現行の設計 |
|---|---|
| プライバシー | localhost bind、分析データの外部送信を必要としない、本文保存なし |
| 更新整合性 | SQLiteトランザクション、外部キー、バックアップとファイル置換 |
| 障害 | 収集失敗を段階別に記録。検証errorで配信更新を止める |
| パフォーマンス | mtime/サイズ/バージョンによる増分更新、SQLiteビュー、ブラウザ側useMemo |
| 可用性 | 個人端末でのオンデマンド実行。常時稼働・HAなし |
| 拡張性 | プロファイルで汎用分類を拡張、共通分析関数。異なるエージェントの取り込み契約は未設計 |

SQLiteスナップショット全体をメモリに読み込むため、ログ量の大幅な増加では転送・メモリ・近傍探索コストが増加する。大規模化に対する定量的性能測定やSLOは未確立。ログが書き換わる最中の収集、複数collector/並行snapshotの排他制御、認証・アクセス制御は保証しない。

## 6. 技術選定

Python 3.11+ / uv、SQLite、Janome 0.5.0、Node.js・TypeScript、React 18、Vite 6、MUI 6、ECharts 5、sql.js 1.x（詳細な版はlockファイルを正本とする）。

選定理由は [ADR](../adr/README.md) を参照する。
