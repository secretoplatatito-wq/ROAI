// Standalone Windows MCP stdio smoke-test for talktoai_bridge.py
import { spawn } from 'node:child_process';

const PYTHON = 'C:\\Users\\Roxanne\\AppData\\Local\\Programs\\Python\\Python312\\python.exe';
const ARGS = ['C:\\Users\\Roxanne\\Videos\\talktoai_bridge.py', '--mcp', '--share'];

const child = spawn(PYTHON, ARGS, { shell: false, stdio: ['pipe', 'pipe', 'inherit'] });

child.stdout.on('data', (chunk) => {
  process.stdout.write('[talktoai] ' + chunk.toString('utf8'));
});

function send(msg) {
  child.stdin.write(JSON.stringify(msg) + '\n');
}

send({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'roai-host', version: '1.0.0' },
  },
});

setTimeout(() => {
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
}, 1200);
