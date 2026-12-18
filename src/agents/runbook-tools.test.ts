import assert from "node:assert/strict";
import test from "node:test";
import { IncidentService } from "../services/incident-service.js";
import { seedMercadinho } from "../store/seed-mercadinho.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { createOpsTools } from "./tools.js";

test("get_runbook returns only the requested service or an explicit not-found result", async (context) => {
  const store = new SqliteOpsStore(":memory:");
  context.after(() => store.close());
  seedMercadinho(store);
  const tools = createOpsTools(new IncidentService(store));
  const getRunbook = tools.find((candidate) => candidate.name === "get_runbook");

  assert.ok(getRunbook);
  const checkout = JSON.parse(
    String(await getRunbook.invoke({ service: "checkout" })),
  ) as { serviceSlug: string; content: string };
  assert.equal(checkout.serviceSlug, "checkout");
  assert.match(checkout.content, /checkout/i);
  const payments = JSON.parse(
    String(await getRunbook.invoke({ service: "payments" })),
  ) as { serviceSlug: string; content: string };
  assert.equal(payments.serviceSlug, "payments");
  assert.notEqual(payments.content, checkout.content);
  assert.match(
    String(await getRunbook.invoke({ service: "unknown" })),
    /not found|not available/i,
  );
});
