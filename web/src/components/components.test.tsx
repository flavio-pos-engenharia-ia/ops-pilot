import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiSettingsDialog } from "./ApiSettingsDialog.tsx";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { ChatComposer } from "./ChatComposer.tsx";
import { EmptyWarRoomState } from "./EmptyWarRoomState.tsx";
import { HeaderBar } from "./HeaderBar.tsx";
import { MessageTurn } from "./MessageTurn.tsx";
import { TracePanel } from "./TracePanel.tsx";
import {
  API_BASE_URL_STORAGE_KEY,
  loadApiBaseUrl,
  resetApiBaseUrl,
  saveApiBaseUrl,
  type KeyValueStorage,
} from "../state/storage.ts";
import type { TraceEvent } from "../schemas/api.ts";

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test("EmptyWarRoomState and ChatComposer render informative empty state and preserve draft with accessible error alert", () => {
  const emptyHtml = renderToStaticMarkup(
    <EmptyWarRoomState onSelectPrompt={() => {}} />,
  );
  assert.match(emptyHtml, /War Room/i);
  assert.match(emptyHtml, /alertas/i);
  assert.match(emptyHtml, /<button/i);

  const composerHtml = renderToStaticMarkup(
    <ChatComposer
      draft="Investigar latência no checkout"
      isSending={false}
      errorMessage="Falha de conexão com a API do OpsPilot."
      onDraftChange={() => {}}
      onSubmit={() => {}}
      onRetry={() => {}}
    />,
  );
  assert.match(composerHtml, /<label/i);
  assert.match(composerHtml, /Investigar latência no checkout/);
  assert.match(composerHtml, /role="alert"/);
  assert.match(composerHtml, /Tentar novamente/);
});

test("TracePanel renders distinct typed representations for all 10 TraceEvent variants in sequence order", () => {
  const allTenEvents: TraceEvent[] = [
    {
      sequence: 10,
      node: "response",
      type: "answer",
      content: "Diagnóstico concluído com sucesso.",
    },
    {
      sequence: 1,
      node: "context",
      type: "context",
      contextBreakdown: {
        instructions: 95,
        memories: 15,
        history: 40,
        userMessage: 18,
      },
    },
    {
      sequence: 2,
      node: "context",
      type: "summarize",
      messageCount: 8,
    },
    {
      sequence: 3,
      node: "router",
      type: "route",
      route: "plan-and-execute",
      source: "automatic",
      reason: "Múltiplas etapas dependentes.",
    },
    {
      sequence: 4,
      node: "plan-and-execute",
      type: "fallback",
      fromModel: "openai/gpt-4o",
      toModel: "openai/gpt-4o-mini",
      reason: "Timeout no modelo primário",
    },
    {
      sequence: 5,
      node: "plan-and-execute",
      type: "plan",
      steps: ["Consultar alertas ativos", "Verificar runbook de checkout"],
    },
    {
      sequence: 6,
      node: "react",
      type: "thought",
      content: "Preciso listar os alertas firing antes de recomendar ação.",
    },
    {
      sequence: 7,
      node: "react",
      type: "action",
      action: {
        tool: "list_alerts",
        args: { status: "firing" },
      },
    },
    {
      sequence: 8,
      node: "react",
      type: "observation",
      observation: {
        tool: "list_alerts",
        result: '[{"service":"checkout","severity":"critical"}]',
      },
    },
    {
      sequence: 9,
      node: "reflect:react",
      type: "critique",
      content: "A resposta cobre todos os alertas observados.",
    },
  ];

  const html = renderToStaticMarkup(
    <TracePanel
      regionId="trace-a-1"
      status="loaded"
      trace={allTenEvents}
      errorMessage={null}
      onRetry={() => {}}
    />,
  );

  // Verifica presença estruturada das 10 categorias
  assert.match(html, /Orçamento de contexto/i);
  assert.match(html, /Compactação de histórico/i);
  assert.match(html, /Roteamento/i);
  assert.match(html, /plan-and-execute/);
  assert.match(html, /Fallback de modelo/i);
  assert.match(html, /openai\/gpt-4o-mini/);
  assert.match(html, /Plano de execução/i);
  assert.match(html, /Verificar runbook de checkout/);
  assert.match(html, /Pensamento/i);
  assert.match(html, /Chamada de ferramenta/i);
  assert.match(html, /list_alerts/);
  assert.match(html, /Observação/i);
  assert.match(html, /Crítica \/ Reflexão/i);
  assert.match(html, /Resposta emitida/i);

  // Confirma que sequence #1 aparece antes de sequence #10 mesmo recebendo fora de ordem
  assert.ok(html.indexOf("#1") < html.indexOf("#10"));
});

