import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMcpAddCommand,
  isWindowsPath,
  formatMcpAddCommand,
  sanitizeToolFunctionName,
} from './mcpParser';
import { evaluateSafeMath } from './safeMath';

test('parses exact talktoai mcpmcp Windows command preserving backslashes', () => {
  const raw =
    'mcpmcp add talktoai -- "C:\\Users\\Roxanne\\AppData\\Local\\Programs\\Python\\Python312\\python.exe" "C:\\Users\\Roxanne\\Videos\\talktoai_bridge.py" "--mcp" "--share"';
  const result = parseMcpAddCommand(raw);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.parsed.name, 'talktoai');
  assert.equal(result.parsed.transport, 'stdio');
  assert.equal(
    result.parsed.command,
    'C:\\Users\\Roxanne\\AppData\\Local\\Programs\\Python\\Python312\\python.exe'
  );
  assert.deepEqual(result.parsed.args, [
    'C:\\Users\\Roxanne\\Videos\\talktoai_bridge.py',
    '--mcp',
    '--share',
  ]);
});

test('parses HTTP MCP endpoint URL and rejects empty input', () => {
  const empty = parseMcpAddCommand('   ');
  assert.equal(empty.ok, false);

  const http = parseMcpAddCommand('mcp add remote --transport http https://mcp.example.com/sse');
  assert.equal(http.ok, true);
  if (!http.ok) return;
  assert.equal(http.parsed.transport, 'http');
  assert.equal(http.parsed.url, 'https://mcp.example.com/sse');
});

test('detects Windows paths and formats round-trip commands', () => {
  assert.equal(isWindowsPath('C:\\Users\\Roxanne\\python.exe'), true);
  assert.equal(isWindowsPath('/usr/bin/python3'), false);
  const formatted = formatMcpAddCommand('talktoai', 'C:\\python.exe', ['bridge.py', '--mcp']);
  assert.ok(formatted.includes('mcp add talktoai --'));
  assert.equal(sanitizeToolFunctionName('talktoai', 'open-window.v2'), 'talktoai__open_window_v2');
});

test('safe math evaluator computes valid expressions and blocks invalid ones', () => {
  assert.equal(evaluateSafeMath('(1440 * 900) / (390 * 844)').toFixed(2), '3.94');
  assert.equal(evaluateSafeMath('2 ^ 3 + 4 * 5'), 28);
  assert.equal(evaluateSafeMath('-5 + 12'), 7);
  assert.throws(() => evaluateSafeMath('1 / 0'));
  assert.throws(() => evaluateSafeMath('process.exit(1)'));
});
