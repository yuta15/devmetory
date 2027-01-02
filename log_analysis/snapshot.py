"""Validate and publish a consistent, local read-only dashboard snapshot."""
import argparse
import os
from pathlib import Path
import tempfile

from .collection import ERRORS, ingest
from .local_sources import ADAPTERS, sources
from .local_validation import record_validation, report, sources_changed
from .storage import DEFAULT_DB, StorageError, open_database


def snapshot(src, frontend, selected, target=None, *, retry_changed=False):
    with open_database(src) as database:
        attempts = 3 if retry_changed else 1
        for attempt in range(attempts):
            checks = record_validation(database, selected, target, ADAPTERS)
            if not sources_changed(checks) or attempt + 1 == attempts:
                if report(checks):
                    return 1
                break
            print('Source changed since collection. Refreshing changed sessions and rechecking.')
            stats = ingest(database.collection, selected, target)
            if any(stats[key] for key in ERRORS):
                report(checks)
                print('Incremental refresh failed. The published snapshot was retained.')
                return 1
        for folder in ('public', 'dist'):
            dest = frontend / folder
            if folder == 'dist' and not dest.exists():
                continue
            dest.mkdir(parents=True, exist_ok=True)
            fd, name = tempfile.mkstemp(prefix='.analytics-', dir=dest)
            os.close(fd)
            tmp = Path(name)
            try:
                database.backup(tmp)
                os.replace(tmp, dest / 'analytics.sqlite3')
            finally:
                tmp.unlink(missing_ok=True)
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--agent', choices=('auto', *ADAPTERS), default='auto')
    parser.add_argument('--root')
    parser.add_argument('--directory')
    parser.add_argument('--db', default=str(DEFAULT_DB))
    parser.add_argument('--retry-changed', action='store_true')
    parser.add_argument('--frontend', default=str(DEFAULT_DB.parent / 'frontend'))
    args = parser.parse_args()
    try:
        target = Path(args.directory).expanduser().resolve() if args.directory else None
        return snapshot(Path(args.db).expanduser().resolve(), Path(args.frontend).expanduser(),
                        sources(args.agent, args.root), target, retry_changed=args.retry_changed)
    except (OSError, ValueError, TypeError, StorageError) as exc:
        parser.exit(1, f'Snapshot failed ({type(exc).__name__})\n')


if __name__ == '__main__':
    raise SystemExit(main())
