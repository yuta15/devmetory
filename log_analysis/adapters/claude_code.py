"""Conservative reader for Claude Code top-level JSONL transcripts."""
import json
import os
from pathlib import Path
import posixpath
from collections import Counter, defaultdict

from ._hook_payload import transcript
from .. import classification
from ..classification import classify_shell as classify
from ..source import HookSpec, Session, SourceInventory, UsageEvidence, utc_timestamp

__all__ = ('ClaudeCode',)

USAGE_KEYS = ('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens')


def records(path):
    with path.open(encoding='utf-8') as stream:
        for line_no, line in enumerate(stream, 1):
            try:
                record = json.loads(line)
            except json.JSONDecodeError:
                if not line.endswith('\n'):
                    break
                raise
            if not isinstance(record, dict):
                raise ValueError('Expected a JSON object in transcript')
            # Child/aside transcripts can carry replayed parent usage.
            if record.get('isSidechain') is True or record.get('sessionId') != path.stem:
                continue
            message = record.get('message')
            if record.get('type') in ('user', 'assistant') and isinstance(message, dict):
                yield line_no, record, message


def metadata(path, record):
    cwd = record.get('cwd')
    if isinstance(cwd, str) and cwd:
        return Session(path.stem, cwd, record.get('timestamp'), branch=record.get('gitBranch'))
    return None


def nonnegative(value):
    return value if type(value) is int and value >= 0 else None


def identifier(value):
    return value if isinstance(value, str) and value else None


def request_key(record, message):
    message_id = identifier(message.get('id'))
    return (message_id, identifier(record.get('requestId'))) if message_id else None


