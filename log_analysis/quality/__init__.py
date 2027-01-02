"""Compare normalized rows with independent evidence from selected adapters."""
from dataclasses import dataclass
from pathlib import Path

from ..source import Adapter, UsageEvidence
from . import _classification, _prompt

SOURCE_CHANGED = 'Source changed since collection'

__all__ = ('SOURCE_CHANGED', 'evaluate')


@dataclass(frozen=True)
class _Candidate:
    adapter: Adapter
    path: Path
    rank: tuple[int, int]
    usage: UsageEvidence


def _source_candidates(selected, target):
    candidates = {}
    bad = excluded = 0
    for adapter, root in selected:
        for source in adapter.paths(root):
            try:
                path = source.resolve()
                if not adapter.accepts(root, path) or not path.is_file():
                    raise OSError('Unsupported source path')
                stat = path.stat()
                evidence = adapter.evidence(path)
                if evidence is None:
                    excluded += 1
                    continue
                if target and not Path(evidence.session.cwd).expanduser().resolve().is_relative_to(target):
                    continue
                sid = adapter.session_key(evidence.session.native_id)
                candidate = _Candidate(adapter, path, (stat.st_size, stat.st_mtime_ns), evidence)
                if sid in candidates and candidates[sid].adapter.id != adapter.id:
                    raise ValueError('Conflicting source session keys')
                if sid not in candidates or candidate.rank > candidates[sid].rank:
                    candidates[sid] = candidate
            except (ValueError, OSError, TypeError, AttributeError, KeyError, OverflowError):
                bad += 1
    return candidates, bad, excluded


def _rank(path):
    try:
        stat = path.stat()
        return stat.st_size, stat.st_mtime_ns
    except OSError:
        return None


def evaluate(reader, selected, target, registered_agents):
    checks = []

    def check(name, expected, actual, severity='error'):
        checks.append((name, str(expected), str(actual), 'pass' if expected == actual else severity))

    candidates, bad, excluded = _source_candidates(selected, target)
    agents = {adapter.id for adapter, _ in selected}
    check('SQLite integrity', 'ok', reader.integrity())
    check('Foreign key violations', 0, reader.foreign_key_violations())
    check('Source parse errors', 0, bad)
    check('Source metadata missing', 0, excluded, 'warning')
    rows = reader.rows("""
        SELECT s.session_id,s.path,s.cwd,SUM(t.total_tokens),p.agent,p.native_id,p.adapter_version,s.size,s.mtime_ns
        FROM sessions s LEFT JOIN token_usage_events t USING(session_id)
        LEFT JOIN session_sources p USING(session_id) GROUP BY s.session_id
        """)
    actual = {}
    missing_provenance = outside_selection = unknown_agents = 0
    for sid, path, cwd, total, agent, native_id, version, size, mtime in rows:
        missing_provenance += agent is None
        outside_selection += agent is not None and agent not in agents
        unknown_agents += agent is not None and agent not in registered_agents
        if agent in agents and (target is None or Path(cwd).is_relative_to(target)):
            actual[sid] = (path, total, agent, native_id, version, (size, mtime))
    check('Sessions missing source provenance', 0, missing_provenance)
    check('Unregistered source adapters', 0, unknown_agents)
    check('Sessions outside source selection', 0, outside_selection, 'warning')
    check('Missing source sessions', 0, len(candidates.keys() - actual.keys()))
    check('Extra DB sessions', 0, len(actual.keys() - candidates.keys()), 'warning')
    wrong = mismatch = resets = provenance = expected = observed = 0
    changed = set()
    for sid in candidates.keys() & actual.keys():
        candidate = candidates[sid]
        path, total, agent, native_id, version, rank = actual[sid]
        wrong += path != str(candidate.path)
        usage = candidate.usage
        provenance += (agent, native_id, version) != (candidate.adapter.id, usage.session.native_id, candidate.adapter.version)
        if path == str(candidate.path) and rank != candidate.rank:
            changed.add(sid)
            continue
        if usage.reset:
            resets += 1
            continue
        expected += usage.total or 0
        observed += total or 0
        mismatch += usage.total != ((total or 0) if usage.zero_equals_missing else total)
    check('Source identity/version mismatch', 0, provenance)
    check('Canonical path mismatch', 0, wrong)
    check('Monotonic session total mismatch', 0, mismatch)
    check('Monotonic source tokens', expected, observed)
    check('Reset sessions (manual review)', 0, resets, 'warning')
    check('Invalid token arithmetic', 0, reader.first("""
        SELECT COUNT(*) FROM token_usage_events WHERE total_tokens!=input_tokens+output_tokens
        OR cached_input_tokens>input_tokens OR reasoning_output_tokens>output_tokens
        OR cache_write_input_tokens>input_tokens OR min(input_tokens,output_tokens,total_tokens)<0
        """)[0], 'warning')
    for table in ('agent_meta', 'behavior_meta'):
        check('Missing ' + table, 0, reader.first(
            f'SELECT COUNT(*) FROM sessions WHERE session_id NOT IN (SELECT session_id FROM {table})'
        )[0], 'warning')
    auditable = {sid: candidate for sid, candidate in candidates.items() if sid not in changed}
    inventory = _classification.audit(reader, auditable, check)
    inventory.extend(_prompt.audit(reader, auditable, check))
    changed.update(sid for sid, candidate in auditable.items() if _rank(candidate.path) != candidate.rank)
    check(SOURCE_CHANGED, 0, len(changed))
    return checks, inventory
