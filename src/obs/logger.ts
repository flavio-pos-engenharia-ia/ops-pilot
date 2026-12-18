import { z } from "zod";
import type { GraphNode, TraceEvent } from "../agents/types.js";
import { graphNodeSchema } from "../store/request-trace-store.js";

const traceEventTypeSchema = z.enum([
  "context",
  "route",
  "fallback",
  "thought",
  "action",
  "observation",
  "plan",
  "critique",
  "summarize",
  "answer",
]);

const traceLogEntrySchema = z.object({
  timestamp: z.string().trim().min(1),
  requestId: z.string().trim().min(1),
  conversationId: z.string().trim().min(1).optional(),
  sequence: z.number().int().positive(),
  node: graphNodeSchema,
  type: traceEventTypeSchema,
});

export interface TraceLogEntry {
  timestamp: string;
  requestId: string;
  conversationId?: string;
  sequence: number;
  node: GraphNode;
  type: TraceEvent["type"];
}

export interface TraceLogContext {
  requestId: string;
  conversationId?: string;
  timestamp?: string;
}

export interface TraceLogger {
  logTrace(context: TraceLogContext, events: readonly TraceEvent[]): void;
}

export interface TraceLoggerOptions {
  writeLine?: (line: string) => void;
  now?: () => Date;
}

export function toTraceLogEntry(
  context: TraceLogContext,
  event: Pick<TraceEvent, "sequence" | "node" | "type">,
): TraceLogEntry {
  const parsed = traceLogEntrySchema.parse({
    timestamp: context.timestamp ?? new Date().toISOString(),
    requestId: context.requestId,
    ...(context.conversationId !== undefined
      ? { conversationId: context.conversationId }
      : {}),
    sequence: event.sequence,
    node: event.node,
    type: event.type,
  });

  return {
    timestamp: parsed.timestamp,
    requestId: parsed.requestId,
    ...(parsed.conversationId !== undefined
      ? { conversationId: parsed.conversationId }
      : {}),
    sequence: parsed.sequence,
    node: parsed.node,
    type: parsed.type,
  };
}

function defaultWriteLine(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function createTraceLogger(
  options: TraceLoggerOptions = {},
): TraceLogger {
  const writeLine = options.writeLine ?? defaultWriteLine;
  const now = options.now ?? (() => new Date());

  return {
    logTrace(context, events) {
      const timestamp = context.timestamp ?? now().toISOString();
      const ordered = [...events].sort(
        (left, right) => left.sequence - right.sequence,
      );
      for (const event of ordered) {
        const entry = toTraceLogEntry({ ...context, timestamp }, event);
        writeLine(JSON.stringify(entry));
      }
    },
  };
}
