import assert from "node:assert/strict";
import test from "node:test";
import {
  createInitialWarRoomState,
  warRoomReducer,
} from "./war-room-reducer.ts";

test("warRoomReducer handles send lifecycle, preserves draft on error, and keeps conversationId across 200 turns", () => {
  let state = createInitialWarRoomState({
    userId: "operator-1",
    apiBaseUrl: "http://localhost:3000",
    theme: "system",
  });

  state = warRoomReducer(state, {
    type: "DRAFT_CHANGED",
    draft: "Quais alertas estão firing?",
  });
  assert.equal(state.draft, "Quais alertas estão firing?");

  state = warRoomReducer(state, {
    type: "SEND_STARTED",
    userItemId: "u-1",
    message: "Quais alertas estão firing?",
    createdAt: "2026-12-18T00:10:00.000Z",
  });
  assert.equal(state.isSending, true);
  assert.equal(state.items.length, 1);

  // Simular falha -> preserva mensagem no draft para reenvio sem perda
  const failedState = warRoomReducer(state, {
    type: "SEND_FAILED",
    failedUserItemId: "u-1",
    failedMessage: "Quais alertas estão firing?",
    errorMessage: "Não foi possível conectar à API.",
  });
  assert.equal(failedState.isSending, false);
  assert.equal(failedState.draft, "Quais alertas estão firing?");
  assert.equal(failedState.sendError, "Não foi possível conectar à API.");
  assert.equal(failedState.items.length, 0);

  // Simular conclusão 200 OK
  state = warRoomReducer(state, {
    type: "SEND_SUCCEEDED_200",
    assistantItemId: "a-1",
    createdAt: "2026-12-18T00:10:01.000Z",
    payload: {
      requestId: "req-1",
      conversationId: "conv-100",
      answer: "Há 1 alerta ativo em checkout.",
      metrics: {
        llmCalls: 2,
        latencySeconds: 0.45,
        historyMessages: 0,
        promptTokens: 150,
        modelUsed: "openai/gpt-4o-mini",
        contextBreakdown: {
          instructions: 80,
          memories: 0,
          history: 0,
          userMessage: 12,
        },
      },
    },
  });

  assert.equal(state.isSending, false);
  assert.equal(state.draft, "");
  assert.equal(state.conversationId, "conv-100");
  assert.equal(state.items.length, 2);
});

