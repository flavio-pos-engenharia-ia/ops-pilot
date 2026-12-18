# Tasks: Camada Reflection

**Input**: Design documents from `/specs/002-reflection-layer/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Incluídos porque a spec exige fluxos determinísticos sem rede e a constituição exige teste antes da lógica nova.

**Organization**: Tarefas agrupadas por história de usuário; cada tarefa cita caminhos concretos.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Preparar infraestrutura compartilhada.

Nenhuma alteração de setup é necessária: Node.js, TypeScript, Zod, LangChain, `node:test` e os comandos de teste/typecheck já existem; não serão adicionadas dependências.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Preparar dependências comuns que bloqueiem as histórias.

Nenhuma camada de infraestrutura nova é necessária. Os tipos atuais de estratégia, a factory de modelo OpenRouter, o helper de trace e a arena existente são reutilizados.

---

## Phase 3: User Story 1 - Revisar respostas com reflexão (Priority: P1) 🎯 MVP

**Goal**: Decorar uma estratégia existente com avaliação estruturada, tentativas com feedback, trace cronológico e métricas agregadas.

**Independent Test**: Usar estratégia e modelo controlados para provar aprovação imediata, reprovação com feedback, parada no limite, resultado final, erro explícito, trace sequenciado e contagem de chamadas sem rede.

### Tests for User Story 1

- [X] T001 [US1] Escrever testes `node:test` em `src/agents/reflection.test.ts` para aprovação sem repetição, reprovação seguida de execução com feedback, retorno da última resposta no limite, `maxReflections` padrão/zero/inválido, validação de `CritiqueResult.approved` e `CritiqueResult.feedback`, injeção opcional de `ReflectionOptions.modelFactory`, trace cronológico resequenciado, soma de `llmCalls` e propagação de erros; usar `specs/002-reflection-layer/data-model.md` como fonte das regras desses campos.

### Implementation for User Story 1

- [X] T002 [US1] Ampliar o tipo `ReasoningStrategy.name` para aceitar nomes decorados sem alterar a forma de entrada ou resultado em `src/agents/types.ts` (depende de T001).
- [X] T003 [US1] Implementar `withReflection(strategy, opts)` em `src/agents/reflection.ts`: validar `ReflectionOptions.maxReflections` e seu padrão conforme `specs/002-reflection-layer/data-model.md` (`ReflectionOptions.maxReflections`), aceitar a factory opcional conforme `ReflectionOptions.modelFactory`, validar a saída estruturada conforme `CritiqueResult.approved` e `CritiqueResult.feedback`, usar `createModel` por padrão, avaliar resposta/observações, acrescentar feedback à pergunta original em novas tentativas, preservar `maxIterations`, agregar eventos `critique` e traces base em sequência crescente, somar chamadas base e uma chamada por crítica iniciada, medir latência total e propagar falhas (depende de T002).

**Checkpoint**: A estratégia decorada é utilizável isoladamente; todos os fluxos de Reflection passam por doubles sem rede.

---

## Phase 4: User Story 2 - Comparar estratégias refletidas na arena (Priority: P2)

**Goal**: Selecionar ReAct e Plan-and-Execute decoradas pela CLI, mantendo opções originais e padrão atual.

**Independent Test**: Executar `runArena` com doubles nomeados para cada alias; comprovar seleção individual, passagem da mesma solicitação/limite, apresentação do resultado e disponibilidade das estratégias não refletidas.

### Tests for User Story 2

- [X] T004 [US2] Adicionar testes em `src/controllers/arena-controller.test.ts` para seleção/defaults da CLI e em `src/arena.test.ts` para confirmar o registro das duas aliases sem executar as estratégias; usar doubles e verificar que os nomes originais permanecem (depende de T003).

### Implementation for User Story 2

- [X] T005 [P] [US2] Aceitar `reflect:react` e `reflect:plan-and-execute` no schema de opções da arena, sem alterar nomes originais, padrão, parsing ou formatação dos resultados em `src/controllers/arena-controller.ts` (depende de T004).
- [X] T006 [P] [US2] Implementar em `src/arena.ts` `createArenaStrategies({ tools, modelFactory })`, recebendo `readonly StructuredToolInterface[]` e `() => BaseChatModel`, retornando ReAct, Plan-and-Execute e suas versões `withReflection`; usar `createModel` no runtime e aceitar factory controlada nos testes sem invocá-la durante a composição (depende de T004).

**Checkpoint**: As duas aliases são executáveis pela arena; estratégias originais e comportamento padrão continuam disponíveis.

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Validar o fluxo completo e manter o guia de execução alinhado.

- [X] T007 Executar `npm test` e `npm run typecheck` conforme `specs/002-reflection-layer/quickstart.md`; corrigir falhas relacionadas às alterações desta feature antes de concluir.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Nenhuma tarefa; dependências e scripts existentes são suficientes.
- **Foundational (Phase 2)**: Nenhuma tarefa; a feature reutiliza infraestrutura existente.
- **User Story 1 (Phase 3)**: Independente de outras histórias; T001 → T002 → T003.
- **User Story 2 (Phase 4)**: Depende do decorator de US1 para integrar estratégias reais; T004 → T005 e T006.
- **Polish (Phase 5)**: Depende das duas histórias; T007 valida o conjunto implementado.

### User Story Dependencies

- **User Story 1 (P1)**: Pode começar imediatamente; não depende de outra história.
- **User Story 2 (P2)**: Integra as estratégias de US1 e começa após T003; seus testes usam doubles para isolar a seleção CLI.

### Within Each User Story

- Escrever testes de comportamento antes da implementação.
- Implementar o tipo e o decorator antes de integrar a arena.
- Na US2, concluir T004 antes das implementações; T005 e T006 alteram arquivos diferentes e podem ser executadas em paralelo.

### Parallel Opportunities

- Após T004, **T005** (`src/controllers/arena-controller.ts`) e **T006** (`src/arena.ts`) podem ser executadas em paralelo: atuam em arquivos diferentes e ambas dependem apenas do decorator já implementado e dos testes da arena.
- Não há setup ou infraestrutura fundacional para paralelizar.

---

## Parallel Example: User Story 2

```text
Após T004:
Task: T005 — aceitar aliases refletidas em src/controllers/arena-controller.ts
Task: T006 — registrar estratégias decoradas em src/arena.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir T001–T003.
2. Validar o decorator com os testes determinísticos de `src/agents/reflection.test.ts`.
3. Confirmar resultado, trace e métricas sem acesso à rede; a arena não é necessária para demonstrar o MVP.

### Incremental Delivery

1. Implementar e validar US1; decorator genérico pronto.
2. Implementar US2 para disponibilizar as duas aliases na arena.
3. Executar os comandos de validação documentados em `specs/002-reflection-layer/quickstart.md`.

## Notes

- [P] identifica tarefas em arquivos distintos sem dependência entre si.
- `[US1]` e `[US2]` mapeiam às histórias de `specs/002-reflection-layer/spec.md`.
- Os limites e regras dos campos citados em `data-model.md` são canônicos; não duplicar nem redefinir suas restrições na implementação.
- Validação: `npm run typecheck` passou; `npm test` teve 34 aprovações e uma falha preexistente em `src/db/seed-json.test.ts`, cuja fixture adiciona `id: 1` embora `data/opspilot.json` já contenha esse ID. O teste não foi alterado por não estar relacionado à feature.
