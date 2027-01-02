import tempfile
import unittest
from pathlib import Path

from ..collector import collect
from ..storage import open_read_model
from .test_adapters_and_hooks import STAMP, assistant, codex_rows, write_rows


def codex_event(event_type, kind, **fields):
    return {'timestamp': STAMP, 'type': event_type, 'payload': {'type': kind, **fields}}


def command(item, turn='t', owner='shared'):
    return codex_event('event_msg', 'item_completed', thread_id=owner, turn_id=turn,
                       item={'type': 'CommandExecution', 'id': item, 'command': 'cat sample.py'})


def usage(total, last):
    return codex_event('event_msg', 'token_count', info={
        'total_token_usage': {'input_tokens': total, 'output_tokens': 0, 'total_tokens': total},
        'last_token_usage': {'input_tokens': last, 'output_tokens': 0, 'total_tokens': last},
    })


class ActivityAttributionTest(unittest.TestCase):
    def test_process_collection_keeps_cues_result_codes_and_command_references(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            logs = root / 'sessions'
            private = 'PRIVATE_PROCESS_TEXT'
            first = codex_rows(root)[0]
            cue = codex_event('response_item', 'message', role='assistant', phase='commentary',
                              content=[{'type': 'output_text', 'text': f'I will design the interface. {private}'}])
            failure = command('a')
            failure['payload']['item'].update(command=f'example {private}', status='failed', exit_code=3)
            retry = command('b')
            retry['payload']['item'].update(command=f'example {private}', status='completed', exit_code=0)
            foreign = command('foreign', owner='child')
            foreign['payload']['item']['command'] = f'example {private}'
            write_rows(logs / 'run.jsonl', [first, cue, failure, foreign, retry])
            self.assertEqual(collect(logs, db=db)['inserted'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(list(reader.rows("""
                    SELECT line_no,kind,target,amount FROM analysis_behavior
                    WHERE kind IN ('process_cue','process_exit_code','process_command_repeat')
                    ORDER BY line_no,kind
                """)), [(2, 'process_cue', 'design', None), (3, 'process_exit_code', None, 3),
                         (5, 'process_command_repeat', None, 3), (5, 'process_exit_code', None, 0)])
            self.assertNotIn(private.encode(), db.read_bytes())

    def test_claude_result_evidence_is_bound_to_a_single_tool_line(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            logs = root / 'projects'
            private = 'PRIVATE_TOOL_RESULT'
            counts = dict(input_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0, output_tokens=1)
            bash = {'type': 'tool_use', 'id': 'bash', 'name': 'Bash', 'input': {'command': 'make test'}}
            extra = {'type': 'tool_use', 'id': 'extra', 'name': 'Bash', 'input': {'command': 'make build'}}

            def result(tool, error):
                return {'type': 'user', 'timestamp': STAMP, 'sessionId': 'shared', 'message': {'content': [
                    {'type': 'tool_result', 'tool_use_id': tool, 'is_error': error, 'content': private},
                ]}}

            write_rows(logs / 'repo' / 'shared.jsonl', [
                assistant(root, 'first', counts, bash), result('bash', True),
                assistant(root, 'retry', counts, {**bash, 'id': 'rerun'}), result('rerun', False),
                assistant(root, 'parallel', counts, extra, {**bash, 'id': 'parallel_bash'}), result('extra', True),
            ])
            self.assertEqual(collect(logs, db=db, agent='claude-code')['inserted'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(list(reader.rows("""
                    SELECT line_no,kind,target,amount FROM analysis_behavior
                    WHERE kind IN ('process_result','process_command_repeat') ORDER BY line_no,kind
                """)), [(1, 'process_result', 'failed', 2), (3, 'process_command_repeat', None, 1),
                         (3, 'process_result', 'completed', 4)])
            self.assertNotIn(private.encode(), db.read_bytes())

    def test_codex_window_rejects_extra_calls_mismatch_and_foreign_completion(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            logs = root / 'sessions'
            first = codex_rows(root)[0]
            start = codex_event('event_msg', 'task_started', turn_id='t')
            call = codex_event('response_item', 'function_call', name='exec_command', call_id='call-1')
            other = codex_event('response_item', 'function_call', name='exec_command', call_id='call-2')
            result = codex_event('response_item', 'function_call_output', call_id='call-1', output='PRIVATE')
            # Only the first window has one locally corroborated call and a matching delta.
            rows = [first, start, call, command('a'), command('b'), result, usage(12, 12),
                    call, command('c'), result, usage(29, 16),
                    call, other, command('d'), result, usage(40, 11),
                    call, command('e', owner='child'), result, usage(45, 5),
                    call, command('f'), result, codex_event('response_item', 'message', role='assistant'),
                    usage(50, 5)]
            path = logs / 'run.jsonl'
            write_rows(path, rows)
            self.assertEqual(collect(logs, db=db)['inserted'], 1)
            self.assertEqual(collect(logs, db=db)['unchanged'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(list(reader.rows('SELECT event_no,line_no,method FROM usage_activity_links')),
                                 [(7, 4, 'codex_window'), (7, 5, 'codex_window')])
                self.assertEqual(reader.first('SELECT SUM(total_tokens) FROM token_usage_events'), (50,))
            write_rows(path, rows[:2] + [usage(10, 10)] + [
                codex_event('event_msg', 'agent_message', message='x' * path.stat().st_size)])
            self.assertEqual(collect(logs, db=db)['updated'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(reader.first('SELECT COUNT(*) FROM usage_activity_links'), (0,))
                self.assertEqual(reader.foreign_key_violations(), 0)
            self.assertNotIn(b'PRIVATE', db.read_bytes())

    def test_codex_normalizes_turn_boundaries_for_task_analysis(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            logs = root / 'sessions'
            db = root / 'data.sqlite3'
            write_rows(logs / 'run.jsonl', [
                codex_rows(root)[0],
                codex_event('event_msg', 'task_started', turn_id='one'),
                codex_event('event_msg', 'turn_complete', turn_id='one'),
                codex_event('event_msg', 'turn_started', turn_id='two'),
                codex_event('event_msg', 'turn_complete', turn_id='two', error={'message': 'PRIVATE'}),
                codex_event('event_msg', 'task_started'),
            ])
            self.assertEqual(collect(logs, db=db)['inserted'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(list(reader.rows('SELECT kind,call_id FROM activity ORDER BY line_no')), [
                    ('task_started', 'one'), ('turn_complete', 'one'),
                    ('turn_started', 'two'), ('turn_aborted', 'two'), ('task_started', None),
                ])
            self.assertNotIn(b'PRIVATE', db.read_bytes())

    def test_claude_response_links_all_streamed_tools_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            logs = root / 'projects'
            counts = dict(input_tokens=12, cache_read_input_tokens=0, cache_creation_input_tokens=0, output_tokens=1)
            read = {'type': 'tool_use', 'id': 'read', 'name': 'Read', 'input': {'file_path': 'sample.py'}}
            edit = {'type': 'tool_use', 'id': 'edit', 'name': 'Edit', 'input': {'file_path': 'sample.py'}}
            other = {'type': 'tool_use', 'id': 'other', 'name': 'Read', 'input': {'file_path': 'sample.py'}}
            write_rows(logs / 'repo' / 'shared.jsonl', [
                assistant(root, 'mixed', counts, read),
                assistant(root, 'mixed', counts, read, edit),
                assistant(root, 'mixed', {**counts, 'output_tokens': 8}),
                assistant(root, 'ambiguous', counts, other),
                assistant(root, 'ambiguous-copy', counts, other),
            ])
            self.assertEqual(collect(logs, db=db, agent='claude-code')['inserted'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(list(reader.rows('SELECT event_no,line_no,method FROM usage_activity_links')),
                                 [(3, 1, 'assistant_response'), (3, 2, 'assistant_response')])
                self.assertEqual(reader.first('SELECT COUNT(*) FROM token_usage_events'), (3,))
