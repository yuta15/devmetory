"""Explicit, atomic installation of only Devmetry's user-level command hooks."""
import json
import os
from pathlib import Path
import re
import shlex
import stat
import subprocess
import sys

from ..classification import load_profile
from ._files import atomic_write, file_lock

LAUNCH_DIRECTORY = Path(__file__).resolve().parents[2]


def identity(path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError('Hook config must be a regular file without links')
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_mode


def unique_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('Duplicate JSON config key')
        obj[key] = value
    return obj


def reject_constant(value):
    raise ValueError('Unsupported JSON constant')


def read_config(path):
    signature = identity(path)
    if signature is None:
        return {}, None, None
    flags = os.O_RDONLY | os.O_NOFOLLOW
    with os.fdopen(os.open(path, flags), 'rb') as stream:
        original = stream.read()
    config = json.loads(original, object_pairs_hook=unique_keys, parse_constant=reject_constant)
    if not isinstance(config, dict) or not isinstance(config.get('hooks', {}), dict):
        raise ValueError('Unsupported hook config format')
    for groups in config.get('hooks', {}).values():
        if not isinstance(groups, list):
            raise ValueError('Unsupported hook group format')
        for group in groups:
            if not isinstance(group, dict) or not isinstance(group.get('hooks'), list):
                raise ValueError('Unsupported hook group format')
            if not all(isinstance(hook, dict) and isinstance(hook.get('type'), str) for hook in group['hooks']):
                raise ValueError('Unsupported hook entry format')
    return config, original, signature


def supported(spec):
    try:
        result = subprocess.run([spec.executable, '--version'], capture_output=True, text=True, timeout=5, check=True)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError(f'{spec.executable} version could not be determined') from exc
    match = re.search(r'\b(\d+)\.(\d+)\.(\d+)\b', result.stdout)
    if not match or tuple(map(int, match.groups())) < spec.minimum_version:
        minimum = '.'.join(map(str, spec.minimum_version))
        raise ValueError(f'{spec.executable} {minimum} or later is required')


def marker(agent_id):
    return f' # devmetry-managed-hook:v1:{agent_id}'


def owned(hook, agent_id):
    command = hook.get('command')
    return hook['type'] == 'command' and isinstance(command, str) and command.endswith(marker(agent_id))


def command_for(adapter, profile):
    launcher = [
        sys.executable, '-m', 'log_analysis.hooks', 'notify',
        '--agent', adapter.id, '--root', str(adapter.root().resolve()),
    ]
    if profile:
        # Validate the profile at installation and persist its resolved location.
        profile = str(Path(profile).expanduser().resolve(strict=True))
        load_profile(profile)
        launcher.extend(['--profile', profile])
    return (
        f'(cd {shlex.quote(str(LAUNCH_DIRECTORY))} && {shlex.join(launcher)}) '
        f'>/dev/null 2>&1 || :{marker(adapter.id)}'
    )


def managed_config(config, agent_id, events, command):
    hooks = config.get('hooks', {})
    for event, groups in list(hooks.items()):
        retained = []
        for group in groups:
            other = [hook for hook in group['hooks'] if not owned(hook, agent_id)]
            if other or not group['hooks']:
                retained.append({**group, 'hooks': other})
        if retained or not groups:
            hooks[event] = retained
        else:
            del hooks[event]
    if command:
        for event in events:
            hooks.setdefault(event, []).append({'hooks': [{'type': 'command', 'command': command, 'timeout': 3}]})
        config['hooks'] = hooks
    return config


def manage(action, adapter, profile=None):
    spec = adapter.hook_spec()
    if spec is None:
        if action != 'status':
            raise ValueError('Hook management is unavailable for this agent')
        print(f'{adapter.id}: manual collection')
        return
    path = spec.config
    if action == 'status':
        config, _, _ = read_config(path)
        events = [event for event, groups in config.get('hooks', {}).items() for group in groups
                  for hook in group['hooks'] if owned(hook, adapter.id)]
        installed = ', '.join(events) or 'none'
        print(f'{adapter.id}: configured events={installed} ({path})')
        return
    command = None
    if action == 'install':
        supported(spec)
        command = command_for(adapter, profile)
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    elif not path.parent.is_dir():
        print(f'{adapter.id}: no managed hooks')
        return

    with file_lock(path.with_name('.devmetry-hooks.lock')):
        config, original, signature = read_config(path)
        before = json.dumps(config, ensure_ascii=False, sort_keys=True, allow_nan=False)
        updated = managed_config(config, adapter.id, spec.events, command)
        if before == json.dumps(updated, ensure_ascii=False, sort_keys=True, allow_nan=False):
            print(f'{adapter.id}: configuration already up to date')
            return
        data = (json.dumps(updated, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode()
        backup = path.with_name(path.name + '.devmetry.bak')
        if original is not None:
            atomic_write(backup, original)
        if identity(path) != signature:
            raise ValueError('Hook configuration changed while editing; retry')
        atomic_write(path, data, stat.S_IMODE(signature[-1]) if signature else 0o600)
    print(f'{adapter.id}: {action} complete ({path})')