test("MessageTurn exposes tabular metrics and accessible Ver raciocínio button with aria-expanded", () => {
  const html = renderToStaticMarkup(
    <MessageTurn
      item={{
        id: "a-1",
        kind: "assistant",
        requestId: "req-xyz-123",
        conversationId: "conv-1",
        answer: "Serviço checkout está com 2 alertas firing.",
        createdAt: "2026-12-18T00:15:00.000Z",
        metrics: {
          llmCalls: 2,
          latencySeconds: 0.642,
          historyMessages: 1,
          promptTokens: 310,
          modelUsed: "openai/gpt-4o-mini",
          contextBreakdown: {
            instructions: 80,
            memories: 10,
            history: 20,
            userMessage: 15,
          },
        },
        reasoning: {
          open: false,
          status: "idle",
          trace: null,
          errorMessage: null,
        },
      }}
      onToggleReasoning={() => {}}
      onRetryReasoning={() => {}}
    />,
  );

  assert.match(html, /Ver raciocínio/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /tabular-mono/);
  assert.match(html, /req-xyz-123/);
  assert.match(html, /0\.642s/);
});

test("ApprovalCard renders 202 pending details, disables buttons while submitting, and displays actionable error", () => {
  const pendingHtml = renderToStaticMarkup(
    <ApprovalCard
      item={{
        id: "appr-card-1",
        kind: "approval",
        approvalId: "appr-1",
        requestId: "req-202",
        conversationId: "conv-1",
        createdAt: "2026-12-18T00:20:00.000Z",
        action: {
          tool: "open_incident",
          summary: "Abrir incidente SEV1 em checkout",
          args: { service: "checkout", severity: "sev1", title: "Timeout" },
        },
        decisionState: "pending",
        errorMessage: "Falha ao contatar servidor.",
      }}
      onDecide={() => {}}
    />,
  );

  assert.match(pendingHtml, /Aprovar/);
  assert.match(pendingHtml, /Negar/);
  assert.match(pendingHtml, /open_incident/);
  assert.match(pendingHtml, /Abrir incidente SEV1 em checkout/);
  assert.match(pendingHtml, /role="alert"/);

  const submittingHtml = renderToStaticMarkup(
    <ApprovalCard
      item={{
        id: "appr-card-1",
        kind: "approval",
        approvalId: "appr-1",
        requestId: "req-202",
        conversationId: "conv-1",
        createdAt: "2026-12-18T00:20:00.000Z",
        action: {
          tool: "open_incident",
          summary: "Abrir incidente SEV1 em checkout",
          args: { service: "checkout" },
        },
        decisionState: "approving",
        errorMessage: null,
      }}
      onDecide={() => {}}
    />,
  );

  // Ambos os botões devem estar disabled enquanto approving/denying
  const disabledMatches = submittingHtml.match(/disabled=""/g) ?? [];
  assert.ok(disabledMatches.length >= 2);
});

test("HeaderBar gear button, ApiSettingsDialog validation, and storage persistence work together", () => {
  const storage = createMemoryStorage();
  const saved = saveApiBaseUrl("  https://ops.interno.local:8443/api/  ", storage);
  assert.equal(saved, "https://ops.interno.local:8443/api");
  assert.equal(
    storage.getItem(API_BASE_URL_STORAGE_KEY),
    "https://ops.interno.local:8443/api",
  );
  assert.equal(loadApiBaseUrl(storage), "https://ops.interno.local:8443/api");

  const restored = resetApiBaseUrl(storage, "http://localhost:3000");
  assert.equal(restored, "http://localhost:3000");

  const headerHtml = renderToStaticMarkup(
    <HeaderBar
      apiBaseUrl="http://localhost:3000"
      theme="system"
      hasConversation={true}
      onNewConversation={() => {}}
      onThemeChange={() => {}}
      onOpenSettings={() => {}}
    />,
  );
  assert.match(headerHtml, /aria-label="Configurar URL da API"/);
  assert.match(headerHtml, /http:\/\/localhost:3000/);

  const dialogHtml = renderToStaticMarkup(
    <ApiSettingsDialog
      isOpen={true}
      currentUrl="http://localhost:3000"
      defaultUrl="http://localhost:3000"
      onSave={() => {}}
      onReset={() => {}}
      onClose={() => {}}
    />,
  );
  assert.match(dialogHtml, /<dialog/);
  assert.match(dialogHtml, /Restaurar padrão/);
  assert.match(dialogHtml, /Salvar/);
});
