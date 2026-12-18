# Modelo de Dados: Trace Persistido e Logs Estruturados

## 1. Entidades de Domínio (`src/store/request-trace-store.ts`)

### `PersistedRequestMetrics`

Representa as métricas consolidadas de um turno concluído de `POST /chat` na camada de domínio/persistência.

| Campo | Tipo | Obrigatório | Regra de validação |
|---|---|---:|---|
| `llmCalls` | `number` | Sim | Inteiro `>= 0`. |
| `latencyMs` | `number` | Sim | Número finito `>= 0` (convertido na borda HTTP para `latencySeconds` com até 3 casas decimais). |
| `historyMessages` | `number` | Sim | Inteiro `>= 0`. |
| `promptTokens` | `number \| null` | Sim | Inteiro `>= 0` quando disponível, ou `null` quando não reportado pelo modelo (nunca coagido para `0`). |
| `modelUsed` | `string \| null` | Sim | String não vazia após `trim()` indicando o modelo primário ou reserva efetivo, ou `null` em cenários isolados sem modelo configurado. |
| `contextBreakdown` | `ContextBreakdown` | Sim | Objeto com inteiros `>= 0` para `instructions`, `memories`, `history` e `userMessage`. |

### `PersistedRequestRecord`

Registro completo de uma requisição de chat concluída e seu trace associado.

| Campo | Tipo | Obrigatório | Regra de validação |
|---|---|---:|---|
| `requestId` | `string` | Sim | Identificador único opaco (UUID v4) não vazio após `trim()`. |
| `conversationId` | `string` | Sim | Identificador não vazio da conversa associada ao turno. |
| `userId` | `string` | Sim | Identificador não vazio do usuário solicitante do turno. |
| `route` | `Route` | Sim | Rota efetiva executada no grafo (`"react"`, `"plan-and-execute"` ou `"reflect:react"`). |
| `status` | `"ok"` | Sim | Estado final do atendimento concluído (`"ok"`). |
| `createdAt` | `string` | Sim | Carimbo temporal ISO-8601 UTC válido e não vazio (ex.: `2026-12-17T04:55:00.000Z`). |
| `metrics` | `PersistedRequestMetrics` | Sim | Métricas consolidadas do turno. |
| `trace` | `TraceEvent[]` | Sim | Lista ordenada crescentemente por `sequence` (`1..N`) contendo todos os eventos do turno. |

### Contrato `RequestTraceStore`

- `save(record: PersistedRequestRecord): Promise<void>` — grava atomicamente o registro da requisição e todos os seus eventos de trace; rejeita duplicidade de `requestId` ou payloads inválidos.
- `getById(requestId: string): Promise<PersistedRequestRecord | null>` — retorna o registro reconstruído com `trace` ordenado por `sequence ASC`, ou `null` quando inexistente.

---

## 2. Esquema Físico SQLite (`src/store/sqlite-request-trace-store.ts`)

Armazenado no arquivo configurado por `OPSPILOT_DB` (padrão `./data/opspilot.db`, ou `:memory:` nos testes), com `PRAGMA foreign_keys = ON` e `PRAGMA busy_timeout = 5000`.

### Tabela `requests`

| Coluna | Tipo SQLite | Restrições | Mapeamento de domínio |
|---|---|---|---|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0)` | `requestId` |
| `conversation_id` | `TEXT` | `NOT NULL CHECK (length(trim(conversation_id)) > 0)` | `conversationId` |
| `user_id` | `TEXT` | `NOT NULL CHECK (length(trim(user_id)) > 0)` | `userId` |
| `route` | `TEXT` | `NOT NULL CHECK (route IN ('react', 'plan-and-execute', 'reflect:react'))` | `route` |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('ok'))` | `status` |
| `created_at` | `TEXT` | `NOT NULL CHECK (length(trim(created_at)) > 0)` | `createdAt` |
| `llm_calls` | `INTEGER` | `NOT NULL CHECK (llm_calls >= 0)` | `metrics.llmCalls` |
| `latency_ms` | `REAL` | `NOT NULL CHECK (latency_ms >= 0)` | `metrics.latencyMs` |
| `history_messages` | `INTEGER` | `NOT NULL CHECK (history_messages >= 0)` | `metrics.historyMessages` |
| `prompt_tokens` | `INTEGER` | `CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0)` | `metrics.promptTokens` |
| `model_used` | `TEXT` | `CHECK (model_used IS NULL OR length(trim(model_used)) > 0)` | `metrics.modelUsed` |
| `context_instructions` | `INTEGER` | `NOT NULL CHECK (context_instructions >= 0)` | `metrics.contextBreakdown.instructions` |
| `context_memories` | `INTEGER` | `NOT NULL CHECK (context_memories >= 0)` | `metrics.contextBreakdown.memories` |
| `context_history` | `INTEGER` | `NOT NULL CHECK (context_history >= 0)` | `metrics.contextBreakdown.history` |
| `context_user_message` | `INTEGER` | `NOT NULL CHECK (context_user_message >= 0)` | `metrics.contextBreakdown.userMessage` |

### Tabela `trace_events`

| Coluna | Tipo SQLite | Restrições | Mapeamento de domínio |
|---|---|---|---|
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Chave técnica interna |
| `request_id` | `TEXT` | `NOT NULL REFERENCES requests(id) ON DELETE CASCADE` | Vínculo com `requests.id` |
| `sequence` | `INTEGER` | `NOT NULL CHECK (sequence >= 1)` | `TraceEvent.sequence` |
| `node` | `TEXT` | `NOT NULL CHECK (length(trim(node)) > 0)` | `TraceEvent.node` (`GraphNode`) |
| `type` | `TEXT` | `NOT NULL CHECK (type IN ('context', 'route', 'fallback', 'thought', 'action', 'observation', 'plan', 'critique', 'summarize', 'answer'))` | `TraceEvent.type` |
| `payload` | `TEXT` | `NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object')` | Campos específicos da variante de `TraceEvent` serializados em JSON |

