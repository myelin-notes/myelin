import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'vitest';
import type { McpToolService } from '../tools';
import type { McpToolContentResult } from '../types';
import { createBenchmarkVault } from './fixture';
import { BENCHMARK_TASKS } from './tasks';

// Runs each benchmark prompt through a real `claude -p` agent against the fixture vault and records
// usage, the tools it called, and whether the vault ended up right. Costs real tokens: opt-in only.
//   MCP_AGENT_BENCH=1 MCP_AGENT_BENCH_OUT=results.json [MCP_AGENT_BENCH_REPS=3] yarn vitest run agent-benchmark

interface Probe {
  call: <T>(tool: string, args: Record<string, unknown>) => Promise<T>;
  answer: string;
}

async function noteText(probe: Probe, title: string): Promise<string> {
  const { matches } = await probe.call<{
    matches: Array<{ note: { id: string } }>;
  }>('search_notes', { query: title });
  return JSON.stringify(
    await probe.call('read_note_full', { noteId: matches[0].note.id }),
  );
}

// Uses only tools present in every variant, so the same checks run against the baseline.
const CHECKS: Record<string, (probe: Probe) => Promise<boolean>> = {
  'summarize note': async ({ answer }) => /carnot|entropy/i.test(answer),
  'fix typo': async (probe) => {
    const text = await noteText(probe, 'Thermodynamics lectures');
    return !text.includes('entropyy') && text.includes('Carnot efficiency');
  },
  'append action item': async (probe) => {
    const text = await noteText(probe, 'Project Atlas');
    return (
      text.includes('send vendor quotes by Friday') &&
      text.includes('draft the v1 announcement') &&
      text.includes('update the roadmap with the v1.1 list')
    );
  },
  'tag folder': async (probe) => {
    const root = await probe.call<{
      folders: Array<{ id: string; name: string }>;
    }>('list_directory', {});
    const physics = root.folders.find((f) => f.name === 'Physics')!;
    const listing = await probe.call<{ files: Array<{ tags: string[] }> }>(
      'list_directory',
      { folderId: physics.id },
    );
    return (
      listing.files.length === 2 &&
      listing.files.every((f) => f.tags.includes('exam/final'))
    );
  },
  'find backlinks': async ({ answer }) => /atlas roadmap/i.test(answer),
  'annotate canvas': async (probe) => {
    const text = await noteText(probe, 'Thermodynamics lectures');
    return /PV\s*=\s*nRT/.test(text) && /ideal gas/i.test(text);
  },
  'recent work': async ({ answer }) => /recipes/i.test(answer),
};

function serveMcp(service: McpToolService, log: string[]): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      const request = JSON.parse(body) as {
        id?: unknown;
        method: string;
        params?: { name: string; arguments?: unknown };
      };
      if (request.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      let result: unknown;
      if (request.method === 'initialize') {
        result = {
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'myelin', version: 'bench' },
        };
      } else if (request.method === 'tools/list') {
        result = { tools: service.listTools() };
      } else if (request.method === 'tools/call' && request.params) {
        log.push(request.params.name);
        try {
          const value = await service.callTool(
            request.params.name,
            request.params.arguments ?? {},
          );
          const content = (value as McpToolContentResult | null)?.content;
          result = {
            content: Array.isArray(content)
              ? content
              : [{ type: 'text', text: JSON.stringify(value ?? null) }],
            isError: false,
          };
        } catch (error) {
          result = {
            content: [{ type: 'text', text: String(error) }],
            isError: true,
          };
        }
      } else {
        result = {};
      }
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(server)),
  );
}

interface ClaudeResult {
  result: string;
  num_turns: number;
  total_cost_usd: number;
  usage: {
    input_tokens: number;
    cache_creation_input_tokens: number;
    cache_read_input_tokens: number;
    output_tokens: number;
  };
}

function runClaude(
  prompt: string,
  port: number,
  cwd: string,
): Promise<ClaudeResult> {
  const mcpConfig = JSON.stringify({
    mcpServers: {
      myelin: { type: 'http', url: `http://127.0.0.1:${port}/mcp` },
    },
  });
  const args = [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--model',
    process.env.MCP_AGENT_BENCH_MODEL ?? 'sonnet',
    '--mcp-config',
    mcpConfig,
    '--strict-mcp-config',
    '--tools',
    '',
    '--allowedTools',
    'mcp__myelin',
    '--setting-sources',
    '',
    '--max-budget-usd',
    '1',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, {
      cwd,
      // Load every tool up front, as most MCP clients do, so definition size is measured.
      env: { ...process.env, ENABLE_TOOL_SEARCH: 'false' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => {
      try {
        resolve(JSON.parse(stdout) as ClaudeResult);
      } catch {
        reject(new Error(`claude exited ${code}: ${stderr || stdout}`));
      }
    });
  });
}

async function runTask(
  taskName: string,
  prompt: string,
  rep: number,
  cwd: string,
) {
  const { service } = await createBenchmarkVault();
  const log: string[] = [];
  const server = await serveMcp(service, log);
  try {
    const { port } = server.address() as AddressInfo;
    const claude = await runClaude(prompt, port, cwd);
    const calls = [...log];
    const probe: Probe = {
      call: async <T>(tool: string, args: Record<string, unknown>) =>
        (await service.callTool(tool, args)) as T,
      answer: claude.result,
    };
    return {
      task: taskName,
      rep,
      passed: await CHECKS[taskName](probe),
      turns: claude.num_turns,
      costUsd: claude.total_cost_usd,
      ...claude.usage,
      calls,
      answer: claude.result,
    };
  } finally {
    server.close();
  }
}

describe.runIf(process.env.MCP_AGENT_BENCH)('MCP agent benchmark', () => {
  it('runs every task through claude', async () => {
    const reps = Number(process.env.MCP_AGENT_BENCH_REPS ?? 1);
    const cwd = process.env.MCP_AGENT_BENCH_CWD ?? process.cwd();
    const only = process.env.MCP_AGENT_BENCH_TASKS?.split(',');
    const tasks = BENCHMARK_TASKS.filter(
      (task) => !only || only.includes(task.name),
    );
    const jobs = tasks.flatMap((task) =>
      Array.from(
        { length: reps },
        (_, rep) => () => runTask(task.name, task.prompt, rep, cwd),
      ),
    );
    const results: unknown[] = [];
    const concurrency = 4;
    let next = 0;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (next < jobs.length) {
          const job = jobs[next++];
          try {
            results.push(await job());
          } catch (error) {
            results.push({ error: String(error) });
          }
        }
      }),
    );
    writeFileSync(
      process.env.MCP_AGENT_BENCH_OUT ?? 'agent-benchmark.json',
      JSON.stringify(results, null, 2),
    );
  }, 3_600_000);
});
