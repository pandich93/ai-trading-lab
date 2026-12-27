#!/bin/bash
# Stand-in for Claude Code in the Strategist tests: reads the prompt, keeps it in $FAKE_AI_LOG, answers like the Strategist / a council role / the judge.
# FAKE_AI=bad → answers with a stop that was not offered; FAKE_AI=wait → always waits / skips; FAKE_AI=veto → Risk vetoes.
# The scouts' board ("SCOUTS BOARD"): takes the first ALLOWED LONG setup, otherwise waits.
# FAKE_AI_CTL=<file> → the mode is read from that file on every call (so one test server can switch modes).
P=$(cat)
N=$(date +%s%N)
[ -n "$FAKE_AI_LOG" ] && mkdir -p "$FAKE_AI_LOG" && printf '%s' "$P" > "$FAKE_AI_LOG/p_$N.txt"
python3 - "$P" <<'PY'
import json, sys, os, re
p = sys.argv[1]; mode = os.environ.get('FAKE_AI', '')
ctl = os.environ.get('FAKE_AI_CTL')
if ctl and os.path.exists(ctl): mode = open(ctl).read().strip()
filt = 'Its levels are fixed' in p
if 'SCOUTS BOARD' in p:  # the board: take the first ALLOWED LONG setup (bad → an id that is not allowed, wait → wait)
    def out0(o): print(json.dumps({'type': 'result', 'is_error': False, 'result': json.dumps(o, ensure_ascii=False)}))
    al = (re.search(r'ALLOWED: ([^\n]*)', p) or [None, ''])[1].split(', ')
    longs = [x for x in al if re.search(r'\n' + re.escape(x) + r' \[ALLOWED\][^\n]* LONG:', p)]
    if mode == 'wait' or not longs: out0({'action': 'wait', 'setup': None, 'for': '', 'against': 'доска смешанная', 'evidence': ['T1'], 'confidence': 0.3})
    elif mode == 'bad': out0({'action': 'take', 'setup': 'B99', 'for': 'x', 'against': 'y', 'evidence': ['T1'], 'confidence': 0.5})
    else: out0({'action': 'take', 'setup': longs[0], 'for': 'лонг по доске', 'against': 'против старшего ТФ', 'evidence': [longs[0], 'T1'], 'confidence': 0.6})
    sys.exit()
up = bool(re.search(r'moved \+|broke the \d+-bar high', p)); down = bool(re.search(r'moved -|broke the \d+-bar low', p))
sig_long = 'gives a LONG signal' in p
def out(o): print(json.dumps({'type': 'result', 'is_error': False, 'result': json.dumps(o, ensure_ascii=False)}))
if 'Your role:' in p:
    if 'You protect the capital' in p: out({'stance': 'veto' if mode == 'veto' else 'ok', 'argument': 'новости рядом' if mode == 'veto' else '', 'evidence': ['E1'] if mode == 'veto' else []})
    elif filt: out({'stance': 'support' if (('TAKING' in p) == sig_long) else 'abstain', 'argument': 'сигнал по тренду', 'evidence': ['E1']})
    elif 'case for a LONG' in p: out({'stance': 'support', 'stop': 'S2', 'target': 'T2', 'argument': 'пробой вверх', 'evidence': ['E1']} if up else {'stance': 'abstain', 'argument': '', 'evidence': []})
    else: out({'stance': 'support', 'stop': 'S2', 'target': 'T2', 'argument': 'пробой вниз', 'evidence': ['E1']} if down else {'stance': 'abstain', 'argument': '', 'evidence': []})
    sys.exit()
if mode == 'wait': out({'action': 'skip' if filt else 'wait', 'for': '', 'against': 'нет перевеса', 'evidence': ['E1'], 'confidence': 0.2, 'why': 'нет перевеса'}); sys.exit()
if filt:
    out({'action': 'take' if sig_long else 'skip', 'for': 'по тренду', 'against': 'перегрев', 'evidence': ['E1'], 'confidence': 0.6, 'why': 'беру лонги, шорты пропускаю'})
elif up or down:
    out({'action': 'long' if up else 'short', 'stop': 'S9' if mode == 'bad' else 'S2', 'target': 'T2', 'for': 'импульс', 'against': 'перегрев', 'evidence': ['E1', 'E4'], 'confidence': 0.6, 'why': 'по импульсу'})
else:
    out({'action': 'wait', 'for': '', 'against': '', 'evidence': [], 'confidence': 0.3, 'why': 'нет движения'})
PY
