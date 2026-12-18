import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createOpsTools, createRuntimeOpsTools } from "../agents/tools.js";

const exposedToolNames = [
  "list_alerts",
  "open_incident",
  "resolve_incident",
] as const;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return "Unexpected tool failure";
}

async function handleToolCall(
  name: string,
  invoke: () => Promise<unknown>,
): Promise<{ content: [{ type: "text"; text: string }]; isError?: true }> {
  try {
    const result = await invoke();
    const text = typeof result === "string" ? result : JSON.stringify(result);
    if (text === undefined) {
      throw new Error("Tool returned a result that could not be serialized");
    }
    return { content: [{ type: "text", text }] };
  } catch (error) {
    console.error(`${name} failed: ${errorName(error)}`);
    return {
      content: [{ type: "text", text: errorMessage(error) }],
      isError: true,
    };
  }
}

async function main(): Promise<void> {
  let runtime: ReturnType<typeof createRuntimeOpsTools> | undefined;
  let runtimeClosed = false;
  const closeRuntime = () => {
    if (runtime && !runtimeClosed) {
      runtimeClosed = true;
      runtime.close();
    }
  };

  try {
    runtime = createRuntimeOpsTools();
    const server = new McpServer({ name: "opspilot", version: "1.0.0" });
    const [listAlerts, openIncident, resolveIncident] = runtime.tools;
    const selectedTools = [listAlerts, openIncident, resolveIncident];

    for (const [index, opsTool] of selectedTools.entries()) {
      const expectedName = exposedToolNames[index];
      if (opsTool.name !== expectedName) {
        throw new Error(`Required OpsPilot tool '${expectedName}' is not configured`);
      }
    }
    server.registerTool(
      listAlerts.name,
      {
        description: listAlerts.description,
        inputSchema: listAlerts.schema,
      },
      (input) =>
        handleToolCall(listAlerts.name, () =>
          listAlerts.invoke(listAlerts.schema.parse(input)),
        ),
    );
    server.registerTool(
      openIncident.name,
      {
        description: openIncident.description,
        inputSchema: openIncident.schema,
      },
      (input) =>
        handleToolCall(openIncident.name, () =>
          openIncident.invoke(openIncident.schema.parse(input)),
        ),
    );
    server.registerTool(
      resolveIncident.name,
      {
        description: resolveIncident.description,
        inputSchema: resolveIncident.schema,
      },
      (input) =>
        handleToolCall(resolveIncident.name, () =>
          resolveIncident.invoke(resolveIncident.schema.parse(input)),
        ),
    );

    server.server.onclose = closeRuntime;
    let shutdownStarted = false;
    const shutdown = () => {
      if (shutdownStarted) {
        return;
      }
      shutdownStarted = true;
      void server.close().catch((error: unknown) => {
        console.error(`MCP server shutdown failed: ${errorName(error)}`);
        process.exitCode = 1;
        closeRuntime();
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

    await server.connect(new StdioServerTransport());
    console.error("opspilot MCP server: pronto (stdio)");
  } catch (error) {
    closeRuntime();
    console.error(`MCP server failed to start: ${errorName(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
