# Implementation Plan: Trace Persistido e Logs Estruturados

**Branch**: `015-persisted-trace-logs` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/015-persisted-trace-logs/spec.md`

## Summary

Correlacionar cada chamada a `POST /chat` com um `requestId` único devolvido no cabeçalho `X-Request-Id` e no corpo `200 OK`; persistir atomicamente em SQLite (`node:sqlite`, tabelas `requests` e `trace_events`) o registro de métricas do turno e todos os eventos de trace com seus `node` e payloads estruturados; emitir em `src/obs/logger.ts` exatamente 1 linha JSON por evento contendo apenas metadados operacionais (sem payloads de domínio); e expor `GET /requests/:id` através das camadas Controller → Service → Store para recuperar o registro da requisição e seu trace ordenado por `sequence`.

## Technical Context

**Language/Version**: TypeScript ESM (`"type": "module"`, `strict: true`), Node.js 24 LTS (`node:sqlite`, `node:crypto`).

**Primary Dependencies**: Dependências já instaladas no projeto — Express 5, Zod 4, `@langchain/core`, `@langchain/langgraph`, `@langchain/openai`; zero novas dependências externas.

**Storage**: SQLite via `node:sqlite` (`DatabaseSync`) usando o arquivo configurado em `OPSPILOT_DB` (padrão `./data/opspilot.db`) em produção e `:memory:` / diretórios temporários isolados nos testes, com tabelas `requests` e `trace_events` protegidas por transação `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` e restrições `CHECK` (`json_valid` / `json_type`).

**Testing**: `node:test` nativo executado via `tsx` (`npm test`) e verificação estática `tsc --noEmit` (`npm run typecheck`), usando armazenamento isolado e dublês determinísticos sem rede externa.

**Target Platform**: Servidor Node.js 24 LTS em Linux/POSIX.

**Project Type**: Serviço web Express em camadas (Model/Store → Service → Controller/HTTP) com orquestração de agentes via LangGraph.

**Performance Goals**: Gravação transacional local em SQLite em sub-milissegundos a poucos milissegundos por turno concluído e leitura indexada `O(E)` por `GET /requests/:id` via índice composto `(request_id, sequence ASC)`, sem impactar o orçamento de timeout de 180s do `/chat`.

**Constraints**: Seguir rigorosamente Model/Store → Service → Controller sem pular camadas; validar parâmetros HTTP, payloads persistidos e metadados de log com Zod; nunca ler nem versionar `.env`; nunca incluir conteúdos de mensagens, respostas, pensamentos, planos, argumentos/resultados de tools ou credenciais nas linhas JSON emitidas por `src/obs/logger.ts`; preservar 100% de retrocompatibilidade com os 156 testes existentes.

**Scale/Scope**: Novo módulo de observabilidade (`src/obs/logger.ts`), contrato e store SQLite de requisições/traces (`src/store/request-trace-store.ts`, `src/store/sqlite-request-trace-store.ts`), serviço e controller de consulta (`src/services/request-service.ts`, `src/controllers/requests-controller.ts`), novos erros de domínio (`RequestNotFoundError`, `RequestTracePersistenceError`), integração de `requestId`, persistência e logging em `chat-service.ts`, `chat-controller.ts` e `http/server.ts`, e cobertura completa por testes `node:test`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Initial gate

- **I. Arquitetura em camadas e contratos**: PASS — `RequestTraceStore` define contrato explícito de persistência desacoplado de SQLite; `ChatService` e `RequestService` orquestram regras e lançam classes `DomainError` (`RequestNotFoundError`, `RequestTracePersistenceError`); `chat-controller.ts`, `requests-controller.ts` e `http/server.ts` tratam apenas protocolo HTTP, cabeçalhos e serialização.
- **II. Validação nas fronteiras**: PASS — `GET /requests/:id` valida `request.params` com Zod; `SqliteRequestTraceStore` valida payloads reconstruídos de `trace_events` com schema Zod discriminado por `type`; `src/obs/logger.ts` valida/projeta entradas de metadados com Zod.
- **III. Testes e qualidade**: PASS — cada novo módulo e comportamento (`logger.ts`, `SqliteRequestTraceStore`, `RequestService`, `ChatService`, `POST /chat` e `GET /requests/:id`) começará com testes `node:test` isolados e determinísticos, mantendo `npm test` e `npm run typecheck` verdes.
- **IV. Segurança e secrets**: PASS — nenhuma leitura ou modificação de `.env`; `src/obs/logger.ts` projeta estritamente metadados (`timestamp`, `requestId`, `conversationId`, `sequence`, `node`, `type`) eliminando vazamento de prompts, respostas, resultados de tools ou chaves em `stdout`; erros HTTP `404` e `503` permanecem sanitizados.
- **V. Simplicidade e efeitos controlados**: PASS — as estratégias e nós do LangGraph continuam puros retornando `trace` e `metrics` por valor; a formatação de log (`toTraceLogEntry`) e a serialização pública de métricas (`toPublicChatMetrics`) são funções puras; os efeitos colaterais (SQLite e escrita de linha em `stdout`) ficam confinados às bordas do serviço/runtime sem adicionar bibliotecas externas.

Nenhum gate constitucional bloqueia o planejamento.

## Design Decisions

- **Correlação `requestId` + `X-Request-Id` na borda HTTP**: middleware dedicado em `/chat` executado antes de `express.json()` gera `requestId = randomUUID()`, armazena em `response.locals.requestId` e define `response.set("X-Request-Id", requestId)`. Assim, respostas `200` devolvem o mesmo `requestId` no corpo e no cabeçalho `X-Request-Id` (`X-Request-id`), enquanto respostas de erro de `/chat` (`400`, `404`, `422`, `500`, `503`, `504`) também entregam `X-Request-Id` sem alterar seus corpos JSON existentes.
- **Persistência transacional em `requests` + `trace_events`**: `SqliteRequestTraceStore` grava o cabeçalho de métricas em `requests` (preservando `null` vs `0` em `prompt_tokens` e `model_used`) e cada evento do turno em `trace_events` (`request_id`, `sequence`, `node`, `type`, `payload` JSON validado) dentro de uma única transação `BEGIN IMMEDIATE`, independentemente de `includeTrace` na chamada HTTP. Turnos que falham antes da conclusão não gravam registros parciais.
- **Default seguro em memória para testes legados e SQLite gerenciado no runtime**: `startServer` instancia `SqliteRequestTraceStore(databasePath)` sobre `OPSPILOT_DB` e gerencia seu `close()` no desligamento; quando `requests` não é informado em chamadas legadas de `new ChatService(...)` ou `createChatApp(...)` nos testes existentes, `MemoryRequestTraceStore` atua como implementação padrão sem vazar descritores SQLite abertos.
- **Logger NDJSON puro de metadados (`src/obs/logger.ts`)**: `toTraceLogEntry` constrói um objeto plano contendo exclusivamente `timestamp`, `requestId`, `conversationId` (opcional), `sequence`, `node` e `type`, descartando todos os campos de payload; `createTraceLogger` escreve 1 linha JSON (`JSON.stringify`) por evento ordenado por `sequence`, com `writeLine` e `now` injetáveis para testes determinísticos.
- **Consulta auditável em `GET /requests/:id`**: `requests-controller.ts` valida `:id` com Zod, delega a `RequestService.getById(id)`, compartilha `toPublicChatMetrics` com `chat-controller.ts` para garantir paridade exata de `metrics.latencySeconds` e retorna `{ requestId, conversationId, createdAt, metrics, trace }` ordenado por `sequence ASC`, traduzindo `RequestNotFoundError` para `404` e `RequestTracePersistenceError` para `503`.

## Phase 0: Research

Ver [research.md](./research.md). A análise da base existente resolveu o posicionamento do middleware `X-Request-Id` frente aos testes HTTP atuais, a modelagem transacional `requests` + `trace_events` com `json_valid` no Node 24, a paridade de serialização de `metrics`, o isolamento de metadados em `src/obs/logger.ts` e o ciclo de vida das conexões SQLite em `startServer`.

## Phase 1: Design & Contracts

- [Data model](./data-model.md): entidades `PersistedRequestRecord` e `PersistedRequestMetrics`, tabelas SQLite `requests` e `trace_events`, mapeamento de `payload` das 10 variantes de `TraceEvent`, schema `TraceLogEntry` e erros de domínio.
- [HTTP & JSON Log contracts](./contracts/requests-and-trace-api.md): contratos de `POST /chat` (`requestId` + `X-Request-Id`), `GET /requests/:id` (`200`, `400`, `404`, `503`) e linhas NDJSON de `src/obs/logger.ts`.
- [Quickstart](./quickstart.md): comandos de validação determinística via `node:test`, gates obrigatórios e verificação HTTP manual ponta a ponta.

## Project Structure

### Documentation (this feature)

```text
specs/015-persisted-trace-logs/
├── plan.md                                # Este plano (/speckit-plan)
├── research.md                            # Fase 0 (/speckit-plan)
├── data-model.md                          # Fase 1 (/speckit-plan)
├── quickstart.md                          # Fase 1 (/speckit-plan)
├── contracts/
│   └── requests-and-trace-api.md          # Fase 1 (/speckit-plan)
└── tasks.md                               # Fase 2 (/speckit-tasks - não criado neste comando)
```

### Source Code (repository root)

```text
src/
├── agents/
│   └── types.ts                           # Tipos existentes de TraceEvent, GraphNode e métricas reutilizados pela persistência e pelo logger
├── obs/
│   ├── logger.ts                          # Função pura toTraceLogEntry (só metadados) e createTraceLogger (1 linha JSON por evento)
│   └── logger.test.ts                     # Testes unitários de formato NDJSON, ordenação e exclusão estrita de payloads
├── store/
│   ├── request-trace-store.ts             # Contrato RequestTraceStore, tipos persistidos, schemas Zod de TraceEvent e MemoryRequestTraceStore
│   ├── sqlite-request-trace-store.ts      # Implementação SQLite transacional (tabelas requests e trace_events em OPSPILOT_DB)
│   └── sqlite-request-trace-store.test.ts # Testes de persistência, constraints SQL, atomicidade, ordenação por sequence e reabertura
├── services/
│   ├── domain-errors.ts                   # Novos erros RequestNotFoundError (404) e RequestTracePersistenceError (503)
│   ├── request-service.ts                 # Serviço de domínio para consulta de requisição persistida + trace ordenado
│   ├── request-service.test.ts            # Testes unitários de retorno ordenado, 404 (RequestNotFoundError) e falha de store (503)
│   ├── chat-service.ts                    # Geração/recebimento de requestId, persistência atômica do turno concluído e emissão no TraceLogger
│   ├── chat-service.test.ts               # Cobertura de requestId, gravação com includeTrace false, logs JSON e não-gravação em falhas
│   └── chat-service.persistence.test.ts   # Cobertura de recuperação de request + trace após reinicialização sobre arquivo SQLite
├── controllers/
│   ├── chat-controller.ts                 # Helper puro toPublicChatMetrics, propagação de requestId/X-Request-Id e inclusão de requestId no JSON 200
│   └── requests-controller.ts             # Validação Zod de :id e handler HTTP GET /requests/:id
└── http/
    ├── server.ts                          # Middleware X-Request-Id em /chat, rota GET /requests/:id, wiring de SqliteRequestTraceStore/logger e erros 404/503
    └── server.test.ts                     # Testes HTTP ponta a ponta de POST /chat (corpo + X-Request-id), logs metadados e GET /requests/:id
