# Pesquisa: Trace Persistido e Logs Estruturados

## Contexto levantado

- O projeto executa em Node.js 24 LTS com TypeScript ESM (`strict: true`), Express 5, Zod 4, `@langchain/core`, `@langchain/langgraph`, `node:sqlite` (`DatabaseSync`) e testes nativos `node:test` com `tsx`.
- Atualmente, `POST /chat` (`src/controllers/chat-controller.ts` → `src/services/chat-service.ts`) retorna `{ conversationId, answer, metrics, ...(includeTrace ? { trace } : {}) }` e não gera `requestId`, não emite `X-Request-Id`, não persiste métricas/trace do turno e não emite linhas JSON estruturadas por evento.
- Os eventos de trace em memória já possuem formato tipado e sequenciado (`TraceEvent = TraceEventDraft & { sequence: number }` em `src/agents/types.ts` e `sequenceTraceEvents` em `src/agents/trace.ts`), cobrindo 10 variantes discriminadas por `type` (`context`, `route`, `fallback`, `thought`, `action`, `observation`, `plan`, `critique`, `summarize`, `answer`) e identificadas por `node` (`GraphNode`).
- As stores existentes (`SqliteOpsStore`, `SqliteConversationStore`, `SqliteMemoryStore`) usam `DatabaseSync` de `node:sqlite` apontando para `OPSPILOT_DB` (padrão `./data/opspilot.db`, ou `:memory:` nos testes), tabelas em `snake_case` no plural, constraints `CHECK` no schema SQL, transações explícitas `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` e método `close()` gerenciado em `startServer` (`src/http/server.ts`).
- O SQLite embutido no Node.js 24 (`v24.21.0`) suporta nativamente `json_valid(...)` e `json_type(...)` em cláusulas `CHECK`, permitindo validar integridade estrutural de payloads JSON diretamente no banco além da validação Zod nas fronteiras.
- A suíte atual possui 156 testes passando; vários testes em `src/http/server.test.ts` validam respostas de erro (`400`, `404`, `422`, `500`, `503`, `504`) com `assert.deepEqual(body, { error: { code, message } })`, enquanto `createChatApp` e `new ChatService` são instanciados diretamente nos testes sem novos parâmetros obrigatórios.

## Decisões

### 1. Geração e correlação de `requestId` + cabeçalho `X-Request-Id` em `/chat`

- **Decision**: Gerar `requestId = randomUUID()` (`node:crypto`) em um middleware dedicado montado em `/chat` **antes** de `express.json()` em `createChatApp` (`src/http/server.ts`), gravando o identificador em `response.locals.requestId` e definindo imediatamente `response.set("X-Request-Id", requestId)`. `createChatController` repassa esse `requestId` para `ChatService.execute` (com fallback para `randomUUID()` caso o controller ou `ChatService.execute` seja chamado isoladamente em testes unitários) e inclui `requestId` no corpo JSON das respostas `200 OK`.
- **Rationale**: Posicionar a geração de `requestId` antes do parser JSON garante que 100% das respostas de `/chat` — inclusive `400 invalid_json`, erros Zod (`400`), `404`, `422`, `500`, `503` e `504` — incluam o cabeçalho `X-Request-Id` (case-insensitive pelo padrão HTTP, atendendo `X-Request-id` e `X-Request-Id`), sem modificar o formato JSON dos corpos de erro existentes e mantendo total compatibilidade com os `assert.deepEqual` da suíte atual.
- **Alternatives considered**:
  - Aceitar `X-Request-Id` arbitrário enviado pelo cliente como chave primária no banco: rejeitado porque permitiria colisões de chave primária (`UNIQUE constraint failed`) ou sobrescrita acidental entre requisições distintas.
  - Gerar `requestId` apenas dentro de `ChatService.execute`: rejeitado porque falhas anteriores à execução do serviço (como JSON malformado ou falha de schema Zod no controller) ficariam sem o cabeçalho `X-Request-Id`.

### 2. Contrato `RequestTraceStore` e persistência transacional SQLite (`requests` + `trace_events`)

