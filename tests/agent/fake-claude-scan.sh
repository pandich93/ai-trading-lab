#!/bin/bash
# Stand-in for Claude Code: runs the scanner commands of a Panda turn and returns their output as the reply.
cat > /dev/null
OUT=$( { echo "== scan"; node ql.mjs scan; echo "== again"; node ql.mjs scan; echo "== draw"; node ql.mjs scan --draw | tail -3; echo "== other"; node ql.mjs scan ETHUSDT 5m,15m --draw | tail -2; echo "== list"; node ql.mjs scan --watchlist; } 2>&1 )
python3 -c "import json,sys; print(json.dumps({'type':'assistant','message':{'content':[{'type':'text','text':sys.argv[1]}]}}))" "$OUT"
echo '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
