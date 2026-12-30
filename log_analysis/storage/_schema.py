"""SQLite schema shared by collection and the analysis read model."""

SCHEMA = """CREATE TABLE IF NOT EXISTS sessions (session_id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL, cwd TEXT NOT NULL, repository TEXT, branch TEXT, started_at TEXT, mtime_ns INTEGER, size INTEGER);
CREATE TABLE IF NOT EXISTS token_usage_events (session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE, event_no INTEGER, timestamp TEXT NOT NULL, input_tokens INTEGER, cached_input_tokens INTEGER, cache_write_input_tokens INTEGER, output_tokens INTEGER, reasoning_output_tokens INTEGER, total_tokens INTEGER, source TEXT, mismatch INTEGER, PRIMARY KEY(session_id,event_no));
CREATE INDEX IF NOT EXISTS event_time ON token_usage_events(timestamp);
CREATE VIEW IF NOT EXISTS analysis_events AS SELECT e.*,s.cwd,s.repository,DATE(e.timestamp,'+9 hours') AS local_day FROM token_usage_events e JOIN sessions s USING(session_id);
CREATE TABLE IF NOT EXISTS usage_activity_links (
    session_id TEXT NOT NULL, event_no INTEGER NOT NULL, line_no INTEGER NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('codex_window','assistant_response')),
    PRIMARY KEY(session_id,event_no,line_no),
    FOREIGN KEY(session_id,event_no) REFERENCES token_usage_events(session_id,event_no) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS agent_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,parent_id TEXT,role TEXT,source TEXT);
CREATE TABLE IF NOT EXISTS activity(session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER,timestamp TEXT,kind TEXT,name TEXT,call_id TEXT,model TEXT,effort TEXT,PRIMARY KEY(session_id,line_no));
CREATE TABLE IF NOT EXISTS behavior_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,version INTEGER);
CREATE TABLE IF NOT EXISTS behavior(session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER,timestamp TEXT,kind TEXT,target TEXT,amount INTEGER);
CREATE INDEX IF NOT EXISTS behavior_session ON behavior(session_id,timestamp);
CREATE TABLE IF NOT EXISTS structured_events(session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER,thread_id TEXT,item_id TEXT,turn_id TEXT,event_type TEXT,timestamp TEXT,started_ms INTEGER,completed_ms INTEGER,status TEXT,exit_code INTEGER,fingerprint TEXT,PRIMARY KEY(session_id,line_no));
CREATE INDEX IF NOT EXISTS structured_identity ON structured_events(thread_id,item_id);
-- Keep the source rows; only the analysis views choose a canonical copy.
CREATE VIEW IF NOT EXISTS canonical_structured_events AS
SELECT session_id,line_no,thread_id,item_id,turn_id,event_type,timestamp,started_ms,completed_ms,status,exit_code,fingerprint
FROM (
 SELECT e.*,ROW_NUMBER() OVER (
  PARTITION BY CASE WHEN NULLIF(thread_id,'') IS NULL OR NULLIF(item_id,'') IS NULL THEN session_id END,
               CASE WHEN NULLIF(thread_id,'') IS NULL OR NULLIF(item_id,'') IS NULL THEN line_no END,
               thread_id,item_id,fingerprint
  ORDER BY CASE WHEN session_id=thread_id THEN 0 ELSE 1 END,session_id,line_no
 ) AS copy_rank FROM structured_events e
) WHERE copy_rank=1;
CREATE VIEW IF NOT EXISTS analysis_behavior AS
SELECT b.* FROM behavior b
LEFT JOIN structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no
LEFT JOIN canonical_structured_events c ON c.session_id=b.session_id AND c.line_no=b.line_no
WHERE e.line_no IS NULL OR c.line_no IS NOT NULL;


CREATE TABLE IF NOT EXISTS collection_origin (singleton INTEGER PRIMARY KEY CHECK(singleton=1), origin_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS session_sources (
    session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,
    agent TEXT NOT NULL,
    native_id TEXT NOT NULL,
    adapter_version INTEGER NOT NULL,
    UNIQUE(agent, native_id)
);

CREATE TABLE IF NOT EXISTS work_file_events(
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL, timestamp TEXT NOT NULL,
    operation TEXT NOT NULL CHECK(operation IN ('read','edit')),
    path TEXT NOT NULL, category TEXT NOT NULL, scope TEXT NOT NULL,
    evidence TEXT NOT NULL CHECK(evidence IN ('observed','static')),
    PRIMARY KEY(session_id,line_no,operation,path)
);
CREATE INDEX IF NOT EXISTS work_file_time ON work_file_events(timestamp);
CREATE VIEW IF NOT EXISTS analysis_work_files AS
SELECT w.* FROM work_file_events w
LEFT JOIN structured_events e ON e.session_id=w.session_id AND e.line_no=w.line_no
LEFT JOIN canonical_structured_events c ON c.session_id=w.session_id AND c.line_no=w.line_no
WHERE e.line_no IS NULL OR c.line_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS analysis_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE, version INTEGER NOT NULL, profile_hash TEXT NOT NULL, method TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prompt_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER NOT NULL,feature_count INTEGER NOT NULL,method TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prompt_features(session_id TEXT NOT NULL REFERENCES prompt_meta(session_id) ON DELETE CASCADE,feature TEXT NOT NULL,count INTEGER NOT NULL CHECK(count>0),PRIMARY KEY(session_id,feature));
"""

# Applies once to source rows from the pre-plugin Codex-only database.
LEGACY_ORIGIN = """
INSERT OR IGNORE INTO session_sources(session_id,agent,native_id,adapter_version)
SELECT session_id,'codex',session_id,1 FROM sessions;
"""
