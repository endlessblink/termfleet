#!/usr/bin/env node
// The agent's defined tools, served to Claude Code or Codex as a small MCP server over stdio. Each call goes to agentd,
// which records it. These replace the old text tags: a tool either works and says so, or fails with a reason the
// model sees at once. Nothing here waits for Noam: a question is recorded and his answer arrives as the next message.
import { request } from 'node:http';
import { createInterface } from 'node:readline';

const URL_BASE = process.env.AGENTD_URL;
const TOKEN = process.env.AGENTD_TOKEN;
const AGENT = process.env.AGENTD_AGENT;

const TOOLS = [
  {
    name: 'ask_owner',
    description: 'Ask Noam a question you cannot decide yourself. It appears to him as a card with buttons. Do not wait for the answer: end your turn after calling this; his answer arrives as his next message.',
    inputSchema: { type: 'object', properties: {
      question: { type: 'string', description: 'One short, concrete question in Hebrew.' },
      options: { type: 'array', items: { type: 'string' }, description: '2-4 short answers he can tap. Recommended first.' },
    }, required: ['question'] },
  },
  {
    name: 'show_progress',
    description: 'Tell Noam in one short Hebrew line what you are doing now, when a step will take more than a few seconds. Not for results.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'send_file',
    description: 'Show Noam a file you made (an image, a PDF, a document) inside the chat. Give an absolute path inside your working folders.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, caption: { type: 'string' } }, required: ['path'] },
  },
];

function post(body) {
  return new Promise((resolve, reject) => {
    const target = new URL('/internal/tool', URL_BASE);
    const req = request(target, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` } }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', part => { data += part; });
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch (error) { reject(error); } });
    });
    req.setTimeout(10_000, () => req.destroy(new Error('agentd did not answer in time')));
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

async function handle(message) {
  const { id, method, params } = message;
  if (method === 'initialize') {
    return send({ id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'agentd', version: '1' } } });
  }
  if (method === 'tools/list') return send({ id, result: { tools: TOOLS } });
  if (method === 'tools/call') {
    try {
      const response = await post({ agent: AGENT, tool: params?.name, input: params?.arguments || {} });
      const ok = response.status === 200;
      return send({ id, result: { content: [{ type: 'text', text: response.body?.message || (ok ? 'done' : 'failed') }], isError: !ok } });
    } catch (error) {
      return send({ id, result: { content: [{ type: 'text', text: `The tool could not reach agentd: ${error.message}` }], isError: true } });
    }
  }
  if (id !== undefined && method === 'ping') return send({ id, result: {} });
  if (id !== undefined) send({ id, error: { code: -32601, message: `unknown method ${method}` } });
}

createInterface({ input: process.stdin }).on('line', line => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); } catch { return; }
  handle(message).catch(error => message.id !== undefined && send({ id: message.id, error: { code: -32603, message: error.message } }));
});