```

**Structure Decision**: Manter a arquitetura de projeto único em `src/`, adicionando o diretório focal `src/obs/` solicitado para `src/obs/logger.ts` e distribuindo persistência (`src/store/`), regras de negócio (`src/services/`), validação/serialização HTTP (`src/controllers/`) e composição Express (`src/http/`) exatamente nas camadas existentes do OpsPilot.

## Complexity Tracking

Nenhuma violação constitucional.

## Constitution Check (post-design)

- **I. Arquitetura em camadas e contratos**: PASS — `requests-controller.ts` → `RequestService` → `RequestTraceStore` (`SqliteRequestTraceStore` / `MemoryRequestTraceStore`) e `chat-controller.ts` → `ChatService` → `RequestTraceStore` + `TraceLogger` respeitam integralmente a separação de camadas e tradução de `DomainError` nas bordas.
- **II. Validação nas fronteiras**: PASS — parâmetros de rota (`:id`), registros reconstruídos do SQLite (`traceEventSchema`) e metadados emitidos pelo logger são validados com Zod.
- **III. Testes e qualidade**: PASS — todos os componentes permitem injeção isolada (`:memory:`, arquivos temporários, `writeLine`, `now` e modelos fake) para testes `node:test` rápidos e determinísticos antes da implementação.
- **IV. Segurança e secrets**: PASS — `.env` permanece intocado; `toTraceLogEntry` bloqueia estruturalmente qualquer campo de payload nos logs JSON; respostas HTTP `404` e `503` não vazam detalhes internos.
- **V. Simplicidade e efeitos controlados**: PASS — nenhuma dependência adicionada; funções puras para projeção de metadados e formatação de métricas, com efeitos colaterais isolados em `SqliteRequestTraceStore` e `writeLine`.

Nenhuma violação constitucional requer justificativa.
