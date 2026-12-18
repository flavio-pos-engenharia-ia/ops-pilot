# Contracts: War Room Web & HTTP API (`017-web-war-room`)

**Date**: 2026-12-18
**Spec**: [spec.md](../spec.md)

## 1. Caminho Base da Aplicação Web (`web/`)

- **Base URL**: `/opspilot/`
  - Desenvolvimento (`vite`): `http://localhost:5173/opspilot/`
  - Build estático (`vite build`): assets gerados em `web/dist/` referenciados sob `/opspilot/assets/...`
- **Persistência no Navegador (`localStorage`)**:
  - `opspilot.warRoom.apiBaseUrl`: URL base da API do OpsPilot (padrão `VITE_API_BASE_URL` ou `http://localhost:3000`). Normalizada sem barra final duplicada.
  - `opspilot.warRoom.theme`: `"system" | "dark" | "light"`.

---

## 2. Política CORS do Servidor Express (`src/http/cors.ts` + `src/http/server.ts`)

Aplicada a todas as rotas HTTP do servidor (`/chat`, `/chat/approvals/:id`, `/requests/:id`, `/stats`, `/memories`):

### Cabeçalhos de Resposta CORS
- `Access-Control-Allow-Origin`: valor configurado em `CORS_ORIGIN` (padrão `"*"`; quando configurado com lista de origens específicas separadas por vírgula, reflete a `Origin` autorizada e inclui `Vary: Origin`).
- `Access-Control-Allow-Methods`: `GET, POST, OPTIONS`
- `Access-Control-Allow-Headers`: `Content-Type, Accept, X-Request-Id`
- `Access-Control-Expose-Headers`: `X-Request-Id`

### Requisição Preflight (`OPTIONS *`)
- **Status**: `204 No Content`
- **Corpo**: vazio, com todos os cabeçalhos CORS acima.

---

## 3. Contrato `POST /chat` (`200 OK` vs `202 Accepted`)

### Request
- **Headers**: `Content-Type: application/json`
- **Body**:
```json
{
  "message": "Abra um incidente sev1 para o serviço checkout: fila de pagamentos travada",
  "userId": "operator-war-room",
  "conversationId": "c816f14a-55b0-42b0-9f31-18d9a29f4e10",
  "strategy": "react",
  "reflect": false,
  "includeTrace": false,
  "requireApproval": true
}
```
- `conversationId`, `strategy`, `reflect` são opcionais.
- `includeTrace` é opcional (padrão `false`).
- `requireApproval` é opcional (padrão `false` para total retrocompatibilidade com clientes/testes existentes; a War Room envia `true`).

### Response A — `200 OK` (Turno Concluído)
- **Headers**: `X-Request-Id: <requestId>`
- **Body**:
```json
{
  "requestId": "7f9e2b30-41be-4a8e-9b1f-0c2b4875a111",
  "conversationId": "c816f14a-55b0-42b0-9f31-18d9a29f4e10",
  "answer": "Existem 2 alertas firing no serviço checkout.",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 0.842,
    "historyMessages": 0,
    "promptTokens": 412,
    "modelUsed": "openai/gpt-4o-mini",
    "contextBreakdown": {
      "instructions": 95,
      "memories": 0,
      "history": 0,
      "userMessage": 18
    }
  }
}
```
*(Se `includeTrace: true`, inclui também `"trace": TraceEvent[]`)*

### Response B — `202 Accepted` (Ação Sensível Pendente de Aprovação Humana)
Retornado quando `requireApproval === true` e o agente solicita execução de ferramenta operacional mutável (`open_incident` ou `resolve_incident`). A mutação **não** é aplicada no `OpsStore` até aprovação explícita.

- **Headers**: `X-Request-Id: <requestId>`
- **Body**:
```json
{
  "status": "pending_approval",
  "approvalId": "3d841a9e-07c4-4895-99aa-52a871f20e44",
  "requestId": "7f9e2b30-41be-4a8e-9b1f-0c2b4875a111",
  "conversationId": "c816f14a-55b0-42b0-9f31-18d9a29f4e10",
  "action": {
    "tool": "open_incident",
    "summary": "Abrir incidente SEV1 no serviço 'checkout': Fila de pagamentos travada",
    "args": {
      "service": "checkout",
      "severity": "sev1",
      "title": "Fila de pagamentos travada"
    }
  }
}
```
- **Comportamento na War Room**: renderiza imediatamente um `ApprovalCard` na timeline da conversa com resumo da operação, argumentos formatados, badge de pendência e botões **Aprovar** e **Negar**.

---

## 4. Contrato `POST /chat/approvals/:id` (Decisão do Cartão Aprovar / Negar)

### Request
- **Params**: `:id` (`approvalId` não vazio)
- **Headers**: `Content-Type: application/json`
- **Body**:
```json
{
  "decision": "approve",
  "userId": "operator-war-room"
}
```
- `decision`: `"approve" | "deny"`
- `userId`: string não vazia (deve corresponder ao solicitante da pendência ou operador válido; divergência retorna `403` ou `400` conforme validação de domínio).

