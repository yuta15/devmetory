"""Codex rollout adapter, retaining the v31 canonical and usage rules."""
import os
from pathlib import Path

from .._hook_payload import transcript
from ...source import HookSpec
from . import activity, audit, behavior, display, usage
from . import structured as structured_log

__all__ = ('Codex',)


class Codex:
    id = 'codex'
    version = 2

    def root(self):
        return Path(os.environ.get('CODEX_HOME') or '~/.codex').expanduser() / 'sessions'

    def hook_spec(self):
        return HookSpec('codex', (0, 180, 0), self.root().parent / 'hooks.json', ('Stop', 'SessionEnd'), transcript)

    def paths(self, root):
        return sorted(root.rglob('*.jsonl'))

    def accepts(self, root, path):
        return path.is_relative_to(root) and path.suffix == '.jsonl'

    def session_key(self, native_id):
        return native_id

    def parse(self, path):
        meta, rows, warnings = usage.parse(path)
        return usage.session_metadata(meta), rows, warnings

    def activity(self, path):
        return activity.extract(path)

    def behavior(self, path, cwd):
        return behavior.extract(path, cwd)

    structured = staticmethod(structured_log.extract)
    usage_activity_links = staticmethod(usage.activity_links)
    display_evidence = staticmethod(display.evidence)
    users = staticmethod(structured_log.user_rows)
    evidence = staticmethod(usage.evidence)
    inventory = staticmethod(audit.inventory)
