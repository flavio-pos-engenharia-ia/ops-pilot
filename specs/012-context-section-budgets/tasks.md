# Tasks: Orçamento por Seção de Contexto

**Input**: Design documents from `specs/012-context-section-budgets/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/context-budgets.md](./contracts/context-budgets.md)

**Tests**: Incluídos porque a especificação exige testes automatizados e a constituição do projeto exige testes para lógica nova.

**Organization**: Tarefas agrupadas por história de usuário; há uma única história P1.

## Phase 1: Setup

**Purpose**: Preparar estrutura compartilhada do projeto.

Nenhuma tarefa de inicialização é necessária: Node.js, TypeScript, Zod, `node:test` e `tsx` já estão configurados. Não adicionar dependências.

---

## Phase 2: Foundational

**Purpose**: Pré-requisitos bloqueantes para as histórias.

Nenhuma tarefa fundacional nova é necessária. O estimador de tokens, os stores e o ponto comum de montagem no `ChatService` já existem; a implementação específica pertence à história abaixo.

---

## Phase 3: User Story 1 - Manter o contexto dentro dos limites por seção (Priority: P1) 🎯 MVP

**Goal**: Aplicar, em todas as estratégias do fluxo de chat, limites independentes para resumo, histórico e memórias sem alterar instruções ou a solicitação atual.

**Independent Test**: Com limites pequenos e dados conhecidos, verificar os conteúdos mantidos e removidos por seção, confirmar que os textos invariantes não mudam e que estratégias diferentes recebem o mesmo contexto limitado.

### Tests for User Story 1

> Escrever os testes antes da implementação e confirmar que falham pelo comportamento ainda não implementado.

- [X] T001 [P] [US1] Criar e executar testes unitários em `src/context/context-builder.test.ts` para defaults exatos 200/1200/300, overrides, limite zero e valores de ambiente inválidos, resumo nunca cortado mesmo acima do orçamento, limites independentes para histórico e memórias, remoção das mensagens históricas mais antigas, remoção das memórias com menor score e desempate determinístico, além da preservação de instruções, solicitação atual, ordem e entradas originais; confirmar que falham antes da implementação.
- [X] T002 [P] [US1] Adicionar e executar teste de integração em `src/services/chat-service.test.ts` com estratégias fakes de todos os tipos registrados no chat e builder configurado para limites baixos; verificar a ordem instruções-resumo-histórico-memórias-mensagem, que estratégias base e refletidas recebem contexto limitado, que resumo e mensagens persistidas não são cortados e que `contextBreakdown` reflete o contexto montado; confirmar que falha antes da integração.

### Implementation for User Story 1

- [X] T003 [US1] Implementar `buildContext` e a construção do resultado em `src/context/context-builder.ts`; validar os limites de [data-model.md — Orçamento de contexto.summary], [data-model.md — Orçamento de contexto.window] e [data-model.md — Orçamento de contexto.memories]; preservar as invariantes de [data-model.md — Entrada do contexto.instructions], [data-model.md — Entrada do contexto.summary], [data-model.md — Entrada do contexto.history], [data-model.md — Entrada do contexto.memories] e [data-model.md — Entrada do contexto.userMessage]; preservar integralmente o resumo conforme `cut: never`; aplicar as regras de redução da seção renderizada de janela e memórias; retornar [data-model.md — Contexto construído.question], [data-model.md — Contexto construído.contextBreakdown.instructions], [data-model.md — Contexto construído.contextBreakdown.memories], [data-model.md — Contexto construído.contextBreakdown.history] e [data-model.md — Contexto construído.contextBreakdown.userMessage] usando `estimateTokens` sem mutar os dados de entrada e montar na ordem instruções-resumo-histórico-memórias-mensagem.
- [X] T004 [US1] Integrar `buildContext` em `src/services/chat-service.ts`, substituindo `composeQuestion`, permitindo injetar orçamentos em `ChatServiceDependencies` para testes e preservando seleção de estratégia, ordem do prompt, métricas e persistência existentes.
- [X] T005 [P] [US1] Documentar os limites padrão `CONTEXT_BUDGET_SUMMARY=200`, `CONTEXT_BUDGET_WINDOW=1200` e `CONTEXT_BUDGET_MEMORIES=300` em `.env.example`, sem adicionar segredos.

**Checkpoint**: A história P1 deve ser verificável sem chamadas externas; qualquer estratégia do chat recebe a mesma política de orçamento e os cortes não alteram a persistência.

---

## Final Phase: Polish & Cross-Cutting Concerns

**Purpose**: Validar a implementação completa e os gates do projeto.

- [X] T006 Executar os cenários e comandos de validação de `specs/012-context-section-budgets/quickstart.md`, incluindo os testes do builder e do `ChatService`, `npm run typecheck` e `npm test`; corrigir falhas relacionadas à feature.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Nenhuma tarefa; a estrutura e as dependências existentes atendem à feature.
- **Foundational (Phase 2)**: Nenhuma tarefa; estimador, stores e fluxo comum já existem.
- **User Story 1 (Phase 3)**: Independente de outras histórias; começar após as fases sem tarefas.
- **Polish (Final Phase)**: T006 depende de T001–T005.

### User Story Dependencies

- **US1 (P1)**: Sem dependência de outras histórias; entrega o MVP inteiro.

### Task Dependencies

- T001, T002 e T005 podem começar em paralelo.
- T003 depende de T001 (testes unitários escritos e inicialmente falhando).
- T004 depende de T002 e T003 (teste de integração escrito e builder implementado).
- T005 pode ocorrer em paralelo com T001–T004 por modificar arquivo independente.
- T006 depende da conclusão de T001–T005.

### Parallel Opportunities

- **US1**: Escrever os testes unitários T001, os testes de integração T002 e atualizar `.env.example` em T005 em paralelo.
- Depois dos testes, implementar o builder em T003 em paralelo com a documentação de ambiente T005; integrar o serviço em T004 após T003.

---

## Parallel Example: User Story 1

```text
Task: T001 — testes unitários em src/context/context-builder.test.ts
Task: T002 — teste de integração em src/services/chat-service.test.ts
Task: T005 — defaults em .env.example
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Escrever T001 e T002 e confirmar que falham antes da implementação.
2. Implementar o builder em T003 e integrar no `ChatService` em T004.
3. Atualizar `.env.example` em T005.
4. Executar T006; validar primeiro os testes independentes da história e depois os gates completos.

### Incremental Delivery

1. A história P1 contém todo o escopo funcional e pode ser validada sem outras histórias.
2. Após T006, a feature estará pronta para revisão e integração; não há entrega incremental adicional prevista.

## Notes

- `[P]` marca tarefas em arquivos distintos sem dependência de tarefas incompletas.
- `[US1]` associa a tarefa à história P1 da especificação.
- A arena isolada e a persistência não mudam; os cortes são aplicados somente ao contexto efêmero enviado pelo `ChatService`.
