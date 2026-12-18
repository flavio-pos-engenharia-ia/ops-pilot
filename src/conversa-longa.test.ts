import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import test from "node:test";
import { z } from "zod";
import {
  parseLongConversationArgs,
  runLongConversation,
} from "./conversa-longa.js";

type MockHandler = (
  request: IncomingMessage,
  response: ServerResponse,
) => void;

async function startMockServer(handler: MockHandler) {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Mock server did not bind to a TCP port");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function sendJson(
  response: ServerResponse,
  payload: unknown,
  status = 200,
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(payload));
}

test("long conversation arguments default and validate turn count and URL", () => {
  assert.deepEqual(parseLongConversationArgs([], {}), {
    turns: 5,
    baseUrl: "http://localhost:3000",
  });
  assert.deepEqual(
    parseLongConversationArgs(["3"], {
      OPSPILOT_BASE_URL: "http://127.0.0.1:4000",
    }),
    {
      turns: 3,
      baseUrl: "http://127.0.0.1:4000",
    },
  );
  assert.throws(() => parseLongConversationArgs(["0"], {}));
  assert.throws(() => parseLongConversationArgs(["1", "2"], {}));
  assert.throws(() =>
    parseLongConversationArgs(["2"], { OPSPILOT_BASE_URL: "file:///tmp" }),
  );
});

test("long conversation prints each turn's usage and reuses the conversation ID", async () => {
  const promptTokens = [17, null, 31] as const;
  const requests: Record<string, unknown>[] = [];
  const server = await startMockServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      const parsed = z.record(z.string(), z.unknown()).parse(JSON.parse(body));
      requests.push(parsed);
      const turn = requests.length - 1;
      sendJson(response, {
        conversationId: "conversation-a",
        answer: `answer-${turn + 1}`,
        metrics: {
          llmCalls: 1,
          latencySeconds: 0.1,
          historyMessages: turn * 2,
          promptTokens: promptTokens[turn],
          contextBreakdown: {
            instructions: 33,
            memories: 0,
            history: turn,
            userMessage: 5,
          },
        },
      });
    });
  });

  try {
    const output: string[] = [];
    await runLongConversation(
      { turns: 3, baseUrl: server.baseUrl },
      { writeLine: (line) => output.push(line) },
    );

    assert.deepEqual(output, [
      "Turno 1: promptTokens=17",
      "Turno 2: promptTokens=indisponível",
      "Turno 3: promptTokens=31",
    ]);
    assert.equal(requests.length, 3);
    assert.equal("conversationId" in (requests[0] ?? {}), false);
    assert.equal(requests[1]?.conversationId, "conversation-a");
    assert.equal(requests[2]?.conversationId, "conversation-a");
  } finally {
    await server.close();
  }
});

test("long conversation rejects unsuccessful and invalid API responses", async () => {
  const unsuccessfulServer = await startMockServer((_request, response) => {
    sendJson(response, { error: "unavailable" }, 503);
  });
  try {
    await assert.rejects(
      runLongConversation(
        { turns: 1, baseUrl: unsuccessfulServer.baseUrl },
        { writeLine() {} },
      ),
      /HTTP 503/,
    );
  } finally {
    await unsuccessfulServer.close();
  }

  const invalidServer = await startMockServer((_request, response) => {
    sendJson(response, {
      conversationId: "conversation-a",
      answer: "answer",
      metrics: { promptTokens: "estimated" },
    });
  });
  try {
    await assert.rejects(
      runLongConversation(
        { turns: 1, baseUrl: invalidServer.baseUrl },
        { writeLine() {} },
      ),
      z.ZodError,
    );
  } finally {
    await invalidServer.close();
  }
});
