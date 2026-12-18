import assert from "node:assert/strict";
import test from "node:test";
import { MemoryIncidentStore } from "./services/memory-incident-store.js";
import {
  parseBenchArgs,
  renderResults,
  scoreScenario,
  type BenchRow,
} from "./bench.js";
import { sequenceTraceEvents } from "./agents/trace.js";
import type { StrategyResult, TraceEventDraft } from "./agents/types.js";
import type { AlertWithService } from "./services/incident-store.js";

function createStore() {
  return new MemoryIncidentStore({
    services: [
      { id: 1, slug: "api-gateway", name: "API Gateway", tier: "tier-1" },
      { id: 2, slug: "checkout", name: "Checkout", tier: "tier-1" },
      { id: 3, slug: "payments", name: "Payments", tier: "tier-1" },
      { id: 4, slug: "inventory", name: "Inventory", tier: "tier-2" },
    ],
    alerts: [
      {
        id: 1,
        serviceId: 1,
        seedKey: "gateway-critical",
        status: "firing",
        severity: "critical",
        title: "Gateway failures",
      },
      {
        id: 2,
        serviceId: 2,
        seedKey: "checkout-latency",
        status: "firing",
        severity: "high",
        title: "Checkout latency",
      },
      {
        id: 3,
        serviceId: 3,
        seedKey: "payments-critical",
        status: "firing",
        severity: "critical",
        title: "Payment errors",
      },
      {
        id: 4,
        serviceId: 4,
        seedKey: "inventory-recovered",
        status: "resolved",
        severity: "low",
        title: "Inventory recovered",
      },
    ],
  });
}

function observationFor(store: MemoryIncidentStore): TraceEventDraft {
  const snapshot = store.snapshot();
  const services = new Map(snapshot.services.map((service) => [service.id, service]));
  const alerts: AlertWithService[] = snapshot.alerts
    .filter(({ status }) => status === "firing")
    .map((alert) => ({
      ...alert,
      service: services.get(alert.serviceId)!,
    }));

  return {
    node: "react", type: "observation",
    observation: {
      tool: "list_alerts",
      result: JSON.stringify(alerts),
    },
  };
}

function result(
  answer: string,
  trace: TraceEventDraft[] = [],
): StrategyResult {
  return {
    answer,
    trace: sequenceTraceEvents(trace),
    metrics: { llmCalls: 2, latencyMs: 12.5, promptTokens: null },
  };
}

test("bench argument parsing defaults to all scenarios and supports filters", () => {
  assert.deepEqual(parseBenchArgs([]), {
    scenarios: ["C1", "C2", "C3"],
    noReplanner: false,
  });
  assert.deepEqual(parseBenchArgs(["--scenario", "C2", "--no-replanner"]), {
    scenarios: ["C2"],
    noReplanner: true,
  });
  assert.deepEqual(parseBenchArgs(["--scenario=C1,C3"]), {
    scenarios: ["C1", "C3"],
    noReplanner: false,
  });
  assert.throws(() => parseBenchArgs(["--scenario", "C4"]), /cenário/i);
  assert.throws(() => parseBenchArgs(["--unknown"]), /unknown/i);
});

test("C1 correctness requires the answer and observed firing-alert state to agree", () => {
  const store = createStore();
  const before = store.snapshot();
  const after = store.snapshot();
  const trace = observationFor(store);

  assert.equal(
    scoreScenario("C1", before, after, result("Há dois alertas críticos disparando.", [trace])),
    true,
  );
  assert.equal(
    scoreScenario("C1", before, after, result("Há três alertas críticos disparando.", [trace])),
    false,
  );
  assert.equal(
    scoreScenario("C1", before, after, result("Há dois alertas críticos disparando.")),
    false,
  );
});

test("C2 correctness is verified from ordered incident creation and first resolution", async () => {
  const store = createStore();
  const before = store.snapshot();
  const checkout = await store.createIncident({
    serviceId: 2,
    title: "SEV2 Checkout",
    severity: "sev2",
  });
  await store.createIncident({
    serviceId: 3,
    title: "SEV2 Payments",
    severity: "sev2",
  });
  await store.createIncident({
    serviceId: 4,
    title: "SEV2 Inventory",
    severity: "sev2",
  });
  await store.resolveIncident(checkout.id);

  assert.equal(
    scoreScenario("C2", before, store.snapshot(), result("Incidentes criados e primeiro resolvido.")),
    true,
  );
});

test("C3 correctness checks the oldest firing alert, its incident, and remaining count", async () => {
  const store = createStore();
  const before = store.snapshot();
  const opened = await store.createIncident({
    serviceId: 1,
    title: "Gateway failures",
    severity: "sev1",
  });

  assert.equal(
    scoreScenario(
      "C3",
      before,
      store.snapshot(),
      result("Abri o incidente; dois outros alertas disparando sobraram.", [
        observationFor(store),
      ]),
    ),
    true,
  );

  const incorrectStore = createStore();
  const incorrectBefore = incorrectStore.snapshot();
  await incorrectStore.createIncident({
    serviceId: 2,
    title: "Checkout latency",
    severity: "sev2",
  });
  assert.equal(
    scoreScenario(
      "C3",
      incorrectBefore,
      incorrectStore.snapshot(),
      result("Dois outros alertas sobraram.", [observationFor(incorrectStore)]),
    ),
    false,
  );
  assert.equal(opened.serviceId, 1);
});

test("bench renders the consolidated table columns and values", () => {
  const rows: BenchRow[] = [
    {
      scenario: "C1 - direto",
      strategy: "react",
      correct: true,
      llmCalls: 2,
      latencyMs: 12.5,
    },
  ];

  const output = renderResults(rows);

  assert.match(output, /cenário\s+\|\s+estratégia\s+\|\s+acerto\s+\|\s+llCalls\s+\|\s+latencyMs/);
  assert.match(output, /C1 - direto\s+\|\s+react\s+\|\s+sim\s+\|\s+2\s+\|\s+12\.50/);
});
