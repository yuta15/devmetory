"""SQLite repository for the session and its normalized and classified rows."""
from contextlib import contextmanager
from dataclasses import dataclass


@dataclass(frozen=True)
class StoredSession:
    session_id: str
    path: str
    cwd: str
    size: int
    mtime_ns: int
    agent: str
    native_id: str

    @property
    def rank(self):
        return self.size, self.mtime_ns


class SessionWriter:
    def __init__(self, connection, session_id):
        self._connection = connection
        self._session_id = session_id

    @contextmanager
    def stage(self):
        self._connection.execute('SAVEPOINT collection_stage')
        try:
            yield
        except BaseException:
            self._connection.execute('ROLLBACK TO collection_stage')
            raise
        finally:
            self._connection.execute('RELEASE collection_stage')

    def save_activity(self, agent, events):
        sid = self._session_id
        self._connection.execute('INSERT INTO agent_meta VALUES (?,?,?,?)', (sid, *agent))
        self._connection.executemany('INSERT INTO activity VALUES (?,?,?,?,?,?,?,?)',
                                     ((sid, *row) for row in events))

    def save_behavior(self, version, structured, actions, files, usage_links):
        sid = self._session_id
        self._connection.executemany('INSERT INTO structured_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                                     ((sid, *row) for row in structured))
        self._connection.execute('INSERT INTO behavior_meta VALUES (?,?)', (sid, version))
        self._connection.executemany('INSERT INTO behavior VALUES (?,?,?,?,?,?)', ((sid, *row) for row in actions))
        self._connection.executemany('INSERT INTO work_file_events VALUES (?,?,?,?,?,?,?,?)',
                                     ((sid, *row) for row in files))
        self._connection.executemany('INSERT INTO usage_activity_links VALUES (?,?,?,?)',
                                     ((sid, *row) for row in usage_links))

    def save_analysis(self, version, profile, method, meta, features):
        sid = self._session_id
        self._connection.execute('INSERT INTO analysis_meta VALUES (?,?,?,?)', (sid, version, profile, method))
        if meta:
            self._connection.execute('INSERT INTO prompt_meta VALUES (?,?,?,?)', (sid, *meta))
            self._connection.executemany('INSERT INTO prompt_features VALUES (?,?,?)',
                                         ((sid, feature, count) for feature, count in features.items()))


class CollectionStore:
    def __init__(self, connection):
        self._connection = connection

    def _find(self, query, key):
        row = self._connection.execute(query, (key,)).fetchone()
        return StoredSession(*row) if row else None

    def by_path(self, path):
        return self._find("""
            SELECT session_id,path,cwd,size,mtime_ns,agent,native_id
            FROM sessions JOIN session_sources USING(session_id) WHERE path=?
            """, path)

    def by_id(self, session_id):
        return self._find("""
            SELECT session_id,path,cwd,size,mtime_ns,agent,native_id
            FROM sessions JOIN session_sources USING(session_id) WHERE session_id=?
            """, session_id)

    def projections_current(self, session_id, adapter_version, behavior_version, analysis_version, profile, method):
        return self._connection.execute("""
            SELECT 1 FROM session_sources s JOIN agent_meta USING(session_id)
            JOIN behavior_meta b USING(session_id) JOIN analysis_meta a USING(session_id)
            WHERE s.session_id=? AND s.adapter_version=? AND b.version=? AND a.version=?
              AND a.profile_hash=? AND a.method=?
            """, (session_id, adapter_version, behavior_version, analysis_version, profile, method)
        ).fetchone() is not None

    def profile_matches(self, profile):
        return self._connection.execute(
            'SELECT 1 FROM analysis_meta WHERE profile_hash!=? LIMIT 1', (profile,)
        ).fetchone() is None

    @contextmanager
    def replace(self, session, metadata, adapter_version, usage):
        sid = session.session_id
        with self._connection:
            self._connection.execute('DELETE FROM sessions WHERE session_id=? OR path=?', (sid, session.path))
            self._connection.execute('INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)', (
                sid, session.path, session.cwd, metadata.repository, metadata.branch, metadata.started_at,
                session.mtime_ns, session.size,
            ))
            self._connection.execute('INSERT INTO session_sources VALUES (?,?,?,?)', (
                sid, session.agent, session.native_id, adapter_version,
            ))
            self._connection.executemany('INSERT INTO token_usage_events VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                                         ((sid, *row) for row in usage))
            yield SessionWriter(self._connection, sid)
