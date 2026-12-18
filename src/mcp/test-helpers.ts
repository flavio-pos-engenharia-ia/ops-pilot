import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export interface RunningMcpClient {
  client: Client;
  close(): Promise<void>;
}

export async function connectToMcpServer(): Promise<RunningMcpClient> {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-mcp-"));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", "src/mcp/server.ts"],
    cwd: process.cwd(),
    env: { OPSPILOT_DB: join(directory, "opspilot.db") },
    stderr: "pipe",
  });
  const client = new Client({ name: "opspilot-test-client", version: "1.0.0" });

  try {
    await client.connect(transport);
  } catch (error) {
    try {
      await transport.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    throw error;
  }

  return {
    client,
    async close() {
      try {
        await client.close();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
