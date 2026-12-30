"""Select canonical sessions and coordinate incremental projection writes."""
from pathlib import Path

from . import classification
from .storage import StorageError, StoredSession

__all__ = ('ERRORS', 'ingest')

STAGES = ('activity', 'behavior', 'analysis')
ERRORS = ('errors', *(name + '_errors' for name in STAGES))


def _rank(stat):
    return stat.st_size, stat.st_mtime_ns


def _signature(stat):
    return stat.st_dev, stat.st_ino, *_rank(stat)


def _save_behavior(writer, adapter, path, session, usage, cwd):
    actions = adapter.behavior(path, cwd)
    writer.save_behavior(classification.BEHAVIOR_VERSION, adapter.structured(path), actions,
                         classification.file_rows(actions, cwd),
                         adapter.usage_activity_links(path, session, usage))


def _save_analysis(writer, adapter, path):
    meta, features = classification.prompt_rows(adapter.users(path))
    writer.save_analysis(classification.ANALYSIS_VERSION, classification.profile_hash(),
                         classification.PROMPT_METHOD, meta, features)


def _collect_path(store, adapter, path, target, force, stats, expected_id):
    stat = path.stat()
    key = str(path)
    old = store.by_path(key)
    if old and old.agent != adapter.id:
        raise ValueError('Source path is already registered to another agent')
    if not force and old and old.rank == _rank(stat) and store.projections_current(
        old.session_id, adapter.version, classification.BEHAVIOR_VERSION,
        classification.ANALYSIS_VERSION, classification.profile_hash(), classification.PROMPT_METHOD,
    ):
        if expected_id is not None and old.native_id != expected_id:
            raise ValueError('Notification does not match the source session')
        matched = target is None or Path(old.cwd).is_relative_to(target)
        stats['matched'] += matched
        stats['unchanged' if matched else 'excluded'] += 1
        return

    meta, rows, warnings = adapter.parse(path)
    if meta is None:
        if expected_id is not None:
            raise ValueError('Notification transcript is missing session metadata')
        stats['excluded'] += 1
        return
    if expected_id is not None and meta.native_id != expected_id:
        raise ValueError('Notification does not match the source session')
    cwd = Path(meta.cwd).expanduser().resolve()
    if target is not None and not cwd.is_relative_to(target):
        stats['excluded'] += 1
        return

    stats['matched'] += 1
    sid = adapter.session_key(meta.native_id)
    session = StoredSession(sid, key, str(cwd), *_rank(stat), adapter.id, meta.native_id)
    existing = store.by_id(sid)
    if existing and (existing.agent, existing.native_id) != (session.agent, session.native_id):
        raise ValueError('Session key collides with another source')
    if existing and existing.path != key and (existing.rank > session.rank or
                                             (existing.rank == session.rank and existing.path < key)):
        stats['duplicates'] += 1
        return

    with store.replace(session, meta, adapter.version, rows) as writer:
        for name, save in (
            ('activity', lambda: writer.save_activity(*adapter.activity(path))),
            ('behavior', lambda: _save_behavior(writer, adapter, path, meta, rows, session.cwd)),
            ('analysis', lambda: _save_analysis(writer, adapter, path)),
        ):
            try:
                with writer.stage():
                    save()
            except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError, StorageError) as exc:
                stats[name + '_errors'] += 1
                # Parser exceptions can embed the original payload. Record the type only.
                print(f'{adapter.id}: {name} failed ({type(exc).__name__})')
        if _signature(path.stat()) != _signature(stat):
            raise OSError('Source changed during collection')
    stats['updated' if existing or old else 'inserted'] += 1
    stats['warnings'] += warnings


def ingest(store, selected, target=None, force=False, *, transcript=None, expected_id=None, require_profile=False):
    """Collect from selected adapters using an open session repository."""
    if transcript is not None and len(selected) != 1:
        raise ValueError('A transcript requires one source')
    if require_profile and not store.profile_matches(classification.profile_hash()):
        raise ValueError('Hook profile differs from the collected database')
    stats = dict.fromkeys(('scanned', 'matched', 'inserted', 'updated', 'unchanged',
                           'excluded', 'duplicates', 'warnings', *ERRORS), 0)
    for adapter, source_root in selected:
        paths = (Path(transcript),) if transcript is not None else adapter.paths(source_root)
        for candidate in paths:
            stats['scanned'] += 1
            try:
                path = candidate.resolve()
                if not adapter.accepts(source_root, path) or not path.is_file():
                    raise OSError('Transcript is outside the supported source or is not a regular file')
                _collect_path(store, adapter, path, target, force, stats, expected_id)
            except (ValueError, OSError, TypeError, KeyError, AttributeError, StorageError, OverflowError) as exc:
                stats['errors'] += 1
                print(f'{adapter.id}: source collection failed ({type(exc).__name__})')
    return stats
