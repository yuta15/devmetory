"""Explicit registry of local adapters. No discovery of executable modules."""
from pathlib import Path

from .adapters.claude_code import ClaudeCode
from .adapters.codex.plugin import Codex
from .source import Adapter

__all__ = ('ADAPTERS', 'sources')

ADAPTERS: dict[str, Adapter] = {adapter.id: adapter for adapter in (Codex(), ClaudeCode())}


def sources(agent: str, root: str | Path | None = None) -> list[tuple[Adapter, Path]]:
    if agent == 'auto':
        if root is not None:
            raise ValueError('--root requires a single agent')
        found = [(adapter, adapter.root().resolve()) for adapter in ADAPTERS.values()]
        detected = [(adapter, path) for adapter, path in found if path.is_dir()]
        if not detected:
            raise ValueError('No supported agent log directories found')
        return detected
    adapter = ADAPTERS[agent]
    path = Path(root).expanduser().resolve() if root is not None else adapter.root().resolve()
    if not path.is_dir():
        raise ValueError(f'Log directory does not exist: {path}')
    return [(adapter, path)]