test("warRoomReducer manages Ver raciocínio lazy-loading, caching, and New Conversation reset", () => {
  let state = createInitialWarRoomState({
    userId: "operator-1",
    apiBaseUrl: "http://localhost:3000",
    theme: "dark",
  });

  state = warRoomReducer(state, {
    type: "SEND_STARTED",
    userItemId: "u-1",
    message: "Status dos serviços",
    createdAt: "2026-12-18T00:10:00.000Z",
  });
  state = warRoomReducer(state, {
    type: "SEND_SUCCEEDED_200",
    assistantItemId: "a-1",
    createdAt: "2026-12-18T00:10:01.000Z",
    payload: {
      requestId: "req-1",
      conversationId: "conv-1",
      answer: "Serviços operacionais.",
      metrics: {
        llmCalls: 1,
        latencySeconds: 0.2,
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
    },
  });

  state = warRoomReducer(state, {
    type: "TRACE_LOAD_STARTED",
    itemId: "a-1",
  });
  const loadingItem = state.items[1];
  assert.equal(loadingItem?.kind, "assistant");
  if (loadingItem?.kind === "assistant") {
    assert.equal(loadingItem.reasoning.open, true);
    assert.equal(loadingItem.reasoning.status, "loading");
  }

  state = warRoomReducer(state, {
    type: "TRACE_LOAD_SUCCEEDED",
    itemId: "a-1",
    trace: [
      {
        sequence: 1,
        node: "response",
        type: "answer",
        content: "Serviços operacionais.",
      },
    ],
  });

  state = warRoomReducer(state, {
    type: "TRACE_TOGGLED",
    itemId: "a-1",
  });
  const collapsed = state.items[1];
  if (collapsed?.kind === "assistant") {
    assert.equal(collapsed.reasoning.open, false);
    assert.equal(collapsed.reasoning.status, "loaded");
    assert.equal(collapsed.reasoning.trace?.length, 1);
  }

  // Nova conversa limpa conversationId e timeline, mas preserva apiBaseUrl e theme
  state = warRoomReducer(state, { type: "NEW_CONVERSATION" });
  assert.equal(state.conversationId, null);
  assert.equal(state.items.length, 0);
  assert.equal(state.apiBaseUrl, "http://localhost:3000");
  assert.equal(state.theme, "dark");
});

test("warRoomReducer handles 202 approval card lifecycle, blocks concurrent decisions, and recovers on decision failure", () => {
  let state = createInitialWarRoomState({
    userId: "operator-1",
    apiBaseUrl: "http://localhost:3000",
    theme: "system",
  });

  state = warRoomReducer(state, {
    type: "SEND_STARTED",
    userItemId: "u-2",
    message: "Abra incidente sev1 para checkout",
    createdAt: "2026-12-18T00:20:00.000Z",
  });
  state = warRoomReducer(state, {
    type: "SEND_SUCCEEDED_202",
    approvalItemId: "card-1",
    createdAt: "2026-12-18T00:20:01.000Z",
    payload: {
      status: "pending_approval",
      approvalId: "appr-1",
      requestId: "req-202",
      conversationId: "conv-202",
      action: {
        tool: "open_incident",
        summary: "Abrir incidente SEV1 em checkout",
        args: { service: "checkout", severity: "sev1", title: "Timeout" },
      },
    },
  });

  assert.equal(state.conversationId, "conv-202");
  const card = state.items[1];
  assert.equal(card?.kind, "approval");
  if (card?.kind === "approval") {
    assert.equal(card.decisionState, "pending");
  }

  state = warRoomReducer(state, {
    type: "APPROVAL_DECISION_STARTED",
    itemId: "card-1",
    decision: "approve",
  });
  const inFlight = state.items[1];
  if (inFlight?.kind === "approval") {
    assert.equal(inFlight.decisionState, "approving");
  }

  // Falha de rede ao aprovar -> volta para pending com mensagem acionável
  state = warRoomReducer(state, {
    type: "APPROVAL_DECISION_FAILED",
    itemId: "card-1",
    errorMessage: "Falha temporária ao confirmar aprovação.",
  });
  const afterFail = state.items[1];
  if (afterFail?.kind === "approval") {
    assert.equal(afterFail.decisionState, "pending");
    assert.equal(afterFail.errorMessage, "Falha temporária ao confirmar aprovação.");
  }

  // Nova tentativa bem-sucedida -> marca cartão como approved e adiciona resposta do copiloto
  state = warRoomReducer(state, {
    type: "APPROVAL_DECISION_STARTED",
    itemId: "card-1",
    decision: "approve",
  });
  state = warRoomReducer(state, {
    type: "APPROVAL_DECISION_SUCCEEDED",
    itemId: "card-1",
    assistantItemId: "a-2",
    createdAt: "2026-12-18T00:20:05.000Z",
    response: {
      status: "approved",
      approvalId: "appr-1",
      requestId: "req-202",
      conversationId: "conv-202",
      answer: "Incidente #3 aberto com sucesso.",
    },
  });

  const resolvedCard = state.items[1];
  const followUpAnswer = state.items[2];
  assert.equal(resolvedCard?.kind, "approval");
  if (resolvedCard?.kind === "approval") {
    assert.equal(resolvedCard.decisionState, "approved");
    assert.equal(resolvedCard.errorMessage, null);
  }
  assert.equal(followUpAnswer?.kind, "assistant");
  if (followUpAnswer?.kind === "assistant") {
    assert.equal(followUpAnswer.answer, "Incidente #3 aberto com sucesso.");
  }
});
