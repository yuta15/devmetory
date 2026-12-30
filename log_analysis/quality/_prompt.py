"""Reconcile persisted features with the original human instruction."""
from .. import classification


def audit(reader, candidates, check):
    missing=reader.first('SELECT COUNT(*) FROM sessions s LEFT JOIN analysis_meta m USING(session_id) WHERE m.version IS NULL OR m.version!=? OR m.profile_hash!=? OR m.method!=?',(classification.ANALYSIS_VERSION, classification.profile_hash(), classification.PROMPT_METHOD))[0]
    check('Analysis profile or tokenizer mismatch',0,missing)
    mismatches=0
    for sid,candidate in candidates.items():
        meta,values=classification.prompt_rows(candidate.adapter.users(candidate.path))
        actual=reader.first('SELECT line_no,feature_count,method FROM prompt_meta WHERE session_id=?',(sid,))
        saved=dict(reader.rows('SELECT feature,count FROM prompt_features WHERE session_id=?',(sid,)))
        mismatches+=int(meta!=actual or values!=saved)
    check('Initial human prompt feature mismatch',0,mismatches)
    check('Prompt feature provenance mismatch',0,reader.first("SELECT COUNT(*) FROM prompt_meta p LEFT JOIN activity a ON a.session_id=p.session_id AND a.line_no=p.line_no AND a.kind='user_message' WHERE a.line_no IS NULL")[0])
    inventory = [
        ('initial_human_prompt_sessions', reader.first('SELECT COUNT(*) FROM prompt_meta')[0]),
        ('nonempty_prompt_sessions', reader.first('SELECT COUNT(*) FROM prompt_meta WHERE feature_count>0')[0]),
    ]
    check('Prompt feature count mismatch',0,reader.first('SELECT COUNT(*) FROM prompt_meta p WHERE feature_count!=COALESCE((SELECT SUM(count) FROM prompt_features f WHERE p.session_id=f.session_id),0)')[0])

    return inventory
