import assert from "node:assert/strict";
import test from "node:test";
import type { TraceEvent } from "../agents/types.js";
import { createTraceLogger, toTraceLogEntry } from "./logger.js";

function sampleSensitiveTrace(): TraceEvent[] {
  return [
    {
      sequence: 3,
      node: "router",
      type: "fallback",
      fromModel: "secret-primary-model",
      toModel: "secret-fallback-model",
      reason: "SENSITIVE_FALLBACK_REASON",
    },
    {
      sequence: 1,
      node: "context",
      type: "summarize",
      messageCount: 8,
    },
    {
      sequence: 2,
      node: "context",
      type: "context",
      contextBreakdown: {
        instructions: 33,
        memories: 10,
        history: 20,
        userMessage: 15,
      },
    },
    {
      sequence: 4,
      node: "router",
      type: "route",
      route: "react",
      reason: "SENSITIVE_ROUTE_REASON",
      source: "automatic",
    },
    {
      sequence: 5,
      node: "plan-and-execute",
      type: "plan",
      steps: ["SENSITIVE_STEP_ONE", "SENSITIVE_STEP_TWO"],
    },
    {
      sequence: 6,
      node: "react",
      type: "thought",
      content: "SENSITIVE_THOUGHT\nWITH_NEWLINE",
    },
    {
      sequence: 7,
      node: "react",
      type: "action",
      action: {
        tool: "open_incident",
        args: { title: "SENSITIVE_TOOL_ARG" },
      },
    },
    {
      sequence: 8,
      node: "react",
      type: "observation",
      observation: {
        tool: "open_incident",
        result: "{\"secret\":\"SENSITIVE_TOOL_OBSERVATION\"}",
      },
    },
    {
      sequence: 9,
      node: "reflect:react",
      type: "critique",
      content: "SENSITIVE_CRITIQUE",
    },
    {
      sequence: 10,
      node: "response",
      type: "answer",
      content: "SENSITIVE_FINAL_ANSWER\nSECOND_LINE",
    },
  ];
}

test("toTraceLogEntry and createTraceLogger emit 1 single-line JSON metadata record per event in sequence order without payloads", () => {
  const fixedNow = new Date("2026-12-17T05:15:00.000Z");
  const lines: string[] = [];
  const logger = createTraceLogger({
    now: () => fixedNow,
    writeLine: (line) => lines.push(line),
  });

  const events = sampleSensitiveTrace();
  logger.logTrace(
    {
      requestId: "req-log-001",
      conversationId: "conv-log-001",
    },
    events,
  );

  assert.equal(lines.length, 10);

  const parsed = lines.map((line) => {
    assert.equal(line.includes("\n"), false);
    assert.equal(line.includes("\r"), false);
    assert.doesNotMatch(
      line,
      /SENSITIVE_|secret-primary-model|secret-fallback-model|open_incident|contextBreakdown|messageCount/,
    );
    return JSON.parse(line) as Record<string, unknown>;
  });

  assert.deepEqual(
    parsed.map((entry) => entry.sequence),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );

  for (const entry of parsed) {
    assert.deepEqual(
      Object.keys(entry).sort(),
      ["conversationId", "node", "requestId", "sequence", "timestamp", "type"],
    );
    assert.equal(entry.timestamp, "2026-12-17T05:15:00.000Z");
    assert.equal(entry.requestId, "req-log-001");
    assert.equal(entry.conversationId, "conv-log-001");
  }

  const standalone = toTraceLogEntry(
    {
      requestId: "req-standalone",
      timestamp: "2026-12-17T05:16:00.000Z",
    },
    events[5]!,
  );
  assert.deepEqual(standalone, {
    timestamp: "2026-12-17T05:16:00.000Z",
    requestId: "req-standalone",
    sequence: 6,
    node: "react",
    type: "thought",
  });
});

test("createTraceLogger writes newline-terminated single-line JSON to process.stdout by default", (t) => {
  const chunks: string[] = [];
  t.mock.method(process.stdout, "write", (chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  });

  const logger = createTraceLogger({
    now: () => new Date("2026-12-17T05:30:00.000Z"),
  });
  logger.logTrace({ requestId: "req-stdout" }, [
    { sequence: 1, node: "response", type: "answer", content: "DO_NOT_EMIT" },
  ]);

  assert.equal(chunks.length, 1);
  assert.equal(chunks[0]?.endsWith("\n"), true);
  assert.equal(chunks[0]?.trim().includes("\n"), false);
  assert.doesNotMatch(chunks[0] ?? "", /DO_NOT_EMIT/);
  assert.deepEqual(JSON.parse(chunks[0] ?? ""), {
    timestamp: "2026-12-17T05:30:00.000Z",
    requestId: "req-stdout",
    sequence: 1,
    node: "response",
    type: "answer",
  });
});
