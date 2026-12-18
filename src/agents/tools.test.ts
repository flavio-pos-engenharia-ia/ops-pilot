import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { IncidentService } from "../services/incident-service.js";
import { seedMercadinho } from "../store/seed-mercadinho.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { createOpsTools, createRuntimeOpsTools } from "./tools.js";

function createTools(fetchImpl: typeof fetch = fetch) {
  const store = new SqliteOpsStore(":memory:", () => new Date("2026-01-01T00:00:00.000Z"));
  seedMercadinho(store);

  return { store, tools: createOpsTools(new IncidentService(store), fetchImpl) };
}

test("check_provider_status defaults to GitHub and supports Cloudflare", async (context) => {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    const payload = url.includes("cloudflare")
      ? {
          status: {
            indicator: "minor",
            description: "Partially Degraded Service",
          },
        }
      : {
          status: {
            indicator: "none",
            description: "All Systems Operational",
          },
        };
    return new Response(JSON.stringify(payload), { status: 200 });
  };
  const { tools, store } = createTools(fetchImpl);
  context.after(() => store.close());
  const providerStatus = tools.find((candidate) => candidate.name === "check_provider_status");

  assert.ok(providerStatus);
  assert.equal(providerStatus.schema.parse({}).provider, "github");
  assert.match(providerStatus.schema.shape.provider.description ?? "", /github.*cloudflare/i);
  assert.match(providerStatus.description, /suspeita.*extern/i);
  assert.equal(String(await providerStatus.invoke({})), "none - All Systems Operational");
  assert.equal(
    String(await providerStatus.invoke({ provider: "cloudflare" })),
    "minor - Partially Degraded Service",
  );
  assert.deepEqual(requests, [
    "https://www.githubstatus.com/api/v2/status.json",
    "https://www.cloudflarestatus.com/api/v2/status.json",
  ]);
});

test("check_provider_status retries one timeout or network failure", async (context) => {
  const transientFailures: Error[] = [
    new DOMException("The operation timed out", "TimeoutError"),
    new TypeError("Network unavailable"),
  ];

  for (const failure of transientFailures) {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        throw failure;
      }
      return new Response(
        JSON.stringify({
          status: { indicator: "none", description: "All Systems Operational" },
        }),
        { status: 200 },
      );
    };
    const { tools, store } = createTools(fetchImpl);
    context.after(() => store.close());
    const providerStatus = tools.find(
      (candidate) => candidate.name === "check_provider_status",
    );

    assert.ok(providerStatus);
    assert.equal(
      String(await providerStatus.invoke({})),
      "none - All Systems Operational",
    );
    assert.equal(calls, 2);
  }
});

test("check_provider_status retries HTTP 5xx once and returns a readable final error", async (context) => {
  let successfulRetryCalls = 0;
  const successfulRetryFetch: typeof fetch = async () => {
    successfulRetryCalls += 1;
    return successfulRetryCalls === 1
      ? new Response(null, { status: 503 })
      : new Response(
          JSON.stringify({
            status: { indicator: "none", description: "All Systems Operational" },
          }),
          { status: 200 },
        );
  };
  const first = createTools(successfulRetryFetch);
  context.after(() => first.store.close());
  const firstTool = first.tools.find(
    (candidate) => candidate.name === "check_provider_status",
  );

  assert.ok(firstTool);
  assert.equal(
    String(await firstTool.invoke({})),
    "none - All Systems Operational",
  );
  assert.equal(successfulRetryCalls, 2);

  let failedRetryCalls = 0;
  const failedRetryFetch: typeof fetch = async () => {
    failedRetryCalls += 1;
    return new Response(null, { status: 503 });
  };
  const second = createTools(failedRetryFetch);
  context.after(() => second.store.close());
  const secondTool = second.tools.find(
    (candidate) => candidate.name === "check_provider_status",
  );
  let finalResult: unknown;

  assert.ok(secondTool);
  await assert.doesNotReject(async () => {
    finalResult = await secondTool.invoke({});
  });
  assert.match(String(finalResult), /github.*503/i);
  assert.match(String(finalResult), /alertas internos.*plantonista/i);
  assert.equal(failedRetryCalls, 2);
});

test("check_provider_status does not retry non-5xx or invalid responses", async (context) => {
  const cases: Array<{
    response: () => Response;
    expected: RegExp;
  }> = [
    {
      response: () => new Response(null, { status: 404 }),
      expected: /HTTP 404/i,
    },
    {
      response: () => new Response("{invalid json", { status: 200 }),
      expected: /JSON inválido|resposta inválida/i,
    },
    {
      response: () =>
        new Response(JSON.stringify({ status: { indicator: 1, description: null } }), {
          status: 200,
        }),
      expected: /resposta inválida/i,
    },
  ];

  for (const { response, expected } of cases) {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return response();
    };
    const { tools, store } = createTools(fetchImpl);
    context.after(() => store.close());
    const providerStatus = tools.find(
      (candidate) => candidate.name === "check_provider_status",
    );
    let result: unknown;

    assert.ok(providerStatus);
    await assert.doesNotReject(async () => {
      result = await providerStatus.invoke({});
    });
    assert.match(String(result), expected);
    assert.equal(calls, 1);
  }
});

