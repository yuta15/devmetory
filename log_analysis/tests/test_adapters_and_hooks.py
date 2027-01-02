import json
import os
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, redirect_stdout
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from ..local_sources import ADAPTERS
from ..collector import collect
from ..hook_support import enqueue, manage, queue_path
from ..hooks import drain
from ..storage import open_read_model
from ..validate import validate

STAMP = '2026-12-29T00:00:00Z'


def write_rows(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(''.join(json.dumps(row) + '\n' for row in rows))


def codex_rows(root, sid='shared'):
    return [
        {'type': 'session_meta', 'payload': {'id': sid, 'cwd': str(root), 'source': 'cli'}},
        {'type': 'event_msg', 'timestamp': STAMP, 'payload': {'type': 'token_count', 'info': {
            'total_token_usage': {'input_tokens': 3, 'output_tokens': 2, 'total_tokens': 5}}}},
    ]


def assistant(root, message_id, usage, *blocks):
    return {'type': 'assistant', 'timestamp': STAMP, 'cwd': str(root), 'sessionId': 'shared',
            'isSidechain': False, 'requestId': 'req_' + message_id,
            'message': {'id': message_id, 'model': 'claude-example', 'usage': usage, 'content': blocks}}


class PluginsTest(unittest.TestCase):
    def test_mixed_sources_dedup_streaming_and_nulls(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            codex = root / 'codex' / 'sessions'
            claude = root / 'claude' / 'projects'
            write_rows(codex / 'a.jsonl', codex_rows(root))
            transcript = claude / 'project' / 'shared.jsonl'
            usage = dict(input_tokens=2, cache_read_input_tokens=0, cache_creation_input_tokens=10, output_tokens=1)
            tool = {'type': 'tool_use', 'id': 'tool1', 'name': 'Read', 'input': {'file_path': 'src/main.py'}}
            partial = assistant(root, 'msg_1', usage, tool)
            final = assistant(root, 'msg_1', {**usage, 'output_tokens': 6}, tool)
            missing = assistant(root, 'msg_2', {'input_tokens': 1, 'output_tokens': 0})
            result = {'type': 'user', 'timestamp': STAMP, 'sessionId': 'shared',
                      'message': {'content': [{'type': 'tool_result', 'tool_use_id': 'tool1', 'content': 'SECRET'}]}}
            write_rows(transcript, [partial, final, missing, result])
            write_rows(transcript.parent / 'shared' / 'subagents' / 'agent-copy.jsonl', [final])
            with patch.dict(os.environ, {'CODEX_HOME': str(codex.parent), 'CLAUDE_CONFIG_DIR': str(claude.parent)}):
                self.assertEqual(collect(db=db, agent='auto')['inserted'], 2)
                self.assertEqual(collect(db=db, agent='auto')['unchanged'], 2)
                checks = validate(db, agent='auto')
            self.assertEqual([row for row in checks if row[3] == 'error'], [])
            with open_read_model(db) as conn:
                self.assertEqual(list(conn.rows('SELECT agent,native_id FROM session_sources ORDER BY agent')),
                                 [('claude-code', 'shared'), ('codex', 'shared')])
                self.assertEqual(list(conn.rows("""
                    SELECT input_tokens,cached_input_tokens,cache_write_input_tokens,output_tokens,reasoning_output_tokens,total_tokens
                    FROM token_usage_events WHERE source='request' ORDER BY event_no
                """)), [(12, 0, 10, 6, None, 18), (None, None, None, 0, None, None)])
                self.assertEqual(conn.first("SELECT COUNT(*) FROM behavior WHERE kind='tool_call'")[0], 1)
                self.assertEqual(conn.first("SELECT COUNT(*) FROM prompt_meta")[0], 0)
                self.assertEqual(list(conn.rows("SELECT target,amount FROM analysis_behavior WHERE kind='read_bytes'")),
                                 [(str(root.resolve() / 'src/main.py'), len('SECRET'.encode('utf-8')))])
            self.assertNotIn(b'SECRET', db.read_bytes())

    def test_v31_provenance_migrates_and_refreshes_new_adapter_projection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write_rows(root / 'a.jsonl', codex_rows(root))
            db = root / 'data.sqlite3'
            collect(root, db=db)
            with closing(sqlite3.connect(db)) as conn, conn:
                conn.execute('DROP TABLE session_sources')
                conn.execute('DROP TABLE collection_origin')
            self.assertEqual(collect(root, db=db)['updated'], 1)
            self.assertEqual(collect(root, db=db)['unchanged'], 1)
            with open_read_model(db) as conn:
                self.assertEqual(list(conn.rows('SELECT * FROM session_sources')), [('shared', 'codex', 'shared', 2)])
                origin_id = conn.first('SELECT origin_id FROM collection_origin')[0]
            with open_read_model(db) as conn:
                self.assertEqual(conn.first('SELECT origin_id FROM collection_origin')[0], origin_id)

    def test_parallel_collection_and_late_flush(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'sessions'
            root.mkdir()
            db = root.parent / 'data.sqlite3'
            transcript = root / 'a.jsonl'
            payload = {'hook_event_name': 'Stop', 'transcript_path': str(transcript),
                       'session_id': 'shared', 'last_assistant_message': 'PRIVATE'}
            adapter = ADAPTERS['codex']
            self.assertTrue(enqueue(db, adapter, root, payload, ''))
            self.assertTrue(enqueue(db, adapter, root, payload, ''))
            self.assertTrue(all(b'PRIVATE' not in p.read_bytes() for p in queue_path(db).glob('*.json')))
            outside = {**payload, 'transcript_path': str(root.parent / 'outside.jsonl')}
            self.assertFalse(enqueue(db, adapter, root, outside, ''))
            with redirect_stdout(StringIO()):
                self.assertEqual(drain(db, (0,)), 1)
            with patch('log_analysis.hook_support._queue.time.sleep', side_effect=lambda _: write_rows(transcript, codex_rows(root))):
                with redirect_stdout(StringIO()):
                    self.assertEqual(drain(db, (0, 1)), 0)
            self.assertEqual(list(queue_path(db).glob('*.json')), [])
            with ThreadPoolExecutor(max_workers=2) as workers:
                results = list(workers.map(lambda _: collect(root, db=db, force=True), range(2)))
            self.assertTrue(all(row['updated'] == 1 and row['errors'] == 0 for row in results))
            with open_read_model(db) as conn:
                self.assertEqual(list(conn.rows('SELECT total_tokens FROM token_usage_events')), [(5,)])


class HookConfigTest(unittest.TestCase):
    def test_idempotence_backup_and_selective_removal(self):
        other = {'type': 'command', 'command': 'my-existing-hook'}
        original = {'hooks': {'Stop': [{'hooks': [other]}]}, 'theme': 'dark'}
        for agent, env, settings in [('codex', 'CODEX_HOME', 'hooks.json'),
                                      ('claude-code', 'CLAUDE_CONFIG_DIR', 'settings.json')]:
            with self.subTest(agent=agent), tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / settings
                raw = json.dumps(original).encode()
                path.write_bytes(raw)
                adapter = ADAPTERS[agent]
                with patch.dict(os.environ, {env: tmp}), patch('log_analysis.hook_support._config.supported'), redirect_stdout(StringIO()):
                    manage('install', adapter)
                    installed = path.read_bytes()
                    self.assertEqual(json.loads(installed)['hooks']['Stop'][0]['hooks'], [other])
                    self.assertEqual(path.with_name(path.name + '.devmetry.bak').read_bytes(), raw)
                    manage('install', adapter)
                    self.assertEqual(path.read_bytes(), installed)
                    self.assertEqual(path.with_name(path.name + '.devmetry.bak').read_bytes(), raw)
                    manage('uninstall', adapter)
                    self.assertEqual(json.loads(path.read_bytes()), original)

    def test_invalid_or_unsupported_config_stays_intact(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'CODEX_HOME': tmp}):
            path = Path(tmp) / 'hooks.json'
            raw = b'{"hooks":{}, "hooks":[]}'
            path.write_bytes(raw)
            with patch('log_analysis.hook_support._config.supported'):
                with self.assertRaises(ValueError):
                    manage('install', ADAPTERS['codex'])
            self.assertEqual(path.read_bytes(), raw)
            path.write_bytes(b'{}')
            with patch('log_analysis.hook_support._config.subprocess.run') as command:
                command.return_value.stdout = 'codex 0.100.0'
                with self.assertRaises(ValueError):
                    manage('install', ADAPTERS['codex'])
            self.assertEqual(path.read_bytes(), b'{}')
