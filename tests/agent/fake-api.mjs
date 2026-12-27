// A stand-in for the Claude API: makes the REAL Claude Code CLI call one tool after another (FAKE_TOOLS = JSON [[name, input], …]),
// so its permission rules can be checked without an account or a model. Every tool result it receives goes to the log.
import http from 'node:http';
export function fakeApi(tools) {
  const results = []; let last = null;
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', c => { b += c; }); q.on('end', () => {
      if (!/\/messages(\?|$)/.test(q.url)) { r.writeHead(q.url.includes('count_tokens') ? 200 : 404, { 'content-type': 'application/json' }); return r.end('{"input_tokens":1}'); }
      const j = JSON.parse(b || '{}'), names = (j.tools || []).map(t => t.name), main = names.includes('Read');
      let content = [{ type: 'text', text: 'ok' }], stop = 'end_turn';
      if (main) {
        last = names;
        const got = j.messages.flatMap(m => Array.isArray(m.content) ? m.content : []).filter(c => c.type === 'tool_result');
        for (const g of got) if (!results.some(x => x.id === g.tool_use_id)) results.push({ id: g.tool_use_id, error: !!g.is_error, text: typeof g.content === 'string' ? g.content : (g.content || []).map(x => x.text || '').join('') });
        const n = got.length; if (n < tools.length) { content = [{ type: 'tool_use', id: `toolu_${n}`, name: tools[n][0], input: tools[n][1] }]; stop = 'tool_use'; }
      }
      const base = { id: 'msg_' + Math.random().toString(36).slice(2), type: 'message', role: 'assistant', model: j.model, usage: { input_tokens: 1, output_tokens: 1 } };
      if (!j.stream) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ ...base, content, stop_reason: stop, stop_sequence: null })); }
      r.writeHead(200, { 'content-type': 'text/event-stream' });
      const e = (t, d) => r.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
      e('message_start', { message: { ...base, content: [], stop_reason: null, stop_sequence: null } });
      content.forEach((c, i) => {
        e('content_block_start', { index: i, content_block: c.type === 'text' ? { type: 'text', text: '' } : { ...c, input: {} } });
        e('content_block_delta', { index: i, delta: c.type === 'text' ? { type: 'text_delta', text: c.text } : { type: 'input_json_delta', partial_json: JSON.stringify(c.input) } });
        e('content_block_stop', { index: i });
      });
      e('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } }); e('message_stop', {}); r.end();
    });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, results, tools: () => last, close: () => srv.close() })));
}