- **Decision**: Definir o contrato `RequestTraceStore` (com `save(record)` e `getById(requestId)`) e uma implementação leve `MemoryRequestTraceStore` em `src/store/request-trace-store.ts`, acompanhados da implementação persistente `SqliteRequestTraceStore` em `src/store/sqlite-request-trace-store.ts` usando `DatabaseSync` (`node:sqlite`) sobre `OPSPILOT_DB` (`./data/opspilot.db` por padrão, `:memory:` em testes):
  - Tabela `requests`: persiste `id` (`requestId`), `conversation_id`, `created_at` (ISO-8601 UTC) e as métricas do turno (`llm_calls`, `latency_ms`, `history_messages`, `prompt_tokens` anulável, `model_used` anulável e `context_instructions`, `context_memories`, `context_history`, `context_user_message`).
  - Tabela `trace_events`: persiste `id` autoincremental, `request_id` (`REFERENCES requests(id) ON DELETE CASCADE`), `sequence`, `node`, `type` (restrito às 10 variantes válidas) e `payload` (`TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object')`), com unicidade `UNIQUE (request_id, sequence)` e índice `(request_id, sequence ASC)`.
  - `save(record)` grava a linha em `requests` e todos os itens em `trace_events` dentro de uma única transação `BEGIN IMMEDIATE` ... `COMMIT` (com `ROLLBACK` em qualquer erro).
  - `getById(requestId)` busca o registro em `requests` e seus eventos em `trace_events` com `ORDER BY sequence ASC`, reconstruindo e validando cada `TraceEvent` com Zod na fronteira de leitura.
- **Rationale**: Segue a convenção de tabelas no plural em `snake_case` já usada em todo o repositório (`conversations`, `messages`, `memories`, `services`, `alerts`, `incidents`, `runbooks`), garante atomicidade integral entre `requests` e `trace_events`, preserva a distinção `0` vs `null` em `promptTokens` e `modelUsed` e mantém os serviços desacoplados de SQLite conforme o Princípio I da Constituição. O uso de `MemoryRequestTraceStore` como default quando `requests` é omitido em `ChatService` / `createChatApp` evita vazamento de conexões SQLite não fechadas nos ~150 testes existentes, enquanto `startServer` injeta e gerencia o ciclo de vida (`close()`) de `SqliteRequestTraceStore`.
- **Alternatives considered**:
  - Salvar o trace inteiro como um único blob JSON na tabela `requests`: rejeitado por violar explicitamente o requisito de ter tabela separada `trace_events` com `node` e `payloads` individuais e ordenação por evento.
  - Exigir chave estrangeira SQL entre `requests.conversation_id` e `conversations(id)`: rejeitado porque `SqliteRequestTraceStore` e `SqliteConversationStore` possuem ciclo de vida e testes unitários independentes (inclusive quando `SqliteRequestTraceStore` é testado isoladamente em `:memory:`).

### 3. Consistência de métricas entre `POST /chat` e `GET /requests/:id`

- **Decision**: Persistir `latencyMs` (`REAL NOT NULL CHECK (latency_ms >= 0)`) no modelo de domínio/persistência (`PersistedRequestMetrics`) e compartilhar uma função pura de serialização HTTP (`toPublicChatMetrics`) entre `chat-controller.ts` e `requests-controller.ts` para converter `latencyMs` em `latencySeconds: Number((metrics.latencyMs / 1_000).toFixed(3))` junto aos demais campos (`llmCalls`, `historyMessages`, `promptTokens`, `modelUsed`, `contextBreakdown`).
- **Rationale**: Mantém a camada de serviço/store trabalhando na unidade interna já estabelecida (`latencyMs` em `ChatServiceResult`), evita duplicação de lógica de formatação nos controllers e garante igualdade exata entre `metrics` retornado por `POST /chat` e `metrics` retornado por `GET /requests/:id`.
- **Alternatives considered**:
  - Converter `latencySeconds` dentro do serviço antes de persistir: rejeitado porque mudaria o contrato interno existente de `ChatServiceResult["metrics"]` consumido pelos testes unitários de `ChatService`.

### 4. Logger estruturado `src/obs/logger.ts` (1 linha JSON por evento, somente metadados)

- **Decision**: Criar `src/obs/logger.ts` contendo:
  1. Uma função pura `toTraceLogEntry(context, event)` que projeta estritamente metadados operacionais (`timestamp`, `requestId`, `conversationId` opcional, `sequence`, `node`, `type`) validados com Zod, descartando estruturalmente qualquer campo de payload (`content`, `action`, `observation`, `steps`, `reason`, `route`, `fromModel`, `toModel`, `contextBreakdown`, `messageCount`).
  2. Uma fábrica `createTraceLogger({ writeLine, now })` cujo método `logTrace(context, events)` ordena os eventos por `sequence` crescente e invoca `writeLine(JSON.stringify(entry))` uma vez por evento, usando por padrão `(line) => { process.stdout.write(`${line}\n`); }` e `now = () => new Date()`.
