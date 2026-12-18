# Data Model: War Room Web do OpsPilot (`017-web-war-room`)

**Date**: 2026-12-18
**Spec**: [spec.md](./spec.md)

## 1. Configuração do Cliente Web (`ApiConnectionConfig` & `ThemePreference`)

### `ApiConnectionConfig`
Armazenada em `localStorage` sob a chave `opspilot.warRoom.apiBaseUrl`.

| Campo | Tipo | Regras de Validação (Zod) | Descrição |
| --- | --- | --- | --- |
| `apiBaseUrl` | `string` | `trim().min(1)`, URL válida com protocolo `http:` ou `https:`, normalizada sem barras `/` finais redundantes (exceto path se presente, ex.: `https://api.exemplo.com/v1`) | URL base utilizada pela War Room para compor `/chat`, `/chat/approvals/:id` e `/requests/:id`. Padrão: `VITE_API_BASE_URL` ou `http://localhost:3000`. |

### `ThemeMode`
Armazenado em `localStorage` sob a chave `opspilot.warRoom.theme`.

- Valores permitidos: `"system" | "dark" | "light"` (padrão `"system"`, respeitando `prefers-color-scheme: dark` e aplicando `data-theme="dark" | "light"` na raiz do documento).

---

## 2. Eventos de Trace Tipados (`TraceEvent`)

União discriminada validada por Zod tanto no backend (`src/store/request-trace-store.ts`) quanto na fronteira HTTP do cliente (`web/src/schemas/trace.ts`).

Campos base comuns a todas as 10 variantes:
- `sequence`: inteiro positivo (`1..N`) indicando a ordem estrita de execução no turno.
- `node`: `"context" | "router" | "response" | "react" | "plan-and-execute" | "reflect:<estratégia>"`.
- `type`: discriminador da variante.

| `type` | Campos Específicos | Apresentação em "Ver raciocínio" |
| --- | --- | --- |
| `"context"` | `contextBreakdown: { instructions: number, memories: number, history: number, userMessage: number }` | Grade tabular de orçamento/uso de tokens por seção de contexto. |
| `"route"` | `route: "react" \| "plan-and-execute" \| "reflect:react"`, `source: "automatic" \| "override"`, `reason: string` | Badge da estratégia escolhida, origem (`Automática` / `Manual`) e justificativa. |
| `"fallback"` | `fromModel: string`, `toModel: string`, `reason: string` | Alerta visual (`warning`) indicando troca de `fromModel` → `toModel` e motivo. |
| `"thought"` | `content: string` | Bloco de raciocínio intermediário do nó. |
| `"plan"` | `steps: string[]` | Lista ordenada numerada dos passos planejados (ou indicação explícita de plano vazio/concluído). |
| `"action"` | `action: { tool: string, args: Record<string, unknown> }` | Nome da ferramenta em destaque monoespaçado + lista chave/valor formatada dos argumentos. |
| `"observation"` | `observation: { tool: string, result: string }` | Ferramenta consultada + resultado estruturado (formatado como dados legíveis quando JSON válido ou bloco técnico preservado). |
| `"critique"` | `content: string` | Cartão de revisão/crítica do refletor ou replanejador. |
| `"summarize"` | `messageCount: number` | Indicador de compactação de histórico com quantidade de mensagens sumarizadas. |
| `"answer"` | `content: string` | Síntese emitida pelo nó de estratégia ou nó final `response`. |

---

## 3. Métricas Públicas do Turno (`PublicChatMetrics`)

| Campo | Tipo | Regras |
| --- | --- | --- |
| `llmCalls` | `number` | Inteiro `>= 0` |
| `latencySeconds` | `number` | Número `>= 0` (ex.: `1.245`) |
| `historyMessages` | `number` | Inteiro `>= 0` |
| `promptTokens` | `number \| null` | Inteiro `>= 0` ou `null` quando não reportado pelo provedor |
| `modelUsed` | `string \| null` | Identificador do modelo efetivo ou `null` |
| `contextBreakdown` | `ContextBreakdown` | `{ instructions, memories, history, userMessage }` (inteiros `>= 0`) |

---

## 4. Pendência de Aprovação Humana (`PendingApproval` — Fluxo HTTP `202`)

### Entidade no Backend (`src/store/approval-store.ts`)

