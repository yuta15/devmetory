"""Local entry point for reconciling the database with source evidence."""
import argparse
from pathlib import Path

from .local_sources import ADAPTERS, sources
from .local_validation import record_validation, report
from .storage import DEFAULT_DB, StorageError, open_database


def validate(db, root=None, target=None, *, agent='codex'):
    db = Path(db).expanduser().resolve()
    if not db.is_file():
        raise ValueError('Database does not exist. Run make collect first.')
    selected = sources(agent, root)
    target = Path(target).expanduser().resolve() if target else None
    with open_database(db) as database:
        return record_validation(database, selected, target, ADAPTERS)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', default=str(DEFAULT_DB))
    parser.add_argument('--root')
    parser.add_argument('--directory')
    parser.add_argument('--agent', choices=('auto', *ADAPTERS), default='codex')
    args = parser.parse_args()
    try:
        return report(validate(args.db, args.root, args.directory, agent=args.agent))
    except (ValueError, OSError, TypeError, StorageError) as exc:
        parser.exit(1, f'Validation failed ({type(exc).__name__})\n')


if __name__ == '__main__':
    raise SystemExit(main())
