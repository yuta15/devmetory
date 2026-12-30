"""Local entry point for Hook setup and notification-triggered collection."""
import argparse
from contextlib import contextmanager
from functools import partial
import json
import os
from pathlib import Path
import subprocess
import sys

from .collection import ERRORS
from .collector import collect
from .hook_support import RETRY_DELAYS, drain as drain_queue, enqueue, manage, queue_path
from .local_sources import ADAPTERS
from .storage import DEFAULT_DB

MAX_PAYLOAD = 4 * 1024 * 1024


@contextmanager
def collection_profile(profile):
    key = 'CODEX_ANALYTICS_PROFILE'
    old = os.environ.get(key)
    os.environ[key] = profile or ''
    try:
        yield
    finally:
        if old is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = old


def _collect_notification(db, agent, root, transcript, sid, profile):
    try:
        with collection_profile(profile):
            stats = collect(root, db=db, agent=agent, transcript=transcript,
                            expected_id=sid, require_profile=True)
        return not any(stats[key] for key in ERRORS)
    except (ValueError, OSError, SystemExit) as exc:
        print(f'{agent}: notification collection deferred ({type(exc).__name__})')
        return False


def drain(db, delays=RETRY_DELAYS):
    return drain_queue(db, ADAPTERS, partial(_collect_notification, db), delays)


def notify(args, db):
    try:
        data = sys.stdin.buffer.read(MAX_PAYLOAD + 1)
        if len(data) > MAX_PAYLOAD:
            return
        adapter = ADAPTERS[args.agent]
        root = Path(args.root).expanduser().resolve() if args.root else adapter.root().resolve()
        if enqueue(db, adapter, root, json.loads(data), args.profile or ''):
            subprocess.Popen(
                [sys.executable, '-m', 'log_analysis.hooks', 'worker', '--db', str(db)],
                cwd=DEFAULT_DB.parent, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, start_new_session=True
            )
    except Exception:
        # No output, blocking result, or raw payload can reach the agent.
        # If launching failed after enqueue, hook-drain can replay the request.
        return


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('install', 'uninstall', 'status', 'notify', 'worker', 'drain'))
    parser.add_argument('--agent', choices=ADAPTERS)
    parser.add_argument('--profile')
    parser.add_argument('--root')
    parser.add_argument('--db', default=str(DEFAULT_DB))
    args = parser.parse_args()
    db = Path(args.db).expanduser().resolve()
    if args.action in ('install', 'uninstall', 'notify') and args.agent is None:
        parser.error('--agent is required')
    if args.action == 'notify':
        notify(args, db)
        return 0
    if args.action in ('worker', 'drain'):
        pending = drain(db)
        print(f'Pending notification groups: {pending}')
        return int(pending != 0)
    choices = (ADAPTERS[args.agent],) if args.agent else ADAPTERS.values()
    failed = False
    for adapter in choices:
        try:
            manage(args.action, adapter, args.profile)
        except (OSError, ValueError, KeyError) as exc:
            failed = True
            print(f'{adapter.id}: {exc}', file=sys.stderr)
    if args.action == 'status':
        print(f'Pending notification files: {len(list(queue_path(db).glob("*.json")))}')
    return int(failed)


if __name__ == '__main__':
    raise SystemExit(main())
