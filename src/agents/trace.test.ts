import assert from "node:assert/strict";
import test from "node:test";
import { createTraceRecorder, formatTrace } from "./trace.js";

test("trace recorder assigns increasing event sequences", () => {
  const trace = createTraceRecorder();

  trace.add({ node: "react", type: "thought", content: "Reviewing the alert request." });
  trace.add({
    node: "react", type: "action",
    action: { tool: "list_alerts", args: { status: "firing" } },
  });
  trace.add({
    node: "react", type: "observation",
    observation: { tool: "list_alerts", result: "1 alert" },
  });
  trace.add({ node: "react", type: "answer", content: "One alert is firing." });

  assert.deepEqual(
    trace.events.map(({ sequence }) => sequence),
    [1, 2, 3, 4],
  );
});

test("summarize trace events preserve order and format only the batch count", () => {
  const trace = createTraceRecorder();

  trace.add({ node: "context", type: "summarize", messageCount: 8 });
  trace.add({ node: "react", type: "answer", content: "One alert is firing." });

  assert.deepEqual(trace.events, [
    { node: "context", type: "summarize", sequence: 1, messageCount: 8 },
    { node: "react", type: "answer", sequence: 2, content: "One alert is firing." },
  ]);
  assert.equal(
    formatTrace(trace.events),
    [
      "1. [context] [summarize] 8 mensagens incorporadas ao resumo",
      "2. [react] [answer] One alert is firing.",
    ].join("\n"),
  );
});

test("trace formatting is deterministic and orders events by sequence", () => {
  const formatted = formatTrace([
    {
      node: "react", type: "answer",
      sequence: 3,
      content: "One alert is firing.",
    },
    {
      node: "react", type: "action",
      sequence: 1,
      action: { tool: "list_alerts", args: { status: "firing" } },
    },
    {
      node: "react", type: "observation",
      sequence: 2,
      observation: { tool: "list_alerts", result: "1 alert" },
    },
  ]);

  assert.equal(
    formatted,
    [
      "1. [react] [action] list_alerts",
      "   Status: firing",
      "2. [react] [observation] list_alerts",
      "   1 alert",
      "3. [react] [answer] One alert is firing.",
    ].join("\n"),
  );
});

test("trace formats alerts as readable lines and tags every event type", () => {
  const formatted = formatTrace([
    { node: "react", type: "thought", sequence: 1, content: "Contando alertas críticos." },
    {
      node: "react", type: "action",
      sequence: 2,
      action: { tool: "list_alerts", args: { status: "firing" } },
    },
    {
      node: "react", type: "observation",
      sequence: 3,
      observation: {
        tool: "list_alerts",
        result: JSON.stringify([
          {
            id: 3,
            service: { name: "Payments" },
            severity: "critical",
            title: "Payment decline rate increased",
          },
          {
            id: 4,
            service: { name: "Inventory" },
            severity: "high",
            title: "Inventory sync delayed",
          },
        ]),
      },
    },
    { node: "react", type: "plan", sequence: 4, steps: ["Check alerts", "Summarize findings"] },
    { node: "reflect:react", type: "critique", sequence: 5, content: "A resposta está completa." },
    { node: "react", type: "answer", sequence: 6, content: "Há um alerta crítico." },
  ]);

  assert.match(formatted, /\[thought\]/);
  assert.match(formatted, /\[action\]/);
  assert.match(formatted, /\[observation\]/);
  assert.match(formatted, /\[plan\]/);
  assert.match(formatted, /\[critique\]/);
  assert.match(formatted, /\[answer\]/);
  assert.match(
    formatted,
    /ID: 3 \| Serviço: Payments \| Severidade: critical \| Título: Payment decline rate increased/,
  );
  assert.match(
    formatted,
    /ID: 4 \| Serviço: Inventory \| Severidade: high \| Título: Inventory sync delayed/,
  );
  assert.doesNotMatch(formatted, /\\"|\\n/);
});

test("trace formats structured non-alert tool results without JSON escaping", () => {
  const formatted = formatTrace([
    {
      node: "react", type: "observation",
      sequence: 1,
      observation: {
        tool: "open_incident",
        result: JSON.stringify({
          id: 7,
          serviceId: 2,
          title: "Checkout provider timeout",
          severity: "high",
          status: "open",
        }),
      },
    },
  ]);

  assert.equal(
    formatted,
    [
      "1. [react] [observation] open_incident",
      "   ID: 7",
      "   ID do serviço: 2",
      "   Título: Checkout provider timeout",
      "   Severidade: high",
      "   Status: open",
    ].join("\n"),
  );
});

test("trace identifies context budgets and routing decision by node", () => {
  const formatted = formatTrace([
    { sequence: 1, node: "context", type: "context",
      contextBreakdown: { instructions: 1, memories: 2, history: 3, userMessage: 4 } },
    { sequence: 2, node: "router", type: "route", route: "react",
      source: "automatic", reason: "Consulta direta." },
  ]);
  assert.match(formatted, /1\. \[context\] \[context\].*histórico: 3/);
  assert.match(formatted, /2\. \[router\] \[route\] react \(automatic\): Consulta direta\./);
});

test("trace sequences and formats fallback events with node attribution", () => {
  const trace = createTraceRecorder();
  trace.add({
    node: "router",
    type: "fallback",
    fromModel: "openai/gpt-4o-mini",
    toModel: "anthropic/claude-3.5-haiku",
    reason: "Falha no modelo primário após novas tentativas; modelo reserva acionado.",
  });
  trace.add({
    node: "router",
    type: "route",
    route: "react",
    source: "automatic",
    reason: "Consulta direta.",
  });

  assert.deepEqual(trace.events, [
    {
      sequence: 1,
      node: "router",
      type: "fallback",
      fromModel: "openai/gpt-4o-mini",
      toModel: "anthropic/claude-3.5-haiku",
      reason: "Falha no modelo primário após novas tentativas; modelo reserva acionado.",
    },
    {
      sequence: 2,
      node: "router",
      type: "route",
      route: "react",
      source: "automatic",
      reason: "Consulta direta.",
    },
  ]);
  assert.equal(
    formatTrace(trace.events),
    [
      "1. [router] [fallback] openai/gpt-4o-mini -> anthropic/claude-3.5-haiku: Falha no modelo primário após novas tentativas; modelo reserva acionado.",
      "2. [router] [route] react (automatic): Consulta direta.",
    ].join("\n"),
  );
});
