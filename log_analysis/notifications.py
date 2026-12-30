"""Public configuration and payload decoder contract for adapter hooks."""
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

__all__ = ('HookSpec',)


@dataclass(frozen=True)
class HookSpec:
    executable: str
    minimum_version: tuple[int, int, int]
    config: Path
    events: tuple[str, ...]
    decode: Callable[[object, tuple[str, ...]], tuple[Path, str] | None]

    def transcript(self, payload):
        return self.decode(payload, self.events)
