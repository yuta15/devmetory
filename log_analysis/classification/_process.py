"""Extract closed-set process cues and compare commands without retaining text."""
import posixpath
import re

_CUES = {
    'investigate': r'調査(?:し|する)|要件を(?:整理|確認)|原因を(?:調|特定)|現(?:状|行)[^。]{0,36}(?:を調べ|を確認)|\b(?:investigat\w*|diagnos\w*|inspect\s+(?:the\s+)?(?:logs?|current))\b',
    'design': r'設計(?:し|する|を見直|を決め)|方針を(?:決め|検討)|\b(?:design\s+(?:the|a|an|how)|plan\s+(?:the|how))\b',
    'change': r'実装(?:し|する|を進め)|変更を加え|\b(?:implement\w*|apply\s+(?:the\s+)?changes)\b',
    'review': r'レビュー(?:し|する)|差分を確認|\b(?:review\w*|inspect\s+(?:the\s+)?diff)\b',
    'verify': r'(?:テスト|型検査|検証)(?:を実行|で確認|します|を行)|動作を確認|\b(?:run\s+(?:the\s+)?tests?|validat\w*|verify\w*)\b',
    'release': r'リリース(?:し|する|を行)|デプロイ(?:し|する)|\b(?:deploy|publish|release)\s+(?:the|a|an|to)\b',
    'repair': r'(?:失敗|エラー|不具合)[^。]{0,30}(?:を修正|を直|を解消)|\b(?:fix|correct|address)\s+(?:the\s+)?(?:fail\w*|errors?|regression)\b',
}
_PATTERNS = {phase: re.compile(pattern, re.IGNORECASE) for phase, pattern in _CUES.items()}
PROCESS_PHASES = tuple(_PATTERNS)
_NEXT_STEP = re.compile(r"^(?:まず|次に|続いて|最後に|^\s*(?:first|next|then|finally)\b)", re.IGNORECASE)


def process_cue(text, *, instruction=False):
    """A short, unambiguous first-clause cue, never the source text."""
    if not isinstance(text, str):
        return None
    lead = re.split(r'[。！？\n]|\.\s', text[:240].lstrip(), maxsplit=1)[0]
    if instruction and not _NEXT_STEP.match(lead):
        return None
    if lead.startswith(('>', '`', '~', '<', '[', '#')):
        return None
    matches = [phase for phase, pattern in _PATTERNS.items() if pattern.search(lead)]
    return matches[0] if len(matches) == 1 else None


def previous_command(history, command, cwd, line, owner=None):
    """Compare literal shell payloads in the same directory and owner stream."""
    if isinstance(command, list) and all(isinstance(arg, str) for arg in command):
        # Unwrap the same simple shells as the statically classified operations.
        command = (command[2] if len(command) == 3
                   and posixpath.basename(command[0]) in ('bash', 'sh', 'zsh')
                   and command[1] in ('-c', '-lc') else tuple(command))
    if isinstance(command, str):
        command = command.strip()
    if not isinstance(command, (str, tuple)) or not command:
        return None
    key = owner, posixpath.normpath(cwd), command
    previous = history.get(key)
    history[key] = line
    return previous if previous != line else None
