"""Return transient evidence to the loopback dashboard over a private pipe."""
from collections import Counter
import json
from pathlib import Path
import sys

from .local_sources import ADAPTERS


def read_evidence(sources, requested_page):
    commands = Counter()
    prompt = None
    unavailable = 0
    for source in sources:
        path = Path(source['path'])
        adapter = ADAPTERS.get(source['agent'])
        expected = source['size'], int(source['mtime'])
        try:
            first = path.stat()
            if (adapter is None or path.suffix != '.jsonl'
                    or (first.st_size, first.st_mtime_ns) != expected):
                unavailable += 1
                continue
            evidence = list(adapter.display_evidence(path, set(source['commands']), source['prompt']))
            last = path.stat()
            if (last.st_size, last.st_mtime_ns) != expected or (first.st_dev, first.st_ino) != (last.st_dev, last.st_ino):
                unavailable += 1
                continue
        except (OSError, ValueError, TypeError, AttributeError):
            unavailable += 1
            continue
        for kind, value in evidence:
            if kind == 'command':
                commands[value] += 1
            if kind == 'prompt':
                prompt = value
    page = min(requested_page, max(0, (len(commands) - 1) // 10))
    rows = sorted(commands.items(), key=lambda item: (-item[1], item[0]))[page * 10:(page + 1) * 10]
    return {'commands': [{'command': command, 'count': count} for command, count in rows],
            'count': len(commands), 'page': page, 'prompt': prompt, 'unavailable': unavailable}


if __name__ == '__main__':
    request = json.load(sys.stdin)
    json.dump(read_evidence(request['sources'], request['page']), sys.stdout, ensure_ascii=True)
