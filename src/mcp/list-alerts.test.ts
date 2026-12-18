import assert from "node:assert/strict";
import test from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { connectToMcpServer } from "./test-helpers.js";

type ToolCallResult = Awaited<ReturnType<Client["callTool"]>>;

function parseAlerts(result: ToolCallResult) {
  if (!("content" in result) || !Array.isArray(result.content)) {
    throw new Error("list_alerts returned a task instead of tool content");
  }
  assert.notEqual("isError" in result ? result.isError : undefined, true);
  const text = result.content.find(
    (item: unknown): item is { type: "text"; text: string } =>
      item !== null &&
      typeof item === "object" &&
      "type" in item &&
      item.type === "text" &&
      "text" in item &&
      typeof item.text === "string",
  );
  if (!text) {
    throw new Error("list_alerts did not return JSON text content");
  }
  return JSON.parse(text.text) as Array<{ status: string }>;
}

test("list_alerts returns existing default and explicit status-filter results", async (context) => {
  const { client, close } = await connectToMcpServer();
  context.after(close);

  const firing = parseAlerts(
    await client.callTool({ name: "list_alerts", arguments: {} }),
  );
  const all = parseAlerts(
    await client.callTool({
      name: "list_alerts",
      arguments: { status: "all" },
    }),
  );

  assert.equal(firing.length, 3);
  assert.equal(firing.every(({ status }) => status === "firing"), true);
  assert.equal(all.length, 6);
});
