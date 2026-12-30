"""A quote-aware static shell subset. It never evaluates or executes input.

The parser intentionally rejects control flow, command substitutions, heredocs
and ambiguous shell syntax. It understands simple pipeline/list separators,
literal arguments, assignments and ordinary redirects. A recognized branch
is a syntactic candidate, not proof that the branch executed.
"""
import re
import shlex


def split_commands(command):
    groups=[]; segment=''; quote=None; i=0
    while i<len(command):
        ch=command[i]
        if ch=='\\' and quote!="'":
            if i+1==len(command): raise ValueError('escape')
            if command[i+1]=='\n': i+=2; continue
            segment+=command[i:i+2]; i+=2; continue
        if quote:
            if ch==quote: quote=None
            elif quote=='"' and (ch=='`' or command.startswith(('$(', '${'),i)): raise ValueError('substitution')
            segment+=ch; i+=1; continue
        if ch in "'\"": quote=ch; segment+=ch; i+=1; continue
        if ch=='`' or command.startswith(('$(', '${','<<','<<<','<(','>('),i) or ch in '(){}':
            raise ValueError('complex')
        if ch=='#' and (not segment or segment[-1].isspace()):
            at=command.find('\n',i)
            if at<0: break
            i=at; continue
        if ch in '<>':
            # Strip only simple literal redirects. Keep a spaced sentinel so
            # the redirect operand can be parsed without becoming a file read.
            if command.startswith(('>&','<&'),i):
                m=re.match(r'[<>]&[0-9-]+',command[i:])
                if not m: raise ValueError('redirect')
                if segment and segment[-1].isdigit() and (len(segment)==1 or segment[-2].isspace()): segment=segment[:-1]
                i+=len(m[0]); continue
            if segment and segment[-1].isdigit() and (len(segment)==1 or segment[-2].isspace()): segment=segment[:-1]
            i+=2 if command.startswith('>>',i) else 1
            # One shell word (including a quoted path), never interpreted.
            while i<len(command) and command[i] in ' \t': i+=1
            q=None; start=i
            while i<len(command):
                x=command[i]
                if x=='\\' and q!="'": i+=2; continue
                if q:
                    if x==q: q=None
                    elif q=='"' and (x=='`' or command.startswith(('$(', '${'),i)): raise ValueError('redirect substitution')
                elif x in "'\"": q=x
                elif x.isspace() or x in ';|&<>': break
                elif x in '()`{}': raise ValueError('redirect substitution')
                i+=1
            if q or i==start: raise ValueError('redirect')
            segment+=' '; continue
        if ch=='&' and command.startswith('&>',i): raise ValueError('redirect')
        if ch in ';|&\n':
            if command.startswith((';;',';&','|&'),i): raise ValueError('complex')
            if segment.strip(): groups.append(shlex.split(segment,comments=False,posix=True))
            segment=''; i+=2 if command.startswith(('&&','||'),i) else 1; continue
        segment+=ch; i+=1
    if quote: raise ValueError('quote')
    if segment.strip(): groups.append(shlex.split(segment,comments=False,posix=True))
    control={'if','then','else','elif','fi','for','while','until','do','done','case','esac','function','select','!','time','coproc'}
    if any(g and g[0] in control for g in groups): raise ValueError('control')
    return groups
