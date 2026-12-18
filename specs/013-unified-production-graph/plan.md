# Implementation Plan: Unified Production Graph

**Branch**: `013-unified-production-graph` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/013-unified-production-graph/spec.md`

## Summary

Unificar o processamento do chat em um grafo com nós de contexto, roteador, três estratégias e resposta. O roteador seleciona uma estratégia usando uma saída estruturada `{ route, reason }` e uma tabela de critérios; quando o pedido inclui `strategy`, essa escolha substitui o roteamento automático e é identificada no trace. Todo evento do trace recebe o nó de origem. A solução reutiliza LangGraph, LangChain, Zod e as estratégias existentes, sem nova dependência.

## Technical Context

**Language/Version**: TypeScript ESM strict, Node.js 24 LTS.

**Primary Dependencies**: Existing `@langchain/langgraph`, `@langchain/core`, `@langchain/openai`, Express 5, and Zod 4; no new dependencies.

**Storage**: Existing SQLite conversation and memory stores; no schema or persistence changes.

**Testing**: `node:test` via `tsx`; deterministic strategy and router fakes. Run targeted graph/chat/controller tests, then `npm test` and `npm run typecheck`.

**Target Platform**: Node.js server process.

**Project Type**: Express web service with LangGraph-based agent processing.

**Performance Goals**: Preserve the existing 180-second chat execution deadline. An explicit strategy override must not incur an automatic routing-model call.

**Constraints**: Validate request and structured-model output with Zod; keep strategy execution and HTTP concerns in their existing layers; retain the current trace sequence and optional HTTP trace response; do not expose raw model reasoning.

**Scale/Scope**: One processing graph for `POST /chat`; context, router, three strategy nodes, and response; each emitted trace event has a source node. No changes to storage, other endpoints, or CLI user experience.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Initial gate

- **I. Arquitetura em camadas e contratos**: PASS — `ChatService` continues to manage chat lifecycle and dependencies; the graph coordinates processing; the controller and Express server retain request/response responsibilities.
- **II. Validação nas fronteiras**: PASS — Zod validates the optional route input and the model's structured route result before either is used.
- **III. Testes e qualidade**: PASS — routing and graph behavior will be covered first with deterministic `node:test` tests; no real provider call is required for tests.
- **IV. Segurança e secrets**: PASS — tests use fakes; no secrets are read or added to source; router explanations are concise summaries and do not include raw chain-of-thought.
- **V. Simplicidade e efeitos controlados**: PASS — use existing graph/model dependencies and existing strategy implementations; no new persistence or framework.

No constitutional gate blocks Phase 0.

## Design Decisions

- Compose the graph in `src/agents/production-graph.ts`. Its path is `context -> router -> one strategy -> response`; conditional routing selects the next node.
- The three route names are `react`, `plan-and-execute`, and `reflect:react`. The repository currently registers the first two base strategies; `withReflection` can wrap a base strategy and names the result `reflect:<base>`. Since the existing chat defaults to ReAct and no third standalone strategy exists, `reflect:react` is the smallest repository-grounded third node. This is a planning assumption, not a new domain strategy.
- Preserve the current `reflect` boolean: it applies reflection to the selected base strategy when requested and must not wrap `reflect:react` a second time.
- An explicit `strategy` bypasses model-based selection but still passes through the router node. That node emits a `route` event with `source: "override"` and a factual reason indicating the caller's choice. Automatic selection emits `source: "automatic"` and the structured reason.
- The automatic-routing prompt contains a decision table covering all three routes. The model result is validated against the route enum and a non-empty reason; invalid output fails explicitly rather than falling back.
- Automatic routing contributes one LLM call, its reported prompt-token usage, and its duration to the graph metrics; an override contributes no router call. The graph measures its execution duration, while `ChatService` continues adding summarizer metrics as it does today.
- Graph nodes append trace drafts to shared state. Existing strategy events are tagged with their graph strategy node; context, router, and response nodes emit their own events. A final sequencing pass preserves the current monotonically increasing sequence field.
- Context assembly stays in the graph's context node, using history, summary, and memories already gathered by `ChatService`. Conversation persistence, memory retrieval, timeout handling, and HTTP error translation remain in their current layers.
- The response node owns the final answer trace event, avoiding a duplicate answer event from the strategy result.

Revisit the third-route assumption if the intended strategy differs from the current `reflect:react` wrapper.

## Phase 0: Research

See [research.md](./research.md). Repository inspection and current official LangGraph/LangChain documentation resolved the graph API, structured-output, trace, and test-pattern questions. No unresolved technical unknowns remain under the assumptions above.

## Phase 1: Design & Contracts

- [Data model](./data-model.md): graph state, route decision, trace event, strategy, and validation rules.
- [Chat contract](./contracts/chat-api.md): optional override and trace shape at `POST /chat`.
- [Quickstart](./quickstart.md): deterministic test validation and an optional end-to-end request.

## Project Structure

### Documentation (this feature)

```text
specs/013-unified-production-graph/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── chat-api.md
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── production-graph.ts          # Unified context, router, strategy, response graph
│   ├── production-graph.test.ts     # Routing, node attribution, failure paths
│   ├── types.ts                     # Route and node-aware trace contracts
│   └── trace.ts                     # Existing trace ordering and formatting
├── services/
│   ├── chat-service.ts              # Chat lifecycle and graph invocation
│   └── chat-service.test.ts         # Override and integration behavior
├── controllers/
│   └── chat-controller.ts           # Request validation and optional trace response
└── http/
    ├── server.ts                    # Existing POST /chat composition and error mapping
    └── server.test.ts               # HTTP contract regression coverage
```

**Structure Decision**: Keep graph orchestration under `src/agents/`, where strategy implementations, types, and trace handling already live. `ChatService` invokes the graph after loading the conversation context sources and remains responsible for storage, timeout, and metrics integration. Reuse the current controller and HTTP boundary; do not create a second endpoint or a parallel strategy registry.

## Complexity Tracking

No violations.

## Constitution Check (post-design)

- **I. Arquitetura em camadas e contratos**: PASS — the service remains the lifecycle boundary, the graph owns agent-flow orchestration, and the HTTP controller remains the transport boundary.
- **II. Validação nas fronteiras**: PASS — request override, structured route output, and graph route state are validated before use.
- **III. Testes e qualidade**: PASS — graph, route, trace, and HTTP contract changes have deterministic test coverage; required repository quality commands remain unchanged.
- **IV. Segurança e secrets**: PASS — no credential handling changes; trace reason is concise and does not expose raw model reasoning.
- **V. Simplicidade e efeitos controlados**: PASS — existing dependencies, model factory, strategies, and stores are reused; graph state and nodes isolate orchestration effects.

No constitutional violations require justification.
