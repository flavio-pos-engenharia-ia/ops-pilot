# Implementation Plan: Resiliência de Modelo

**Branch**: `014-model-resilience` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/014-model-resilience/spec.md`

## Summary

Adicionar resiliência às chamadas de modelo do OpsPilot exigindo `OPENROUTER_MODEL_FALLBACK` na configuração validada, compondo na fábrica `src/agents/model.ts` novas tentativas automáticas no modelo primário (`withRetry`) seguidas de fallback para o modelo reserva (`withFallbacks([reserva])`), registrando cada transição efetiva como evento `"fallback"` atribuído ao respectivo `node` no trace, expondo `metrics.modelUsed` em `POST /chat` e traduzindo a falha conjunta de primário e reserva para erro de domínio `ModelUnavailableError` e resposta HTTP `503` sanitizada.

## Technical Context

**Language/Version**: TypeScript ESM strict, Node.js 24 LTS (`node:async_hooks` nativo para contexto de observabilidade por turno/nó).

**Primary Dependencies**: Dependências já instaladas `@langchain/core` (`Runnable.withRetry`, `Runnable.withFallbacks`, `BaseChatModel`), `@langchain/langgraph`, `@langchain/openai` (`ChatOpenAI`), Express 5 e Zod 4; nenhuma nova dependência.

**Storage**: Stores SQLite existentes (`node:sqlite`); nenhuma alteração de schema ou persistência.

**Testing**: `node:test` executado via `tsx` com modelos primário/reserva fake determinísticos injetados sem rede externa; gates `npm test` e `npm run typecheck`.

**Target Platform**: Processo servidor Node.js Linux/POSIX.

**Project Type**: Serviço web Express com orquestração de agentes via LangGraph e utilitários CLI existentes.

**Performance Goals**: Preservar o prazo máximo existente de 180s em `POST /chat`; limitar o primário a `stopAfterAttempt: 2` por padrão (com `maxRetries: 0` no cliente `ChatOpenAI` subjacente) para absorver falhas transitórias sem multiplicar esperas em turnos multi-chamada.

**Constraints**: Validar `OPENROUTER_MODEL_FALLBACK` com Zod na fronteira; preservar compatibilidade integral com `BaseChatModel` (`invoke`, `bindTools`, `withStructuredOutput`) exigida por `createReactAgent` e pelas estratégias; manter `node` obrigatório em todos os eventos de trace; nunca ler `.env` nem expor segredos ou mensagens brutas do provedor em traces, logs ou respostas `503`.

**Scale/Scope**: Fábrica central de modelos (`src/agents/model.ts`), tipos/formatação de trace (`src/agents/types.ts`, `src/agents/trace.ts`), atribuição contextual de nó nas etapas síncronas (`chat-service.ts`, `production-graph.ts`, `react.ts`, `plan-and-execute.ts`, `reflection.ts`), serialização de `metrics.modelUsed` (`chat-controller.ts`), tradução HTTP `503` (`domain-errors.ts`, `http/server.ts`), `.env.example` e respectivos testes.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Initial gate

- **I. Arquitetura em camadas e contratos**: PASS — `model.ts` concentra a composição resiliente do modelo; `ModelUnavailableError` é definido na camada de domínio/serviço e traduzido para `503` na borda HTTP (`server.ts`); `chat-controller.ts` permanece responsável apenas pela validação e serialização HTTP.
- **II. Validação nas fronteiras**: PASS — `OPENROUTER_MODEL_FALLBACK` é validado com Zod (`z.string().trim().min(1)`) junto a `OPENROUTER_API_KEY` e `OPENROUTER_MODEL`; opções da fábrica também são validadas.
- **III. Testes e qualidade**: PASS — cada comportamento (validação de env, sucesso após retry no primário, fallback para reserva, evento `fallback` com `node`, `metrics.modelUsed` e `503` sanitizado) terá testes `node:test` determinísticos escritos antes da implementação, seguidos por `npm test` e `npm run typecheck`.
- **IV. Segurança e secrets**: PASS — `.env` nunca é lido nem versionado; apenas `.env.example` é atualizado; `reason` do evento `fallback`, logs e respostas `503` são sanitizados para não vazar `OPENROUTER_API_KEY` ou payloads internos do provedor.
- **V. Simplicidade e efeitos controlados**: PASS — reutiliza `withRetry`, `withFallbacks`, `BaseChatModel` e `AsyncLocalStorage` nativo do Node.js 24, sem novas bibliotecas nem alterações de banco de dados.

Nenhum gate constitucional bloqueia a Fase 0.

## Design Decisions

- **Adaptador `ResilientChatModel extends BaseChatModel` em `src/agents/model.ts`**: encapsula os modelos primário (`OPENROUTER_MODEL`) e reserva (`OPENROUTER_MODEL_FALLBACK`), ambos criados com `maxRetries: 0` no `ChatOpenAI`, e aplica `primaryRunnable.withRetry({ stopAfterAttempt }).withFallbacks([observedFallbackRunnable])` em chamadas diretas (`_generate`/`invoke`), em `bindTools` e em `withStructuredOutput`. Isso satisfaz o uso explícito de `withRetry` + `withFallbacks` sem perder os métodos de `BaseChatModel` exigidos por `createReactAgent` e pelas demais estratégias.
- **Política padrão de tentativas**: `stopAfterAttempt: 2` no primário (1 tentativa inicial + 1 retry antes do fallback), configurável via opção interna `maxPrimaryAttempts` (default `2`) juntamente com `clientFactory` opcional para testes unitários rápidos e determinísticos.
- **Observabilidade contextual por turno e por nó**: `AsyncLocalStorage` em `src/agents/model.ts` rastreia o modelo efetivamente utilizado no turno síncrono e o `GraphNode` ativo (`context`, `router`, `react`, `plan-and-execute`, `reflect:react`), enquanto uma `WeakMap` associa metadados de fallback à `AIMessage` retornada para que `react.ts` insira o evento `fallback` na posição cronológica exata ao reconstruir o trace das mensagens do agente. Execuções assíncronas em background (`learningReflector`) rodam fora do escopo síncrono do turno.
- **Semântica consistente de `metrics.modelUsed`**: retorna `OPENROUTER_MODEL_FALLBACK` se ao menos uma chamada síncrona do turno recorreu com sucesso ao modelo reserva; caso contrário, retorna `OPENROUTER_MODEL` (ou o `primaryModel` injetado na inicialização do servidor). Em testes unitários isolados com dublês puros sem modelo configurado, retorna `null` sem consultar `process.env`.
- **Falha total -> `ModelUnavailableError` -> HTTP `503`**: como `RunnableWithFallbacks` relança o erro inicial quando primário e reserva falham, o pipeline resiliente intercepta a falha terminal (exceto quando o `AbortSignal` já foi abortado pelo timeout do chat, preservando `504`) e lança `ModelUnavailableError`, traduzido em `src/http/server.ts` para `503` com `{ error: { code: "MODEL_UNAVAILABLE", message: "Language model is temporarily unavailable" } }`, antes de qualquer gravação de mensagem do assistente na conversa.

## Phase 0: Research

Ver [research.md](./research.md). A inspeção de `@langchain/core`, `@langchain/langgraph/prebuilt` e dos consumidores de `createModel` no repositório resolveu a integração entre `RunnableWithFallbacks` e `BaseChatModel`, a contagem de retries, a propagação contextual de eventos `fallback` e a distinção entre `503`, `504` e `500`.

## Phase 1: Design & Contracts

- [Data model](./data-model.md): configuração validada, evento de trace `fallback`, extensão `metrics.modelUsed`, `ModelUnavailableError` e transições de tentativa/fallback.
- [Chat & environment contract](./contracts/chat-api.md): `.env.example`, payload `200` com `metrics.modelUsed` e evento `fallback` no trace, e payload `503` (`MODEL_UNAVAILABLE`).
- [Quickstart](./quickstart.md): roteiro determinístico de validação por testes e verificação manual opcional via HTTP.

## Project Structure

### Documentation (this feature)

```text
specs/014-model-resilience/
├── plan.md              # Este plano (/speckit-plan)
├── research.md          # Fase 0 (/speckit-plan)
├── data-model.md        # Fase 1 (/speckit-plan)
├── quickstart.md        # Fase 1 (/speckit-plan)
├── contracts/
│   └── chat-api.md      # Fase 1 (/speckit-plan)
└── tasks.md             # Fase 2 (/speckit-tasks - não criado neste comando)
```

### Source Code (repository root)

```text
.env.example                         # Documenta OPENROUTER_MODEL_FALLBACK=
src/
├── agents/
│   ├── model.ts                     # Validação Zod, ResilientChatModel (withRetry + withFallbacks) e escopo de observabilidade
│   ├── model.test.ts                # Testes determinísticos de env, retry, fallback e ModelUnavailableError
│   ├── types.ts                     # Variante "fallback" em TraceEventDraft e modelUsed opcional em métricas
│   ├── trace.ts                     # Formatação legível do evento [fallback]
│   ├── trace.test.ts                # Cobertura de formatação e sequência do evento fallback
│   ├── production-graph.ts          # Escopo de nó "router", modelFactory opcional e captura do evento fallback
│   ├── production-graph.test.ts     # Cobertura de fallback e falha 503/ModelUnavailableError no roteador/estratégia
│   ├── react.ts                     # Inclusão cronológica de eventos fallback por AIMessage no nó "react"
│   ├── plan-and-execute.ts          # Escopo de nó "plan-and-execute" em planner/executor/replanner
│   └── reflection.ts                # Escopo de nó reflect:<strategy> na crítica
├── services/
│   ├── domain-errors.ts             # Classe ModelUnavailableError (MODEL_UNAVAILABLE)
│   ├── chat-service.ts              # Escopo de turno e nó "context" na sumarização, cálculo de metrics.modelUsed
│   └── chat-service.test.ts         # Cobertura de modelUsed, fallback em sumarização/grafo e não-persistência em 503
├── controllers/
│   └── chat-controller.ts           # Serialização de metrics.modelUsed na resposta 200
└── http/
    ├── server.ts                    # Validação/injeção de modelFactory + primaryModel e mapeamento ModelUnavailableError -> 503
    └── server.test.ts               # Testes HTTP ponta a ponta para modelUsed, trace fallback e resposta 503 sanitizada
