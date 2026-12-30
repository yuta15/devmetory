"""Persist notification coordinates and retry the corresponding local collection."""
import json
from pathlib import Path
import time
from uuid import uuid4

from ._files import atomic_write, file_lock

RETRY_DELAYS = (0, 1, 3, 8)


def queue_path(db):
    return db.with_name(db.name + '.hooks')


def enqueue(db, adapter, root, payload, profile):
    spec = adapter.hook_spec()
    notification = spec.transcript(payload) if spec else None
    if notification is None:
        return False
    path, sid = notification
    root = root.resolve()
    path = path.resolve()
    if not adapter.accepts(root, path):
        return False
    queue = queue_path(db)
    queue.mkdir(mode=0o700, exist_ok=True)
    metadata = [adapter.id, str(root), str(path), sid, profile]
    atomic_write(queue / (uuid4().hex + '.json'), json.dumps(metadata).encode())
    return True


def drain(db, registered_agents, collect_notification, delays=RETRY_DELAYS):
    queue = queue_path(db)
    if not queue.is_dir():
        return 0
    with file_lock(queue / 'worker.lock'):
        pending = {}
        malformed = 0
        for path in sorted(queue.glob('*.json')):
            try:
                values = json.loads(path.read_bytes())
                if (not isinstance(values, list) or len(values) != 5
                        or not all(isinstance(value, str) for value in values)
                        or values[0] not in registered_agents):
                    raise ValueError('Invalid notification')
                pending.setdefault(tuple(values), []).append(path)
            except (OSError, ValueError):
                malformed += 1
        if not pending:
            return malformed
        # Keep every request through the last pass: a successful read on an early
        # pass can still predate the agent's final flush.
        successful = set()
        for delay in delays:
            if delay:
                time.sleep(delay)
            successful.clear()
            for job in pending:
                if collect_notification(*job):
                    successful.add(job)
        for job in successful:
            for path in pending[job]:
                path.unlink(missing_ok=True)
        return len(pending) - len(successful) + malformed