Restrições e índices adicionais em `trace_events`:
- `UNIQUE (request_id, sequence)` — impede sequências duplicadas dentro da mesma requisição.
- `CREATE INDEX IF NOT EXISTS trace_events_request_id_sequence_idx ON trace_events (request_id, sequence ASC)` — sustenta a leitura ordenada em `GET /requests/:id`.

### Mapeamento de `payload` por variante de `TraceEvent`

Cada linha em `trace_events` armazena `sequence`, `node` e `type` em colunas dedicadas e os atributos específicos da variante em `payload`:

| `type` | Estrutura JSON em `payload` |
|---|---|
| `"context"` | `{ "contextBreakdown": { "instructions": number, "memories": number, "history": number, "userMessage": number } }` |
| `"route"` | `{ "route": "react" \| "plan-and-execute" \| "reflect:react", "reason": string, "source": "automatic" \| "override" }` |
| `"fallback"` | `{ "fromModel": string, "toModel": string, "reason": string }` |
| `"thought"` | `{ "content": string }` |
| `"action"` | `{ "action": { "tool": string, "args": Record<string, unknown> } }` |
| `"observation"` | `{ "observation": { "tool": string, "result": string } }` |
| `"plan"` | `{ "steps": string[] }` |
| `"critique"` | `{ "content": string }` |
| `"summarize"` | `{ "messageCount": number }` |
| `"answer"` | `{ "content": string }` |

Na leitura (`getById`), `{ sequence, node, type, ...JSON.parse(payload) }` é validado com um schema Zod discriminado por `type` (`traceEventSchema`), garantindo fidelidade total na reconstrução de `TraceEvent[]`.

---

## 3. Linha de Log Estruturado (`src/obs/logger.ts`)

### `TraceLogEntry`

Objeto plano serializado com `JSON.stringify` em **1 linha por evento**, contendo exclusivamente metadados operacionais:

| Campo | Tipo | Obrigatório | Regra |
|---|---|---:|---|
| `timestamp` | `string` | Sim | Carimbo temporal ISO-8601 UTC da emissão do log. |
| `requestId` | `string` | Sim | Identificador da requisição (`requests.id`). |
| `conversationId` | `string` | Não | Identificador opaco da conversa associada, incluído quando disponível. |
| `sequence` | `number` | Sim | Inteiro positivo correspondente à posição do evento no trace. |
| `node` | `GraphNode` | Sim | Nó do grafo que emitiu o evento (`context`, `router`, `react`, `plan-and-execute`, `reflect:react`, `response`, etc.). |
| `type` | `TraceEvent["type"]` | Sim | Categoria do evento (`context`, `route`, `fallback`, `thought`, `action`, `observation`, `plan`, `critique`, `summarize`, `answer`). |

Invariante de segurança e privacidade:
- Nenhum campo de payload (`content`, `action`, `observation`, `steps`, `reason`, `route`, `fromModel`, `toModel`, `contextBreakdown`, `messageCount`), mensagem de usuário, resumo ou credencial é aceito ou copiado por `toTraceLogEntry`.

---

## 4. Erros de Domínio (`src/services/domain-errors.ts`)

| Classe | `code` | Status HTTP | Quando ocorre |
|---|---|---:|---|
| `RequestNotFoundError` | `"REQUEST_NOT_FOUND"` | `404` | `RequestService.getById(id)` não encontra registro concluído para o `id` informado. |
| `RequestTracePersistenceError` | `"REQUEST_TRACE_UNAVAILABLE"` | `503` | Falha inesperada de leitura ou escrita em `RequestTraceStore` durante `ChatService.execute` ou `RequestService.getById`. |

---

## 5. Ciclo de Vida de uma Requisição `/chat`

1. **Entrada HTTP (`POST /chat`)**:
   - Middleware gera `requestId = randomUUID()` e define o cabeçalho `X-Request-Id: <requestId>`.
   - Se o JSON do corpo for inválido ou falhar na validação Zod (`400`), a resposta de erro já inclui `X-Request-Id` e nenhum registro é gravado em `requests` / `trace_events`.
2. **Execução do turno (`ChatService.execute`)**:
   - Se ocorrer erro prévio ou falha durante o turno (`ConversationNotFoundError` `404`, `UnknownStrategyError` `422`, `ModelUnavailableError` / `MemoryUnavailableError` / `ConversationSummaryUnavailableError` `503`, `ChatTimeoutError` `504` ou erro interno `500`), nenhum registro é salvo em `RequestTraceStore` e nenhuma linha de evento de trace do turno é emitida pelo logger.
3. **Finalização bem-sucedida**:
   - `trace` é sequenciado (`1..N`) e `metrics` é consolidado.
   - `RequestTraceStore.save` persiste `requests` + `trace_events` em transação única (mesmo quando `includeTrace: false`).
   - `ConversationStore.append` grava a resposta do assistente.
   - `TraceLogger.logTrace` emite `N` linhas JSON de metadados ordenadas por `sequence`.
   - `POST /chat` responde `200` com `requestId` no corpo igual ao cabeçalho `X-Request-Id`.
4. **Auditoria posterior (`GET /requests/:id`)**:
   - Retorna `200` com `{ requestId, conversationId, createdAt, metrics, trace }` ordenado por `sequence ASC`, ou `404` (`REQUEST_NOT_FOUND`) caso o `id` não exista.
