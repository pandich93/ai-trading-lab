#!/bin/bash
# Stand-in for Claude Code: one search, one page read, one page refused (stream-json as the real CLI prints it).
cat > /dev/null
echo '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"WebSearch","input":{"query":"gold M5 <b>strategy</b>"}},{"type":"tool_use","id":"t2","name":"WebFetch","input":{"url":"https://example.com/rules","prompt":"rules"}},{"type":"tool_use","id":"t3","name":"WebFetch","input":{"url":"https://closed.example.org/a","prompt":"rules"}}]}}'
sleep 1
echo '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t2","content":"page"},{"type":"tool_result","tool_use_id":"t3","is_error":true,"content":"403"}]}}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}'
echo '{"type":"result","is_error":false,"result":"ok","num_turns":2,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