```

**Structure Decision**: Manter a estrutura de projeto único existente em `src/`, concentrando a mecânica de `withRetry` + `withFallbacks` e o rastreamento contextual em `src/agents/model.ts`, estendendo os contratos existentes de trace/métricas/erros em seus módulos dedicados e preservando a separação Model/Agent → Service → Controller/HTTP exigida pela Constituição.

## Complexity Tracking

Nenhuma violação constitucional.

## Constitution Check (post-design)

- **I. Arquitetura em camadas e contratos**: PASS — nenhuma camada é contornada; `ModelUnavailableError` nasce na falha terminal da camada de modelo/serviço e só é convertido em status `503` em `src/http/server.ts`.
- **II. Validação nas fronteiras**: PASS — `OPENROUTER_MODEL_FALLBACK` e opções de tentativa são validados com Zod antes de qualquer chamada externa.
- **III. Testes e qualidade**: PASS — `clientFactory` e `maxPrimaryAttempts` permitem testar retry, fallback, trace, `metrics.modelUsed` e `503` de forma 100% determinística e rápida com `node:test`.
- **IV. Segurança e secrets**: PASS — nenhuma leitura de `.env`; eventos `fallback`, logs e respostas `503` omitem chaves e mensagens brutas do provedor.
- **V. Simplicidade e efeitos controlados**: PASS — zero novas dependências externas; reutilização direta dos mecanismos nativos do LangChain e do Node.js 24.

Nenhuma violação constitucional requer justificativa.
