# Implementation Plan: Orçamento por Seção de Contexto

**Branch**: `master` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/012-context-section-budgets/spec.md`

## Summary

Centralizar a composição do contexto de chat em `src/context/context-builder.ts`, aplicando limites independentes ao histórico recente e às memórias antes de entregar a mesma pergunta a qualquer estratégia registrada no chat, inclusive estratégias decoradas com reflexão. O resumo mantém um orçamento informativo de 200 tokens, mas usa `cut: "never"` e permanece integralmente intacto. Reutilizar `estimateTokens` e scores de memória existentes; preservar instruções e mensagem atual; validar limites configuráveis com Zod e manter os cortes determinísticos, sem alterar armazenamento, chamadas ao modelo ou dependências.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, `strict: true`

**Primary Dependencies**: Zod 4.x, `@langchain/core`, `@langchain/langgraph`, `tsx`; sem novas dependências.

**Storage**: Sem alteração. O resumo e as mensagens continuam sendo lidos do `ConversationStore`; as memórias continuam vindo do `MemoryStore`.

**Testing**: `node:test` via `tsx`; testes unitários do builder, integração do `ChatService` com estratégias fakes, `npm run typecheck` e `npm test`.

**Target Platform**: Serviço Express e estratégias do OpsPilot em Node.js 24, Linux.

**Project Type**: Serviço web Express com agente e estratégias de raciocínio.

**Performance Goals**: Nenhuma chamada adicional a modelos ou stores para aplicar os orçamentos. O trabalho de montagem e redução é linear no texto e nos itens já carregados para o contexto.

**Constraints**: Reutilizar `estimateTokens` (caracteres divididos por quatro, arredondados para cima); defaults de 200/1200/300 tokens estimados; resumo usa `cut: "never"` e pode exceder seu orçamento; aceitar apenas inteiros não negativos nas variáveis; erro explícito para valor inválido; não cortar instruções, mensagem atual ou mensagens/instruções internas das estratégias; não alterar o limite de oito mensagens buscadas, persistência, resposta HTTP ou recuperação de memórias.

**Scale/Scope**: Contexto enviado pelo `ChatService` para qualquer estratégia registrada e para wrappers como reflexão. O comando de arena executa estratégias sem resumo, histórico ou memórias e não passa por esse contexto; permanece inalterado.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação |
|-----------|-----------|
| I. Arquitetura em camadas e contratos | **Passa** — composição e redução puras em `src/context/`; `ChatService` integra o resultado e continua responsável pelo fluxo de aplicação. |
| II. Validação nas fronteiras | **Passa** — variáveis de ambiente de orçamento serão validadas com Zod antes de serem usadas; valores inválidos falham com identificação da chave. |
| III. Testes e qualidade | **Passa** — testes `node:test` para limites, ordenação, invariantes e integração; typecheck e suíte existentes preservados. |
| IV. Segurança e secrets | **Passa** — não ler `.env`, não adicionar segredos, não instalar dependências; documentar somente limites não secretos em `.env.example`. |
| V. Simplicidade e efeitos controlados | **Passa** — builder determinístico sem I/O e sem persistência; reaproveita o estimador existente e aplica política no ponto único de composição. |

Nenhuma violação ou exceção à constituição identificada.

**Reavaliação após pesquisa e desenho**: Todos os gates continuam passando. A solução é pura no builder, valida configuração na fronteira, não altera persistência nem adiciona chamadas externas ou dependências.

## Project Structure

### Documentation (this feature)

```text
specs/012-context-section-budgets/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── context-budgets.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── context/
│   ├── tokens.ts
│   ├── tokens.test.ts
│   ├── context-builder.ts
│   └── context-builder.test.ts
└── services/
    ├── chat-service.ts
    └── chat-service.test.ts

.env.example
```

**Structure Decision**: Projeto único de serviço Node.js. `ContextBuilder` será a fronteira pura entre os dados já carregados pelo `ChatService` e o texto de pergunta consumido pelas estratégias. O serviço substituirá sua função local `composeQuestion` pelo builder e continuará expondo o formato de métricas existente. Os testes unitários ficam ao lado do builder; os testes de integração verificam que o `ChatService` entrega contexto limitado sem alterar a seleção de estratégia.

## Complexity Tracking

Não aplicável: todas as verificações de constituição passam e não há exceções justificadas.
