#!/bin/bash
# Stand-in for Claude Code in an auto-search turn: logs the brief, tries to read the base, submits one attempt whose name repeats a tested idea.
{ echo "=== PROMPT"; cat; } >> "$FAKE_LOG"
printf '//@version=6\nstrategy("London breakout: v%s", overlay=true)\nf = input.int(%s, "Fast")\nif ta.crossover(ta.ema(close, f), ta.ema(close, 21))\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.ema(close, f), ta.ema(close, 21))\n    strategy.close("L")\n' $RANDOM $((3 + RANDOM % 9)) > work/L.pine
{ echo "== ideas"; node ql.mjs ideas london; echo "== journal"; node ql.mjs journal london; echo "== attempt"; node ql.mjs attempt work/L.pine "range break"; } >> "$FAKE_LOG" 2>&1
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"ok"}]}}'
echo '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
