"""Extract transient text for source lines already selected by the local dashboard."""
import json

from . import structured


def command_text(command):
    if isinstance(command, str) and command.strip():
        return command
    if isinstance(command, list) and command and all(isinstance(part, str) for part in command):
        return json.dumps(command, ensure_ascii=False)
    return None


def evidence(path, command_lines, prompt_line):
    if prompt_line is not None:
        kind, text = structured.user_rows(path).get(prompt_line, (None, None))
        if kind == 'user_message' and isinstance(text, str):
            yield 'prompt', text
    if not command_lines:
        return
    for number, event in structured.records(path):
        if number not in command_lines:
            continue
        _, item = structured.item(event)
        if item is not None:
            if item.get('type') == 'CommandExecution':
                command = command_text(item.get('command'))
                if command is not None:
                    yield 'command', command
            continue
        payload = event.get('payload') or {}
        name = payload.get('name')
        if (event.get('type') != 'response_item' or payload.get('type') not in ('function_call', 'custom_tool_call')
                or not isinstance(name, str) or name.split('__')[-1] not in ('exec_command', 'shell_command', 'shell', 'exec')):
            continue
        args = payload.get('arguments', payload.get('input'))
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except ValueError:
                if name.split('__')[-1] == 'exec':
                    continue  # A code-mode wrapper is not an executed shell command.
        if isinstance(args, dict):
            args = next((args[key] for key in ('cmd', 'command') if key in args), None)
        command = command_text(args)
        if command is not None:
            yield 'command', command
