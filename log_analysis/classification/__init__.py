"""Public classification functions for normalized observations and adapter evidence."""
from ._prompt import METHOD as PROMPT_METHOD
from ._prompt import VERSION as ANALYSIS_VERSION
from ._prompt import extract as prompt_rows
from ._prompt import features, terms, tokenizer
from ._process import PROCESS_PHASES, previous_command, process_cue
from ._shell import classify as classify_shell
from ._work import (
    FILE_CATEGORIES,
    INTENT_PATTERNS,
    classify_path,
    file_rows,
    intent_hints,
    load_profile,
    phase_rows,
    profile_hash,
    verification_evidence,
)

BEHAVIOR_VERSION = 12

__all__ = (
    'ANALYSIS_VERSION', 'BEHAVIOR_VERSION', 'FILE_CATEGORIES', 'INTENT_PATTERNS',
    'PROCESS_PHASES', 'PROMPT_METHOD', 'classify_path', 'classify_shell', 'features', 'file_rows',
    'intent_hints', 'load_profile', 'phase_rows', 'profile_hash', 'prompt_rows',
    'previous_command', 'process_cue', 'terms', 'tokenizer', 'verification_evidence',
)