Armazenada em `ApprovalStore` (`SqliteApprovalStore` sobre `OPSPILOT_DB` no servidor real e `MemoryApprovalStore` como padrão em testes isolados).

| Campo | Tipo | Regras / Restrições |
| --- | --- | --- |
| `approvalId` | `string` (PK) | UUID não vazio gerado na criação da pendência |
| `requestId` | `string` | `requestId` da chamada `POST /chat` que originou o `202` |
| `conversationId` | `string` | Conversa à qual a ação pertence |
| `userId` | `string` | Identificador do operador solicitante |
| `route` | `Route` | Estratégia selecionada para o turno (`react`, `plan-and-execute`, `reflect:react`) |
| `tool` | `"open_incident" \| "resolve_incident"` | Ferramenta mutável retida para confirmação humana |
| `args` | `Record<string, unknown>` | Argumentos validados pelo schema da ferramenta |
| `summary` | `string` | Resumo humano claro da mutação proposta (ex.: `Abrir incidente sev1 em checkout: "Fila travada"`) |
| `status` | `"pending" \| "approved" \| "denied"` | Estado atual da pendência (transição única a partir de `"pending"`) |
| `traceBeforeApproval` | `TraceEvent[]` | Eventos de trace acumulados até o momento da retenção (`202`) |
| `metricsBeforeApproval` | `PersistedRequestMetrics` | Métricas parciais acumuladas até a retenção |
| `createdAt` | `string` | Timestamp ISO-8601 de criação |
| `decidedAt` | `string \| null` | Timestamp ISO-8601 da decisão (`approve` / `deny`) |

**Transições de Estado (`PendingApproval.status`)**:
- `pending` → `approved` (executa a mutação retida no `IncidentService`, grava resposta do assistente na conversa, persiste `request` + `trace` final em `RequestTraceStore` e emite trace no `TraceLogger`).
- `pending` → `denied` (não executa a mutação, registra na conversa que a operação foi negada pelo operador, persiste `request` + `trace` de negação em `RequestTraceStore`).
- Qualquer tentativa de decidir novamente uma pendência já em `approved` ou `denied` lança `ApprovalAlreadyResolvedError` (HTTP `409 Conflict`).
- Consulta/decisão sobre `approvalId` inexistente lança `ApprovalNotFoundError` (HTTP `404 Not Found`).

---

## 5. Estado da Sessão na War Room (`WarRoomSessionState`)

Modelado como estado imutável gerenciado por reducer puro em `web/src/state/war-room-reducer.ts`.

### `TimelineItem` (itens cronológicos da conversa)
1. **`UserMessageItem`**:
   - `id: string`, `kind: "user"`, `content: string`, `createdAt: string`.
2. **`AssistantAnswerItem`** (originado de `200` em `/chat` ou da conclusão de um `202` aprovado/negado):
   - `id: string`, `kind: "assistant"`, `requestId: string`, `conversationId: string`, `answer: string`, `metrics?: PublicChatMetrics`, `createdAt: string`.
   - `reasoning`: `{ open: boolean, status: "idle" | "loading" | "loaded" | "error", trace: TraceEvent[] | null, errorMessage: string | null }`.
3. **`ApprovalCardItem`** (originado de `202` em `/chat`):
   - `id: string`, `kind: "approval"`, `approvalId: string`, `requestId: string`, `conversationId: string`, `action: { tool: string, summary: string, args: Record<string, unknown> }`, `createdAt: string`.
   - `decisionState`: `"pending" | "approving" | "denying" | "approved" | "denied"`.
   - `errorMessage: string | null` (preenchido se a chamada de decisão falhar, retornando `decisionState` para `"pending"` para permitir nova tentativa).

### `WarRoomState`
- `userId: string` (identificador estável da sessão do plantonista, ex.: `operator-war-room`).
- `conversationId: string | null` (`null` antes do primeiro turno ou após **Nova conversa**).
- `apiBaseUrl: string` (URL ativa normalizada).
- `isSettingsOpen: boolean` (estado do diálogo da engrenagem).
- `theme: ThemeMode`.
- `draft: string` (texto atual no campo de envio — preservado em caso de falha de envio).
- `isSending: boolean` (bloqueia envios concorrentes enquanto aguarda `/chat`).
- `sendError: string | null` (erro acionável do envio atual, com suporte a **Tentar novamente**).
- `items: TimelineItem[]`.
