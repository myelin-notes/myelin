import { describe, it } from 'vitest';
import { MCP_TOOL_DEFINITIONS } from '../tools';
import type { McpToolContentResult } from '../types';
import { createBenchmarkVault } from './fixture';
import { BENCHMARK_TASKS, type BenchmarkTask } from './tasks';

// Rough tokens for JSON and English text. Good enough for before/after comparisons, since both
// sides use the same estimate; not for absolute billing.
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// Relative to an uncached input token, per Anthropic's pricing ratios.
const OUTPUT_WEIGHT = 5;
const CACHE_WRITE_WEIGHT = 1.25;
const CACHE_READ_WEIGHT = 0.1;

// Mirrors how mcp_server.rs puts a result on the wire.
function serializeResult(result: unknown): string {
  const content = (result as McpToolContentResult | null)?.content;
  if (Array.isArray(content)) {
    return content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('');
  }
  return JSON.stringify(result ?? null);
}

interface RecordedCall {
  argsTokens: number;
  responseTokens: number;
}

interface TaskCost {
  task: string;
  calls: number;
  argsOut: number;
  responses: number;
  contextIn: number;
  weighted: number;
}

/**
 * One model turn before the first call and one after each response. Each turn re-reads the whole
 * conversation; with prompt caching the previous turn's context is a cache read and only the
 * newest call and response are written.
 */
function costOf(
  task: BenchmarkTask,
  calls: RecordedCall[],
  definitionTokens: number,
): TaskCost {
  let context = definitionTokens + estimateTokens(task.prompt);
  let contextIn = context;
  let weighted = context * CACHE_WRITE_WEIGHT;
  for (const call of calls) {
    const added = call.argsTokens + call.responseTokens;
    weighted +=
      call.argsTokens * OUTPUT_WEIGHT +
      context * CACHE_READ_WEIGHT +
      added * CACHE_WRITE_WEIGHT;
    context += added;
    contextIn += context;
  }
  return {
    task: task.name,
    calls: calls.length,
    argsOut: calls.reduce((sum, call) => sum + call.argsTokens, 0),
    responses: calls.reduce((sum, call) => sum + call.responseTokens, 0),
    contextIn,
    weighted: Math.round(weighted),
  };
}

async function measure(
  tasks: BenchmarkTask[],
  definitions: unknown,
): Promise<TaskCost[]> {
  const definitionTokens = estimateTokens(JSON.stringify(definitions));
  const costs: TaskCost[] = [];
  for (const task of tasks) {
    // A fresh vault per task so earlier writes don't change later responses.
    const { service } = await createBenchmarkVault();
    const calls: RecordedCall[] = [];
    await task.run(async <T>(tool: string, args: Record<string, unknown>) => {
      const result = await service.callTool(tool, args);
      calls.push({
        argsTokens: estimateTokens(tool + JSON.stringify(args)),
        responseTokens: estimateTokens(serializeResult(result)),
      });
      return result as T;
    });
    costs.push(costOf(task, calls, definitionTokens));
  }
  return costs;
}

function report(label: string, definitions: unknown, costs: TaskCost[]) {
  const total = costs.reduce(
    (sum, cost) => ({
      task: 'TOTAL',
      calls: sum.calls + cost.calls,
      argsOut: sum.argsOut + cost.argsOut,
      responses: sum.responses + cost.responses,
      contextIn: sum.contextIn + cost.contextIn,
      weighted: sum.weighted + cost.weighted,
    }),
    {
      task: 'TOTAL',
      calls: 0,
      argsOut: 0,
      responses: 0,
      contextIn: 0,
      weighted: 0,
    },
  );
  const columns = [
    'task',
    'calls',
    'argsOut',
    'responses',
    'contextIn',
    'weighted',
  ] as const;
  const rows = [
    columns,
    ...[...costs, total].map((cost) => columns.map((c) => String(cost[c]))),
  ];
  const widths = columns.map((_, i) =>
    Math.max(...rows.map((row) => row[i].length)),
  );
  const lines = rows.map((row) =>
    row
      .map((cell, i) =>
        i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]),
      )
      .join('  '),
  );
  // Vitest swallows console output from passing tests.
  process.stdout.write(
    `\n${label}: tool definitions ≈ ${estimateTokens(JSON.stringify(definitions))} tokens\n${lines.join('\n')}\n\n`,
  );
}

// Opt-in: `yarn bench:mcp`. It prints numbers rather than asserting, so it stays out of `yarn test`.
describe.runIf(process.env.MCP_TOKEN_BENCH)('MCP token benchmark', () => {
  it('measures the current tool set', async () => {
    const costs = await measure(BENCHMARK_TASKS, MCP_TOOL_DEFINITIONS);
    report('Current tools', MCP_TOOL_DEFINITIONS, costs);
  }, 60_000);
});