### Response — `200 OK` (Aprovado ou Negado)
- **Headers**: `X-Request-Id: <requestId>`
- **Body**:
```json
{
  "status": "approved",
  "approvalId": "3d841a9e-07c4-4895-99aa-52a871f20e44",
  "requestId": "7f9e2b30-41be-4a8e-9b1f-0c2b4875a111",
  "conversationId": "c816f14a-55b0-42b0-9f31-18d9a29f4e10",
  "answer": "Ação aprovada e executada: incidente #3 aberto para 'checkout' (sev1).",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 0.915,
    "historyMessages": 1,
    "promptTokens": 412,
    "modelUsed": "openai/gpt-4o-mini",
    "contextBreakdown": {
      "instructions": 95,
      "memories": 0,
      "history": 0,
      "userMessage": 18
    }
  }
}
```
*(Quando `decision === "deny"`, `"status"` é `"denied"`, nenhuma mutação ocorre no `OpsStore` e `"answer"` confirma o cancelamento da ação pelo operador; o registro `requestId` passa a ficar disponível em `GET /requests/:id` com o trace completo incluindo a observação da decisão humana).*

### Respostas de Erro de `POST /chat/approvals/:id`
- `400 Bad Request`: `{ "issues": [...] }` para payload inválido.
- `404 Not Found`: `{ "error": { "code": "APPROVAL_NOT_FOUND", "message": "Approval request not found" } }`.
- `409 Conflict`: `{ "error": { "code": "APPROVAL_ALREADY_RESOLVED", "message": "Approval request has already been decided" } }`.
- `422 Unprocessable Entity`: `{ "error": { "code": "SERVICE_NOT_FOUND" | "INCIDENT_NOT_FOUND" | "INVALID_INCIDENT_SEVERITY", "message": "..." } }` caso o alvo da mutação não exista mais no momento da aprovação.

---

## 5. Contrato `GET /requests/:id` (Inspeção "Ver raciocínio")

Reutiliza integralmente o contrato existente da feature `015`, agora com cabeçalhos CORS habilitados.

### Response — `200 OK`
```json
{
  "requestId": "7f9e2b30-41be-4a8e-9b1f-0c2b4875a111",
  "conversationId": "c816f14a-55b0-42b0-9f31-18d9a29f4e10",
  "userId": "operator-war-room",
  "route": "react",
  "status": "ok",
  "createdAt": "2026-12-18T00:10:00.000Z",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 0.842,
    "historyMessages": 0,
    "promptTokens": 412,
    "modelUsed": "openai/gpt-4o-mini",
    "contextBreakdown": {
      "instructions": 95,
      "memories": 0,
      "history": 0,
      "userMessage": 18
    }
  },
  "trace": [
    {
      "sequence": 1,
      "node": "context",
      "type": "context",
      "contextBreakdown": { "instructions": 95, "memories": 0, "history": 0, "userMessage": 18 }
    },
    {
      "sequence": 2,
      "node": "router",
      "type": "route",
      "route": "react",
      "source": "automatic",
      "reason": "Consulta operacional direta com ferramentas."
    },
    {
      "sequence": 3,
      "node": "react",
      "type": "action",
      "action": { "tool": "list_alerts", "args": { "status": "firing" } }
    },
    {
      "sequence": 4,
      "node": "react",
      "type": "observation",
      "observation": { "tool": "list_alerts", "result": "[...]" }
    },
    {
      "sequence": 5,
      "node": "response",
      "type": "answer",
      "content": "Existem 2 alertas firing no serviço checkout."
    }
  ]
}
```

---

## 6. Contrato de UI e Acessibilidade da War Room (`web/`)

1. **Cabeçalho da War Room (`<header>`)**:
   - Identidade **OpsPilot War Room** + indicador discreto do endpoint ativo da API (monoespaçado).
   - Botão **Nova conversa** (reseta `conversationId` e timeline, preservando `apiBaseUrl` e tema).
   - Alternador de tema (Claro / Escuro / Sistema).
   - Botão de **Engrenagem** (`<button type="button" aria-label="Configurar URL da API">`) abrindo `<dialog>` modal acessível com input `<label for="api-base-url">`, validação inline, **Salvar**, **Restaurar padrão** e fechamento via `Escape`.
2. **Área Principal (`<main>`)**:
   - Região de mensagens com `aria-live="polite"`.
   - **Empty State**: quando `items.length === 0`, exibe explicação operacional da War Room e atalhos sugeridos de consulta/triagem (ex.: *"Listar alertas ativos"*, *"Consultar incidentes em aberto"*, *"Consultar runbook de um serviço"*).
   - **Resposta Concluída (`200`)**: texto da resposta, barra de metadados tabulares (`latencySeconds`, `modelUsed`, `llmCalls`, `promptTokens`, `requestId` copiável) e botão **"Ver raciocínio"** (`aria-expanded="true|false"`, `aria-controls="trace-<id>"`).
   - **Painel de Raciocínio (`TraceTimeline`)**: lista ordenada `<ol>` onde cada `TraceEvent` é renderizado por um apresentador tipado cobrindo todas as 10 variantes com badge de `sequence`, badge de `node` e layout próprio da variante.
   - **Cartão `202` (`ApprovalCard`)**: superfície destacada com status semântico (`warning` enquanto pendente, `ok` quando aprovado, `neutral/muted` quando negado), resumo da ação, tabela chave-valor de argumentos e botões **Aprovar** (primário) e **Negar** (secundário), desabilitados durante envio e acompanhados de erro `role="alert"` com retry caso a requisição falhe.
3. **Compositor de Mensagem (`<form>`)**:
   - `<label>` associado ao `<textarea>`, envio por botão primário (e `Ctrl+Enter` / `Cmd+Enter`), preservação integral do texto em caso de erro de rede/API e banner de erro `role="alert"` com ação **Tentar novamente**.
