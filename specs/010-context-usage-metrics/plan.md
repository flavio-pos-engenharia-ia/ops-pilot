# Implementation Plan: Métricas de Uso de Contexto

**Branch**: `010-context-usage-metrics` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/010-context-usage-metrics/spec.md`

## Summary

Expor no chat o total real de tokens de entrada reportado pelas chamadas de modelo que contribuíram para a resposta, separando esse total de uma estimativa aproximada por fonte. Reutilizar os metadados nativos de uso do LangChain, agregar as chamadas no limite das estratégias e manter o resultado indisponível quando qualquer chamada contribuinte não reportar uso. Criar uma ferramenta de conversa longa que valide a resposta da API e imprima a métrica de cada turno.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, `strict: true`

**Primary Dependencies**: `@langchain/core` 1.5.x, `@langchain/openai` 1.8.x, `@langchain/langgraph` 1.7.x, Express 5.x, Zod 4.x, `tsx`; sem novas dependências.

**Storage**: Nenhuma mudança de persistência; métricas são calculadas por requisição e não são gravadas.

**Testing**: `node:test` via `tsx`; executar `npm test` e `npm run typecheck`.

**Target Platform**: Serviço HTTP e ferramenta CLI em Node.js 24, Linux.

**Project Type**: Serviço web Express com estratégias LangGraph e utilitário CLI.

**Performance Goals**: Nenhuma chamada adicional ao modelo; agregação linear no número de chamadas e estimativa linear no tamanho dos textos, sem I/O adicional no caminho da resposta.

**Constraints**: `promptTokens` é nulo se faltar uso real em qualquer chamada que contribua à resposta; dados externos de uso e respostas HTTP devem ser validados; manter métricas existentes e não persistir os novos valores; excluir tarefas assíncronas de aprendizado que não alterem a resposta.

**Scale/Scope**: Uma resposta de chat por vez, com a soma de chamadas de geração e revisão daquela resposta; sem mudança de banco ou dependências.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação |
|-----------|-----------|
| I. Arquitetura em camadas e contratos | **Passa** — estimativa pura em `src/context/`, coleta/agregação nas estratégias e serviço, exposição no controller HTTP. |
| II. Validação nas fronteiras | **Passa** — validar metadados numéricos de uso e validar com Zod a resposta HTTP consumida pela ferramenta CLI. |
| III. Testes e qualidade | **Passa** — testes `node:test` para lógica, estratégias, resposta HTTP e CLI; typecheck e suíte existentes preservados. |
| IV. Segurança e secrets | **Passa** — sem leitura de `.env`, sem credenciais embutidas e sem novas dependências externas. |
| V. Simplicidade e efeitos controlados | **Passa** — helper puro, coleta limitada à requisição e nenhuma persistência ou chamada adicional. |

Nenhuma violação ou exceção à constituição identificada.

**Reavaliação após pesquisa e desenho**: Todos os gates continuam passando. O desenho não adiciona dependências, persistência nem chamadas ao modelo no processamento da resposta; as requisições HTTP da CLI são o comportamento de validação solicitado.

## Project Structure

### Documentation (this feature)

```text
specs/010-context-usage-metrics/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── chat-metrics.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── context/
│   ├── tokens.ts
│   └── tokens.test.ts
├── agents/
│   ├── types.ts
│   ├── react.ts
│   ├── react.test.ts
│   ├── plan-and-execute.ts
│   ├── plan-and-execute.test.ts
│   ├── reflection.ts
│   └── reflection.test.ts
├── services/
│   ├── chat-service.ts
│   └── chat-service.test.ts
├── controllers/
│   └── chat-controller.ts
├── http/
│   └── server.test.ts
├── conversa-longa.ts
└── conversa-longa.test.ts

conversa-longa.sh
```

**Structure Decision**: Estender os módulos e testes existentes do serviço, estratégias e controller. O estimador fica isolado em `src/context/`; a CLI TypeScript valida e executa as requisições, enquanto `conversa-longa.sh` oferece o ponto de entrada solicitado. Não há novo modelo de persistência.

## Complexity Tracking

Não aplicável: todas as verificações de constituição passam e não há exceções justificadas.
