import assert from "node:assert/strict";
import test from "node:test";
import { connectToMcpServer } from "./test-helpers.js";

test("MCP server identifies as opspilot and lists only its existing incident tools", async (context) => {
  const { client, close } = await connectToMcpServer();
  context.after(close);

  assert.deepEqual(client.getServerVersion(), {
    name: "opspilot",
    version: "1.0.0",
  });

  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map(({ name }) => name).sort(),
    ["list_alerts", "open_incident", "resolve_incident"],
  );

  const schemas = new Map(
    tools.map(({ name, description, inputSchema }) => [
      name,
      { description, properties: Object.keys(inputSchema.properties ?? {}).sort() },
    ]),
  );
  assert.ok(schemas.get("list_alerts")?.description);
  assert.deepEqual(schemas.get("list_alerts")?.properties, ["status"]);
  assert.ok(schemas.get("open_incident")?.description);
  assert.deepEqual(schemas.get("open_incident")?.properties, [
    "service",
    "severity",
    "title",
  ]);
  assert.ok(schemas.get("resolve_incident")?.description);
  assert.deepEqual(schemas.get("resolve_incident")?.properties, ["id"]);
});