def blocks(message):
    content = message.get('content')
    return [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []

class ClaudeCode:
    id = 'claude-code'
    version = 1

    def root(self):
        return Path(os.environ.get('CLAUDE_CONFIG_DIR') or '~/.claude').expanduser() / 'projects'

    def hook_spec(self):
        return HookSpec('claude', (2, 1, 0), self.root().parent / 'settings.json', ('Stop', 'SessionEnd'), transcript)

    def paths(self, root):
        return sorted(root.glob('*/*.jsonl'))

    def accepts(self, root, path):
        return path.is_relative_to(root) and len(path.relative_to(root).parts) == 2 and path.suffix == '.jsonl'

    def session_key(self, native_id):
        return f'{self.id}:{native_id}'

    def parse(self, path):
        session, warnings = None, 0
        requests = {}
        for line_no, record, message in records(path):
            session = session or metadata(path, record)
            usage = message.get('usage')
            if record['type'] != 'assistant' or not isinstance(usage, dict):
                continue
            key = request_key(record, message)
            if not key or not identifier(record.get('timestamp')):
                warnings += 1
                continue
            uncached, cached, write, output = (nonnegative(usage.get(field)) for field in USAGE_KEYS)
            input_tokens = uncached + cached + write if None not in (uncached, cached, write) else None
            total = input_tokens + output if None not in (input_tokens, output) else None
            stamp = utc_timestamp(record['timestamp'])
            requests[key] = (line_no, stamp, input_tokens, cached, write, output, None, total, 'request', 0)
        return session, sorted(requests.values()), warnings

    def activity(self, path):
        rows = []
        seen_calls = set()
        for line_no, record, message in records(path):
            if not identifier(record.get('timestamp')):
                continue
            items = blocks(message)
            model = identifier(message.get('model')) if record['type'] == 'assistant' else None
            name = call_id = None
            if record['type'] == 'assistant':
                for block in items:
                    if block.get('type') != 'tool_use':
                        continue
                    tool_id = identifier(block.get('id'))
                    if tool_id in seen_calls:
                        continue
                    name, call_id = identifier(block.get('name')), tool_id
                    if tool_id:
                        seen_calls.add(tool_id)
                    break
                kind = 'tool_call' if name or call_id else 'agent_message'
            else:
                tool = next((block for block in items if block.get('type') == 'tool_result'), None)
                kind = 'tool_result' if tool else 'user_message_fallback'
                if tool:
                    call_id = identifier(tool.get('tool_use_id'))
            rows.append((line_no, utc_timestamp(record['timestamp']), kind, name, call_id, model, None))
        return (None, None, None), rows

    def behavior(self, path, cwd):
        rows = []
        seen = set()
        commands = {}
        calls = {}
        read_paths = {}
        results = defaultdict(list)
        read_results = defaultdict(list)
        for line_no, record, message in records(path):
            if not identifier(record.get('timestamp')):
                continue
            stamp = utc_timestamp(record['timestamp'])
            items = blocks(message)
            if record['type'] == 'user':
                outcomes = [block for block in items if block.get('type') == 'tool_result']
                for block in outcomes:
                    call_id = identifier(block.get('tool_use_id'))
                    error = block.get('is_error')
                    if call_id in read_paths:
                        content = block.get('content')
                        amount = len(content.encode('utf-8')) if isinstance(content, str) and error is not True else None
                        read_results[call_id].append(amount)
                    if call_id in calls:
                        results[call_id].append((line_no, 'failed' if error is True else 'completed' if error is False else None))
                if not outcomes:
                    rows.append((line_no, stamp, 'process_boundary', None, None))
                continue
            tools = [block for block in items if block.get('type') == 'tool_use']
            # Text and tool blocks on the same streamed line have ambiguous order.
            if not tools:
                cue = classification.process_cue(next((block.get('text') for block in items if block.get('type') == 'text'), None))
                if cue:
                    rows.append((line_no, stamp, 'process_cue', cue, None))
            for tool in tools:
                call_id = identifier(tool.get('id'))
                if call_id in seen:
                    continue
                if call_id:
                    seen.add(call_id)
                    if len(tools) == 1:
                        calls[call_id] = (line_no, stamp)
                name = identifier(tool.get('name'))
                args = tool.get('input')
                args = args if isinstance(args, dict) else {}
                details = []
                actions = []
                if name == 'Bash':
                    command = args.get('command')
                    actions = classify(command, cwd, details)
                    previous = classification.previous_command(commands, command, cwd, line_no) if len(tools) == 1 else None
                    if previous is not None:
                        rows.append((line_no, stamp, 'process_command_repeat', None, previous))
                    if any(kind == 'git' for kind, _ in actions):
                        rows.append((line_no, stamp, 'process_workdir', posixpath.normpath(cwd)))
                    signature = classification.verification_evidence(command, cwd, actions)
                    if signature:
                        details.append(('work_verify_run', signature))
                elif name in ('Read', 'Edit', 'Write', 'MultiEdit'):
                    file_path = identifier(args.get('file_path'))
                    actions = [('read' if name == 'Read' else 'edit', [file_path] if file_path else [])]
                    if name == 'Read' and call_id and file_path:
                        read_paths[call_id] = (line_no, stamp, posixpath.normpath(posixpath.join(cwd, file_path)))
                elif name in ('Glob', 'Grep'):
                    actions = [('search', [])]
                elif name in ('Agent', 'Task'):
                    actions = [('agent_spawn', []), ('agent', [])]
                elif name and name.startswith('mcp__'):
                    actions = [('external_tool', [])]
                actions = actions or [('other', [])]
                partition = 'classified_tool' if any(kind != 'other' for kind, _ in actions) else 'unclassified_tool'
                rows.extend([(line_no, stamp, 'tool_call', name, None), (line_no, stamp, partition, name, None)])
                rows.extend((line_no, stamp, kind, target, None) for kind, target in details)
                for kind, paths in actions:
                    rows.append((line_no, stamp, kind, None, None))
                    if kind in ('read', 'edit'):
                        for file_path in paths if kind == 'read' else dict.fromkeys(paths):
                            normalized = posixpath.normpath(posixpath.join(cwd, file_path))
                            rows.append((line_no, stamp, f'{kind}_file', normalized, None))
        for call_id, outcomes in results.items():
            if len(outcomes) == 1 and outcomes[0][1]:
                line_no, stamp = calls[call_id]
                result_line, outcome = outcomes[0]
                rows.append((line_no, stamp, 'process_result', outcome, result_line))
        for call_id, amounts in read_results.items():
            if len(amounts) == 1 and amounts[0] is not None:
                line_no, stamp, path = read_paths[call_id]
                rows.append((line_no, stamp, 'read_bytes', path, amounts[0]))
        return rows + classification.phase_rows(rows)

    def display_evidence(self, path, command_lines, _prompt_line):
        commands = {}
        seen = set()
        for line, record, message in records(path):
            for block in blocks(message):
                if record['type'] == 'user' and block.get('type') == 'tool_result':
                    command = commands.pop(block.get('tool_use_id'), None)
                    if command is not None:
                        yield 'command', command
                if record['type'] != 'assistant' or block.get('type') != 'tool_use':
                    continue
                call_id = identifier(block.get('id'))
                if not call_id or call_id in seen:
                    continue
                seen.add(call_id)
                if line in command_lines and block.get('name') == 'Bash':
                    args = block.get('input')
                    command = args.get('command') if isinstance(args, dict) else None
                    if isinstance(command, str) and command.strip():
                        commands[call_id] = command

    def structured(self, path):
        return []

    def usage_activity_links(self, path, session, usage):
        # A stream can place tool blocks before the line with the final usage.
        requests = defaultdict(set)
        first_lines = {}
        owners = defaultdict(set)
        usage_lines = {row[0] for row in usage}
        usage_keys = {}
        for line, record, message in records(path):
            if record['type'] != 'assistant' or not identifier(record.get('timestamp')):
                continue
            key = request_key(record, message)
            if line in usage_lines:
                usage_keys[line] = key
            for block in blocks(message):
                if block.get('type') != 'tool_use':
                    continue
                tool_id = identifier(block.get('id'))
                requests[key].add(tool_id)
                owners[tool_id].add(key)
                first_lines.setdefault(tool_id, line)
        links = []
        for event, key in usage_keys.items():
            tools = requests[key]
            if tools and all(tool and owners[tool] == {key} for tool in tools):
                links.extend((event, line, 'assistant_response')
                             for line in sorted({first_lines[tool] for tool in tools}))
        return links

    def users(self, path):
        # A transcript user role can include generated context and tool results.
        return {}

    def evidence(self, path):
        session = None
        latest = {}
        for _, record, message in records(path):
            session = session or metadata(path, record)
            fields = message.get('usage')
            if record['type'] != 'assistant' or not isinstance(fields, dict):
                continue
            key = request_key(record, message)
            if key and identifier(record.get('timestamp')):
                latest[key] = fields
        if session is None:
            return None
        totals = [
            sum(usage[name] for name in USAGE_KEYS)
            for usage in latest.values()
            if all(type(usage.get(name)) is int and usage[name] >= 0 for name in USAGE_KEYS)
        ]
        return UsageEvidence(session, sum(totals) if totals else None)

    def inventory(self, path):
        calls = Counter()
        seen = set()
        fallback = 0
        for line_no, record, message in records(path):
            if not identifier(record.get('timestamp')):
                continue
            items = blocks(message)
            if record['type'] == 'user':
                fallback += not any(item.get('type') == 'tool_result' for item in items)
                continue
            for item in items:
                if item.get('type') == 'tool_use':
                    call_id = identifier(item.get('id'))
                    if call_id is None or call_id not in seen:
                        calls[line_no] += 1
                    if call_id:
                        seen.add(call_id)
        return SourceInventory(set(), dict(calls), fallback, set())
