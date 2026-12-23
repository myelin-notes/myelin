import { useEffect, useEffectEvent } from 'react';
import { toast } from 'sonner';
import { useMessages } from '@myelin/editor/i18n';
import { getPlatform } from '@myelin/editor/platform';
import { Logger } from '@myelin/shared/logger';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { trackEvent } from '@/lib/analytics';
import { useRepository } from '@/lib/sync';
import { useIsPro } from '@/lib/use-is-pro';
import { useUserPref } from '@/lib/use-user-pref';
import { MCP_TOOL_DEFINITIONS, McpToolService } from './tools';
import type {
  McpBridgeToolCallPayload,
  McpBridgeToolResponse,
  McpToolContentResult,
} from './types';
import { createWidgetProbe } from './widget-probe';

const logger = new Logger('McpRuntime');

// Tools that produce images return ready-made MCP content blocks; everything
// else is JSON the bridge serializes into a single text block.
function isToolContentResult(value: unknown): value is McpToolContentResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as McpToolContentResult).content)
  );
}

// Serializes mcp_start/mcp_stop so a cleanup's stop can never overtake the
// next effect run's start (and vice versa) — Tauri invokes are not ordered.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(op: () => Promise<T>): Promise<T> {
  const next = queue.then(op, op);
  queue = next.catch(() => {});
  return next;
}

async function readRequestFile(requestId: string): Promise<Uint8Array> {
  const response = await invoke<ArrayBuffer | number[]>('mcp_read_file', {
    requestId,
  });
  return response instanceof ArrayBuffer
    ? new Uint8Array(response)
    : Uint8Array.from(response);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function respond(
  requestId: string,
  response: Omit<McpBridgeToolResponse, 'requestId'>,
) {
  try {
    await invoke('mcp_respond', {
      response: {
        requestId,
        ...response,
      },
    });
  } catch (error) {
    logger.error('Failed to send MCP tool response', error, { requestId });
  }
}

export function McpRuntime() {
  const repository = useRepository();
  const strings = useMessages();
  const pro = useIsPro();
  const enabled = useUserPref('mcpEnabled') && pro;
  const port = useUserPref('mcpPort');
  const allowDirectWrites = useUserPref('mcpAllowDirectWrites');

  const handleStartFailed = useEffectEvent((error: unknown) => {
    logger.error('Failed to start MCP server', error, { port });
    toast.error(strings.settings.mcp.startFailed(port), {
      description: errorMessage(error),
    });
  });

  const handleToolCall = useEffectEvent((payload: McpBridgeToolCallPayload) => {
    const frameUrl = getPlatform().codeRunner?.outputFrameUrl;
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => allowDirectWrites,
      readPathArgument: () => readRequestFile(payload.requestId),
      probeWidget: frameUrl ? createWidgetProbe(frameUrl) : undefined,
    });
    trackEvent('mcp_tool_invoked', { tool_name: payload.toolName });
    void service
      .callTool(payload.toolName, payload.arguments)
      .then((result) =>
        respond(
          payload.requestId,
          isToolContentResult(result)
            ? { content: result.content }
            : { result },
        ),
      )
      .catch((error) =>
        respond(payload.requestId, { error: errorMessage(error) }),
      );
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | null = null;

    async function start() {
      unlisten = await listen<McpBridgeToolCallPayload>(
        'mcp-tool-call',
        (event) => {
          handleToolCall(event.payload);
        },
      );
      if (disposed) {
        unlisten();
        unlisten = null;
        return;
      }
      await invoke('mcp_start', {
        port,
        toolDefinitions: MCP_TOOL_DEFINITIONS,
      });
      logger.info('Started MCP server', { port });
    }

    void enqueue(start).catch((error) => {
      handleStartFailed(error);
    });

    return () => {
      disposed = true;
      unlisten?.();
      void enqueue(() => invoke('mcp_stop')).catch((error) => {
        logger.error('Failed to stop MCP server', error);
      });
    };
  }, [enabled, port]);

  return null;
}
