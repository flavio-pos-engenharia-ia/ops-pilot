import assert from "node:assert/strict";
import test from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { connectToMcpServer } from "./test-helpers.js";

type ToolCallResult = Awaited<ReturnType<Client["callTool"]>>;

function textContent(result: ToolCallResult): string {
  if (!("content" in result) || !Array.isArray(result.content)) {
    throw new Error("Incident tool returned a task instead of tool content");
  }
  const item = result.content.find(
    (content: unknown): content is { type: "text"; text: string } =>
      content !== null &&
      typeof content === "object" &&
      "type" in content &&
      content.type === "text" &&
      "text" in content &&
      typeof content.text === "string",
  );
  if (!item) {
    throw new Error("Incident tool did not return text content");
  }
  return item.text;
}

test("incident tools create and resolve incidents and return explicit domain errors", async (context) => {
  const { client, close } = await connectToMcpServer();
  context.after(close);

  const invalidInput = await client.callTool({
    name: "open_incident",
    arguments: {
      title: "   ",
      service: "payments",
      severity: "high",
    },
  });
  assert.equal(invalidInput.isError, true);
  assert.match(textContent(invalidInput), /too small|at least|required/i);

  const openedResult = await client.callTool({
    name: "open_incident",
    arguments: {
      title: "MCP incident integration test",
      service: "payments",
      severity: "critical",
    },
  });
  assert.notEqual(openedResult.isError, true);
  const opened = JSON.parse(textContent(openedResult)) as {
    id: number;
    status: string;
    severity: string;
  };
  assert.equal(opened.status, "open");
  assert.equal(opened.severity, "sev1");

  const resolvedResult = await client.callTool({
    name: "resolve_incident",
    arguments: { id: opened.id },
  });
  assert.notEqual(resolvedResult.isError, true);
  const resolved = JSON.parse(textContent(resolvedResult)) as {
    id: number;
    status: string;
  };
  assert.equal(resolved.id, opened.id);
  assert.equal(resolved.status, "resolved");

  const unknownService = await client.callTool({
    name: "open_incident",
    arguments: {
      title: "Unknown service test",
      service: "missing-service",
      severity: "high",
    },
  });
  assert.equal(unknownService.isError, true);
  assert.match(textContent(unknownService), /was not found/i);

  const unknownIncident = await client.callTool({
    name: "resolve_incident",
    arguments: { id: 999_999 },
  });
  assert.equal(unknownIncident.isError, true);
  assert.match(textContent(unknownIncident), /was not found/i);
});
