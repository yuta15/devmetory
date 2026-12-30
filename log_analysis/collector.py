"""Local entry point for manual and notification-triggered collection."""
import argparse
from pathlib import Path

from .classification import tokenizer
from .collection import ERRORS, ingest
from .local_sources import ADAPTERS, sources
from .storage import DEFAULT_DB, open_database

__all__ = ('collect',)


def collect(root=None, target=None, db=DEFAULT_DB, force=False, *, agent='codex', transcript=None, expected_id=None, require_profile=False):
    try:
        tokenizer()
    except ImportError as exc:
        raise SystemExit('Janome is required. Run make setup first (uv sync).') from exc
    selected = sources(agent, root)
    target = Path(target).expanduser().resolve() if target else None
    with open_database(db, create=True) as database:
        return ingest(database.collection, selected, target, force, transcript=transcript,
                      expected_id=expected_id, require_profile=require_profile)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', nargs='?')
    parser.add_argument('--root')
    parser.add_argument('--db', default=str(DEFAULT_DB))
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--agent', choices=('auto', *ADAPTERS), default='codex')
    args = parser.parse_args()
    try:
        stats = collect(args.root, args.directory, args.db, args.force, agent=args.agent)
    except ValueError as exc:
        parser.exit(1, f'{exc}\n')
    for key, value in stats.items():
        print(f'{key:15}: {value}')
    return int(any(stats[key] for key in ERRORS))


if __name__ == '__main__':
    raise SystemExit(main())
