"""Local adapter contract. Message bodies and arguments are transient."""
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Protocol

from .notifications import HookSpec

__all__ = (
    'FIELDS', 'ActivityRow', 'Adapter', 'AgentMeta', 'BehaviorRow', 'HookSpec',
    'Session', 'SourceInventory', 'StructuredRow', 'UsageEvidence', 'UsageRow',
    'UsageActivityLink', 'UserRows', 'utc_timestamp',
)

FIELDS = (
    'input_tokens', 'cached_input_tokens', 'cache_write_input_tokens',
    'output_tokens', 'reasoning_output_tokens', 'total_tokens',
)

UsageRow = tuple[int, str, int | None, int | None, int | None, int | None, int | None, int | None, str, int]
UsageActivityLink = tuple[int, int, str]  # usage event line, evidence line, association method
ActivityRow = tuple[int, str, str, str | None, str | None, str | None, str | None]
BehaviorRow = tuple[int, str, str, str | None, int | None]
StructuredRow = tuple[int, str | None, str | None, str | None, str, str, int | None, int | None, str | None, int | None, str]
AgentMeta = tuple[str | None, str | None, str | None]
UserRows = dict[int, tuple[str, str]]


@dataclass(frozen=True)
class Session:
    native_id: str
    cwd: str
    started_at: str | None
    repository: str | None = None
    branch: str | None = None


@dataclass(frozen=True)
class UsageEvidence:
    session: Session
    total: int | None
    reset: bool = False
    zero_equals_missing: bool = False


@dataclass(frozen=True)
class SourceInventory:
    users: set[int]
    calls: dict[int, int]
    generic_users: int
    structured_events: set[tuple]


class Adapter(Protocol):
    id: str
    version: int

    def root(self) -> Path: ...
    def hook_spec(self) -> HookSpec | None: ...
    def paths(self, root: Path) -> Iterable[Path]: ...
    def accepts(self, root: Path, path: Path) -> bool: ...
    def session_key(self, native_id: str) -> str: ...
    def parse(self, path: Path) -> tuple[Session | None, list[UsageRow], int]: ...
    def activity(self, path: Path) -> tuple[AgentMeta, list[ActivityRow]]: ...
    def behavior(self, path: Path, cwd: str) -> list[BehaviorRow]: ...
    def structured(self, path: Path) -> list[StructuredRow]: ...
    def usage_activity_links(self, path: Path, session: Session, usage: list[UsageRow]) -> list[UsageActivityLink]: ...
    def display_evidence(self, path: Path, command_lines: set[int], prompt_line: int | None) -> Iterable[tuple[str, str]]: ...
    def users(self, path: Path) -> UserRows: ...
    def evidence(self, path: Path) -> UsageEvidence | None: ...
    def inventory(self, path: Path) -> SourceInventory: ...


def utc_timestamp(value: str) -> str:
    stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if stamp.tzinfo is None:
        raise ValueError('Timestamp lacks timezone')
    return stamp.astimezone(timezone.utc).isoformat()
