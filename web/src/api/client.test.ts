import assert from "node:assert/strict";
import test from "node:test";
import {
  WarRoomApiError,
  decideApproval,
  fetchRequestTrace,
  sendChat,
} from "./client.ts";

test("sendChat posts to normalized /chat URL with requireApproval=true and parses 200 OK", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;

  const fakeFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        requestId: "req-200",
        conversationId: "conv-1",
        answer: "2 alertas firing no checkout.",
        metrics: {
          llmCalls: 2,
          latencySeconds: 0.512,
          historyMessages: 0,
          promptTokens: 210,
          modelUsed: "openai/gpt-4o-mini",
          contextBreakdown: {
            instructions: 80,
            memories: 0,
            history: 0,
            userMessage: 14,
          },
        },
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": "req-200",
        },
      },
    );
  };

  const outcome = await sendChat(
    {
      apiBaseUrl: "http://localhost:3000///",
      userId: "operator-war-room",
      message: "Listar alertas ativos",
    },
    fakeFetch,
  );

  assert.equal(capturedUrl, "http://localhost:3000/chat");
  assert.equal(capturedInit?.method, "POST");
  const parsedBody = JSON.parse(String(capturedInit?.body));
  assert.equal(parsedBody.requireApproval, true);
  assert.equal(outcome.httpStatus, 200);
  if (outcome.httpStatus === 200) {
    assert.equal(outcome.payload.requestId, "req-200");
    assert.equal(outcome.payload.answer, "2 alertas firing no checkout.");
  }
});

test("sendChat parses 202 Accepted into pending_approval outcome and falls back to X-Request-Id header if needed", async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        approvalId: "appr-202",
        conversationId: "conv-202",
        action: {
          tool: "open_incident",
          summary: "Abrir incidente SEV1 em checkout",
          args: { service: "checkout", severity: "sev1", title: "Erro 502" },
        },
      }),
      {
        status: 202,
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": "req-from-header",
        },
      },
    );

  const outcome = await sendChat(
    {
      apiBaseUrl: "http://localhost:3000",
      userId: "operator-war-room",
      message: "Abra incidente sev1 em checkout",
    },
    fakeFetch,
  );

  assert.equal(outcome.httpStatus, 202);
  if (outcome.httpStatus === 202) {
    assert.equal(outcome.payload.approvalId, "appr-202");
    assert.equal(outcome.payload.requestId, "req-from-header");
    assert.equal(outcome.payload.action.tool, "open_incident");
  }
});

test("fetchRequestTrace loads and orders trace events from GET /requests/:id", async () => {
  let capturedUrl = "";
  const fakeFetch: typeof fetch = async (input) => {
    capturedUrl = String(input);
    return new Response(
      JSON.stringify({
        requestId: "req-10",
        conversationId: "conv-1",
        createdAt: "2026-12-18T00:10:00.000Z",
        metrics: {
          llmCalls: 1,
          latencySeconds: 0.25,
          historyMessages: 0,
          promptTokens: 90,
          modelUsed: "openai/gpt-4o-mini",
          contextBreakdown: {
            instructions: 60,
            memories: 0,
            history: 0,
            userMessage: 10,
          },
        },
        trace: [
          { sequence: 2, node: "response", type: "answer", content: "Ok" },
          {
            sequence: 1,
            node: "router",
            type: "route",
            route: "react",
            source: "automatic",
            reason: "Direto",
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const record = await fetchRequestTrace(
    { apiBaseUrl: "http://localhost:3000/", requestId: "req-10" },
    fakeFetch,
  );

  assert.equal(capturedUrl, "http://localhost:3000/requests/req-10");
  assert.deepEqual(
    record.trace.map((item) => item.sequence),
    [1, 2],
  );
});

test("decideApproval posts approve/deny to /chat/approvals/:id and sanitizes HTTP errors", async () => {
  let capturedUrl = "";
  const okFetch: typeof fetch = async (input) => {
    capturedUrl = String(input);
    return new Response(
      JSON.stringify({
        status: "approved",
        approvalId: "appr-9",
        requestId: "req-9",
        conversationId: "conv-9",
        answer: "Incidente #9 criado.",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const result = await decideApproval(
    {
      apiBaseUrl: "http://localhost:3000",
      approvalId: "appr-9",
      userId: "operator-war-room",
      decision: "approve",
    },
    okFetch,
  );
  assert.equal(capturedUrl, "http://localhost:3000/chat/approvals/appr-9");
  assert.equal(result.status, "approved");

  const failingFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: "MODEL_UNAVAILABLE",
          message: "Language model is temporarily unavailable",
        },
      }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": "req-err-503",
        },
      },
    );

  await assert.rejects(
    () =>
      sendChat(
        {
          apiBaseUrl: "http://localhost:3000",
          userId: "operator-war-room",
          message: "Teste de falha",
        },
        failingFetch,
      ),
    (error: unknown) => {
      assert.ok(error instanceof WarRoomApiError);
      assert.equal(error.status, 503);
      assert.equal(error.requestId, "req-err-503");
      assert.doesNotMatch(error.userMessage, /stack|Error:/i);
      return true;
    },
  );
});
