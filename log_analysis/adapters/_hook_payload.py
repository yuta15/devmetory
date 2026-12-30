"""Lifecycle payload format currently shared by Codex and Claude Code."""
from pathlib import Path


def transcript(payload, events):
    if not isinstance(payload, dict) or payload.get('hook_event_name') not in events:
        return None
    path, sid = payload.get('transcript_path'), payload.get('session_id')
    if not isinstance(path, str) or not Path(path).is_absolute() or not isinstance(sid, str) or not sid:
        return None
    return Path(path), sid
