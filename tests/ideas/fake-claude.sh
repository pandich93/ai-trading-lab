#!/bin/bash
# Stand-in for Claude Code: writes the prompt it got to $FAKE_LOG, then runs real ql.mjs commands (ideas; with "validate me" a small validation).
P=$(cat); { echo "=== PROMPT"; echo "$P"; } >> "$FAKE_LOG"
OUT=$( {
  echo "== ideas"; node ql.mjs ideas london breakout
  echo "== none"; node ql.mjs ideas heikin renko
  if echo "$P" | grep -q 'validate me'; then
    printf '//@version=6\nstrategy("EMA cross idea", overlay=true)\nf = input.int(9, "Fast")\ns = ta.ema(close, 21)\nif ta.crossover(ta.ema(close, f), s)\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.ema(close, f), s)\n    strategy.close("L")\n' > work/e.pine
    echo '{"file":"work/e.pine","rule":"EMA fast crosses EMA 21, exit on the opposite cross","axes":[{"key":"Fast","values":[5,9]}],"bars":3000}' > work/v.json
    V=$(node ql.mjs validate --file work/v.json 2>&1); echo "$V" | head -1; ID=$(echo "$V" | grep -o 'validate-status [a-z0-9]*' | head -1 | cut -d' ' -f2); [ -n "$ID" ] && node ql.mjs validate-status "$ID" --head 1
  fi
} 2>&1 )
{ echo "=== COMMANDS"; echo "$OUT"; } >> "$FAKE_LOG"
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"ok"}]}}'
echo '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
