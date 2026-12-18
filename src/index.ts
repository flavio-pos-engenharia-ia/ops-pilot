import { pathToFileURL } from "node:url";
import { startServer } from "./http/server.js";

async function main(): Promise<void> {
  const runningServer = await startServer();
  console.log(`OpsPilot listening on port ${runningServer.port}`);
  let closing = false;

  const shutdown = () => {
    if (closing) {
      return;
    }
    closing = true;
    void runningServer.close().catch((error: unknown) => {
      const name = error instanceof Error ? error.name : "UnknownError";
      console.error(`HTTP server shutdown failed: ${name}`);
      process.exitCode = 1;
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main().catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "UnknownError";
    console.error(`HTTP server failed to start: ${name}`);
    process.exitCode = 1;
  });
}