test("list_alerts defaults to firing and accepts all statuses", async (context) => {
  const { tools, store } = createTools();
  context.after(() => store.close());
  const listAlerts = tools.find((candidate) => candidate.name === "list_alerts");

  assert.ok(listAlerts);
  const firing = JSON.parse(String(await listAlerts.invoke({}))) as unknown[];
  const all = JSON.parse(String(await listAlerts.invoke({ status: "all" }))) as unknown[];

  assert.equal(firing.length, 3);
  assert.equal(all.length, 6);
});

test("tools reject invalid arguments and delegate incident operations", async (context) => {
  const { tools, store } = createTools();
  context.after(() => store.close());
  const listAlerts = tools.find((candidate) => candidate.name === "list_alerts");
  const openIncident = tools.find((candidate) => candidate.name === "open_incident");
  const resolveIncident = tools.find((candidate) => candidate.name === "resolve_incident");

  assert.ok(listAlerts && openIncident && resolveIncident);
  assert.throws(() => listAlerts.schema.parse({ status: "unknown" }));

  const created = JSON.parse(
    String(
      await openIncident.invoke({
        title: "Payment requests failing",
        service: "payments",
        severity: "critical",
      }),
    ),
  ) as { id: number; status: string };
  assert.equal(created.status, "open");

  const resolved = JSON.parse(
    String(await resolveIncident.invoke({ id: created.id })),
  ) as { status: string };
  assert.equal(resolved.status, "resolved");
});

test("incident and runbook tools expose described filters and explicit lookups", async (context) => {
  const { tools, store } = createTools();
  context.after(() => store.close());
  const listIncidents = tools.find((candidate) => candidate.name === "list_incidents");
  const openIncident = tools.find((candidate) => candidate.name === "open_incident");
  const getRunbook = tools.find((candidate) => candidate.name === "get_runbook");

  assert.ok(listIncidents && openIncident && getRunbook);
  assert.throws(() => listIncidents.schema.parse({ status: "firing" }));
  assert.throws(() => getRunbook.schema.parse({ service: "" }));
  const opened = JSON.parse(
    String(
      await openIncident.invoke({
        title: "Payment requests failing",
        service: "payments",
        severity: "high",
      }),
    ),
  ) as { id: number; severity: string };
  assert.equal(opened.severity, "sev2");
  const open = JSON.parse(String(await listIncidents.invoke({}))) as Array<{ status: string }>;
  assert.equal(open.length, 6);
  assert.equal(open.filter(({ status }) => status !== "open").length, 0);
  const resolved = JSON.parse(
    String(await listIncidents.invoke({ status: "resolved" })),
  ) as Array<{ status: string }>;
  assert.equal(resolved.length, 2);
  assert.equal(resolved.every(({ status }) => status === "resolved"), true);
  assert.equal(
    (JSON.parse(
      String(await listIncidents.invoke({ status: "all" })),
    ) as unknown[]).length,
    8,
  );
  assert.match(String(await getRunbook.invoke({ service: "unknown" })), /not found/i);
});

test("runtime validates its database path and persists seeded and new data", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-runtime-"));
  context.after(async () => rm(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "runtime.db");

  assert.throws(
    () => createRuntimeOpsTools({ OPSPILOT_DB: " " }),
    /Too small|too small/i,
  );
  const firstRuntime = createRuntimeOpsTools({ OPSPILOT_DB: databasePath });
  const openIncident = firstRuntime.tools.find(
    (candidate) => candidate.name === "open_incident",
  );
  assert.ok(openIncident);
  const created = JSON.parse(
    String(
      await openIncident.invoke({
        title: "Runtime persistence check",
        service: "payments",
        severity: "sev2",
      }),
    ),
  ) as { id: number };
  firstRuntime.close();

  const secondRuntime = createRuntimeOpsTools({ OPSPILOT_DB: databasePath });
  try {
    const listIncidents = secondRuntime.tools.find(
      (candidate) => candidate.name === "list_incidents",
    );
    assert.ok(listIncidents);
    const incidents = JSON.parse(
      String(await listIncidents.invoke({ status: "all" })),
    ) as Array<{ id: number; title: string }>;
    assert.ok(
      incidents.some(
        ({ id, title }) => id === created.id && title === "Runtime persistence check",
      ),
    );
  } finally {
    secondRuntime.close();
  }
});