- **Rationale**: `JSON.stringify` sem espaçamento sobre um objeto plano validado garante 100% das vezes exatamente 1 linha JSON válida por evento (NDJSON), sem risco de interpolação de `util.format` nem vazamento de mensagens do usuário, respostas da LLM, argumentos/resultados de tools ou credenciais. A injeção de `writeLine` e `now` replica o padrão já adotado em `src/conversa-longa.ts`, permitindo testes 100% determinísticos sem tocar `stdout` global.
- **Alternatives considered**:
  - Usar bibliotecas externas de logging (`pino`, `winston`): rejeitado pelo Princípio V da Constituição (evitar dependências desnecessárias quando uma função pura + `JSON.stringify` resolve integralmente o requisito).
  - Incluir resumos ou nomes/argumentos de tools na linha de log: rejeitado para cumprir estritamente a regra "só metadados" e eliminar qualquer superfície de vazamento de dados de domínio nos logs.

### 5. Fluxo de gravação em `ChatService` e não-persistência de turnos falhos

- **Decision**: Em `ChatService.execute`, após concluir com sucesso o turno síncrono (`runWithModelTurn`), calcular `trace` sequenciado e `metrics`, persistir `{ requestId, conversationId, createdAt, metrics, trace }` em `RequestTraceStore.save(...)`, anexar a mensagem do assistente em `ConversationStore.append(...)` e emitir as linhas de log via `TraceLogger.logTrace(...)`. Se qualquer etapa síncrona anterior falhar (`400`, `404`, `422`, `500`, `503`, `504`), a execução é interrompida antes de `RequestTraceStore.save` e `TraceLogger.logTrace`; se `RequestTraceStore.save` falhar, lançar `RequestTracePersistenceError` (`503`) antes de gravar a resposta do assistente ou sinalizar sucesso.
- **Rationale**: Mantém as estratégias e os nós do LangGraph puros (retornando `trace` e `metrics` por valor), isola todos os efeitos colaterais (SQLite e stdout) na borda do serviço, impede que requisições falhas deixem traces parciais ou respostas sem auditoria e garante que mesmo chamadas com `includeTrace: false` tenham 100% do trace persistido e logado.
- **Alternatives considered**:
  - Emitir logs e inserir `trace_events` incrementalmente de dentro de cada nó do grafo: rejeitado porque acoplaria I/O e banco de dados às funções de raciocínio, violaria o Princípio V da Constituição e deixaria eventos parciais órfãos em falhas `503`/`504`.

### 6. Endpoint `GET /requests/:id` e tradução de erros de domínio

- **Decision**: Criar `RequestService` (`src/services/request-service.ts`), `createGetRequestController` (`src/controllers/requests-controller.ts`) e registrar `app.get("/requests/:id", createGetRequestController(requestService))` em `createChatApp` (`src/http/server.ts`):
  - O controller valida `request.params` com Zod (`z.object({ id: z.string().trim().min(1) })`), retornando `400 { issues }` caso o parâmetro seja vazio/branco.
  - `RequestService.getById(id)` consulta `RequestTraceStore.getById(id)`, lança `RequestNotFoundError` (`code = "REQUEST_NOT_FOUND"`) quando o registro não existe e traduz falhas inesperadas de armazenamento para `RequestTracePersistenceError` (`code = "REQUEST_TRACE_UNAVAILABLE"`).
  - `unexpectedErrorHandler()` em `src/http/server.ts` mapeia `RequestNotFoundError` para `404` (`{ error: { code: "REQUEST_NOT_FOUND", message: "Request not found" } }`) e `RequestTracePersistenceError` para `503` (`{ error: { code: "REQUEST_TRACE_UNAVAILABLE", message: "Request trace is temporarily unavailable" } }`).
- **Rationale**: Segue rigorosamente o fluxo Controller → Service → Store e o padrão de erros de domínio e status HTTP já estabelecido para `ConversationNotFoundError` (`404`) e `MemoryUnavailableError` / `ConversationSummaryUnavailableError` (`503`).
- **Alternatives considered**:
  - Acessar `RequestTraceStore` diretamente no controller HTTP sem `RequestService`: rejeitado por violar o Princípio I da Constituição ("Siga Model → Service → Controller sem ignorar camadas").

## Questões pendentes

Nenhuma questão pendente; todas as decisões foram resolvidas dentro das restrições técnicas e princípios constitucionais do projeto.
