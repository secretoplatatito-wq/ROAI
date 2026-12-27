import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMathExpression,
  extractChecklistItems,
  matchDiscoveredMcpTool,
  planLocalTask,
  extractSearchQuery,
} from './localPlanner';
import type { McpToolDefinition } from '../types';

test('extracts balanced math expressions while ignoring dates', () => {
  assert.equal(
    extractMathExpression('Calculate (1440 * 900) / (390 * 844) and compare'),
    '(1440 * 900) / (390 * 844)'
  );
  assert.equal(extractMathExpression('Meeting on 2026-12-26 please'), null);
});

test('matches discovered MCP tools by name and description keywords', () => {
  const mcpTools: McpToolDefinition[] = [
    {
      name: 'talktoai__send_message',
      originalName: 'send_message',
      serverId: 'talktoai',
      serverName: 'talktoai',
      description: 'Send a chat message through the talktoai bridge.',
      parameters: {
        type: 'object',
        properties: {
          message: { type: 'string', description: 'Message text' },
        },
        required: ['message'],
      },
      source: 'mcp',
    },
  ];

  const match = matchDiscoveredMcpTool('send message hello to my pc', mcpTools);
  assert.ok(match);
  assert.equal(match?.tool.originalName, 'send_message');
  assert.equal(match?.tool.serverName, 'talktoai');
});

test('plans multi-step calculate + note_save autonomously', () => {
  const plan = planLocalTask(
    'Calculate (1440 * 900) / (390 * 844) and save the takeaway note.',
    { webSearch: false, availableTools: [] }
  );
  assert.equal(plan[0]?.kind, 'calculate');
  assert.equal(plan[1]?.kind, 'note_save');
});

test('extracts explicit checklist items and cleans search queries', () => {
  const items = extractChecklistItems('Checklist:\n- Build repo\n- Push to GitHub\n- Download exe');
  assert.deepEqual(items, ['Build repo', 'Push to GitHub', 'Download exe']);
  assert.equal(extractSearchQuery('Search the web for Model Context Protocol clearly'), 'Model Context Protocol');
});
