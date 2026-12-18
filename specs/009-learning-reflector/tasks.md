---
description: "Task list for the durable learning reflector feature"
---

# Tasks: Refletor de Aprendizado Durável

**Input**: Design documents from `specs/009-learning-reflector/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Incluídos porque a especificação e a constituição exigem validar a classificação, a execução assíncrona, o isolamento por usuário e o esquecimento. Usar doubles determinísticos; não enviar mensagens de teste a um modelo externo.

**Organization**: Tarefas agrupadas por história de usuário; os testes de cada incremento precedem sua implementação.

## Phase 1: Setup

**Purpose**: O projeto já possui Node.js/TypeScript, LangChain, Zod, SQLite e a memória semântica necessária. Não há dependências, schema ou infraestrutura de setup novos.

**Tasks**: Nenhuma tarefa de setup necessária.

---

## Phase 2: Foundational

**Purpose**: `MemoryStore`, identificação do usuário em `/chat` e persistência de lembranças já existem. Não há pré-requisito bloqueador compartilhado antes das histórias.

**Tasks**: Nenhuma tarefa fundacional necessária; iniciar pelos testes da US1.

---

## Phase 3: User Story 1 - Aprender fatos duráveis automaticamente (Priority: P1) 🎯 MVP

**Goal**: Avaliar somente a mensagem mais recente do usuário após uma resposta bem-sucedida e gravar, sem atrasar o chat, no máximo um fato durável, explícito e seguro.

**Independent Test**: Com modelo e store fake, confirmar que um fato elegível é enviado ao `remember` do usuário correto após a resposta, que pedidos pontuais/segredos/saídas inválidas não geram gravação e que uma reflexão lenta ou com falha não altera nem atrasa a resposta.

### Tests for User Story 1

> Escrever os testes primeiro e confirmar que falham pelo comportamento ainda ausente.

- [X] T001 [P] [US1] Criar testes determinísticos de saída estruturada, fato elegível, `hasLearning: false`, saída inválida, conteúdo pontual e conteúdo sensível em `src/memory/learning-reflector.test.ts`.
- [X] T002 [P] [US1] Atualizar fixtures e testar que `ChatService` envia somente a mensagem atual ao refletor, retorna sem aguardar reflexão e mantém a resposta quando o aprendizado falha em `src/services/chat-service.test.ts` e `src/services/chat-service.persistence.test.ts`.
- [X] T003 [P] [US1] Testar que a resposta HTTP e seu formato não esperam pela reflexão nem mudam quando ela fica pendente em `src/http/server.test.ts`.

### Implementation for User Story 1

- [X] T004 [US1] Implementar o `LearningReflector` com saída estruturada validada, descarte conservador de conteúdo inadequado e chamada a `MemoryStore.remember` em `src/memory/learning-reflector.ts`; cumprir `LearningDecision.hasLearning` e `LearningDecision.fact` e reutilizar o tratamento existente de `Memory.fact`, `Memory.embedding` e `Memory.created_at` conforme `specs/009-learning-reflector/data-model.md`.
- [X] T005 [US1] Integrar a reflexão não aguardada após estratégia bem-sucedida e gravação da resposta do assistente, passando somente `request.message` e o escopo correspondente a `Memory.user_id` conforme `specs/009-learning-reflector/data-model.md`, e tratar falhas sem registrar conteúdo sensível em `src/services/chat-service.ts`.
- [X] T006 [US1] Criar e injetar o refletor usando o `createModel` existente e o `SqliteMemoryStore`, sem iniciar chamadas de modelo durante o startup, em `src/http/server.ts`.

**Checkpoint**: US1 funciona isoladamente com doubles: fatos aceitos são solicitados para persistência em segundo plano; rejeições, conteúdo inseguro e falhas não alteram a resposta.

---

## Phase 4: User Story 2 - Esquecer uma preferência (Priority: P2)

**Goal**: Permitir que o agente remova uma única lembrança do usuário atual a pedido explícito, sem aceitar identidade do modelo, adivinhar o alvo ou reaprender a preferência removida.

**Independent Test**: Com memórias pré-carregadas para dois usuários, solicitar que o agente esqueça uma preferência identificável e confirmar que só o ID visível e pertencente ao usuário atual é removido; alvos ambíguos ou inexistentes não removem nada.

### Tests for User Story 2

> Escrever os testes primeiro e confirmar que falham pelo comportamento ainda ausente.

- [X] T007 [P] [US2] Criar testes de contrato da ferramenta para ID válido, ID inexistente/de outro usuário, identidade vinculada e resultado de remoção em `src/agents/memory-tools.test.ts`.
- [X] T008 [P] [US2] Testar que React recebe ferramentas adicionais por execução sem substituir suas ferramentas existentes em `src/agents/react.test.ts`.
- [X] T009 [P] [US2] Testar que Plan-and-Execute executa ferramentas adicionais por execução sem alterar seu conjunto estático em `src/agents/plan-and-execute.test.ts`.
- [X] T010 [P] [US2] Testar que `withReflection` propaga o contexto de ferramentas à estratégia original e às novas tentativas em `src/agents/reflection.test.ts`.
- [X] T011 [P] [US2] Testar que o contexto do chat apresenta IDs e fatos recuperados ao agente, fornece ferramenta vinculada ao usuário e não reaprende uma mensagem que executou `forget_preference` em `src/services/chat-service.test.ts`.

### Implementation for User Story 2

- [X] T012 [P] [US2] Definir um contexto opcional de execução com ferramentas adicionais em `src/agents/types.ts`, mantendo compatibilidade com chamadas de estratégia que não recebem contexto.
- [X] T013 [P] [US2] Implementar `forget_preference` por requisição em `src/agents/memory-tools.ts`; validar `ForgetPreferenceCall.memoryId`, vincular `ForgetPreferenceCall.userId`, retornar `ForgetPreferenceCall.forgotten` e restringir a operação a `Memory.id` e `Memory.user_id`, conforme `specs/009-learning-reflector/data-model.md`.
- [X] T014 [US2] Mesclar ferramentas da requisição com as ferramentas existentes em React e Plan-and-Execute e propagar o contexto por `withReflection` em `src/agents/react.ts`, `src/agents/plan-and-execute.ts` e `src/agents/reflection.ts`.
- [X] T015 [US2] Incluir IDs junto aos fatos recuperados, criar ferramentas limitadas aos IDs visíveis para a requisição, encaminhar o contexto à estratégia e pular aprendizado quando a trace indicar `forget_preference` em `src/services/chat-service.ts`.
- [X] T016 [US2] Injetar a fábrica da ferramenta de esquecimento com o `userId` validado e os IDs recuperados em `src/http/server.ts`, sem expor nova rota nem aceitar `userId` nos argumentos do agente.

**Checkpoint**: US2 remove somente uma lembrança visível e pertencente ao usuário atual; ambiguidades, IDs não autorizados e pedidos sem correspondência não removem nem revelam outras lembranças.

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Manter o guia executável e verificar os gates da feature e do projeto.

- [X] T017 Atualizar `specs/009-learning-reflector/quickstart.md` para refletir os caminhos finais dos testes determinísticos, os cenários de esquecimento e os comandos de validação.
- [X] T018 Executar os cenários de `specs/009-learning-reflector/quickstart.md`, `npm run typecheck` e `npm test`; corrigir falhas relacionadas à feature antes de concluir.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Nenhuma alteração necessária; dependências e estrutura já existem.
- **Foundational (Phase 2)**: Nenhum bloqueador compartilhado; o contrato de memória e a identidade do chat já estão disponíveis.
- **User Story 1 (Phase 3)**: Independente; implementa o aprendizado automático sobre `MemoryStore`.
- **User Story 2 (Phase 4)**: A entrega conversacional completa depende de US1 para criar lembranças automaticamente; a ferramenta pode ser testada com dados pré-carregados.
- **Polish (Phase 5)**: Depende de US1 e US2 completos.

### User Story Dependencies

- **US1 (P1)**: Pode começar imediatamente; não depende de outra história.
- **US2 (P2)**: Depende da conclusão de US1 para o fluxo completo de preferências aprendidas; seus testes de ferramenta podem usar lembranças pré-carregadas.

### Within Each User Story

- Escrever e executar os testes antes das implementações correspondentes.
- Em US1, implementar refletor antes da integração no `ChatService`; integrar o servidor após a dependência estar definida.
- Em US2, concluir os testes em arquivos distintos; depois implementar o contexto de execução e a ferramenta em paralelo; propagar contexto às estratégias antes da integração no `ChatService` e no servidor.
- Manter tarefas que alteram `chat-service.ts` ou `server.ts` sequenciais entre histórias.

### Parallel Opportunities

- **US1, antes da implementação**: T001, T002 e T003 alteram arquivos de teste distintos e podem ser escritos em paralelo.
- **US2, antes da implementação**: T007–T011 alteram arquivos de teste distintos e podem ser escritos em paralelo após US1.
- **US2, implementação inicial**: T012 (`src/agents/types.ts`) e T013 (`src/agents/memory-tools.ts`) alteram arquivos distintos e podem ocorrer em paralelo após os testes.
- T014 depende de T012 e T013; T015 depende de T014; T016 depende de T015.
- T017 pode ser preparado durante a fase final; T018 deve aguardar código e documentação completos.

## Parallel Examples

### User Story 1

```text
Task T001: Testar reflexão estruturada em src/memory/learning-reflector.test.ts
Task T002: Testar execução assíncrona em src/services/chat-service.test.ts e src/services/chat-service.persistence.test.ts
Task T003: Testar resposta HTTP em src/http/server.test.ts
```

### User Story 2

```text
Task T007: Testar ferramenta em src/agents/memory-tools.test.ts
Task T008: Testar contexto dinâmico em src/agents/react.test.ts
Task T009: Testar contexto dinâmico em src/agents/plan-and-execute.test.ts
Task T010: Testar propagação em src/agents/reflection.test.ts
Task T011: Testar integração de chat em src/services/chat-service.test.ts
```

Após os testes de US2:

```text
Task T012: Definir contexto em src/agents/types.ts
Task T013: Implementar ferramenta em src/agents/memory-tools.ts
```

## Implementation Strategy

### MVP técnico

1. Concluir US1 para ativar aprendizado seguro e assíncrono sem alterar a resposta.
2. Validar US1 com fakes e a suíte existente.
3. Concluir US2 antes de considerar a funcionalidade completa para uso cotidiano, para que o usuário tenha controle de remoção.

### Incremental Delivery

1. US1 acrescenta fatos explícitos e duráveis à memória isolada existente.
2. US2 acrescenta remoção conversacional por usuário e impede a regravação do alvo na mesma mensagem.
3. A fase de Polish valida o quickstart, o typecheck e toda a suíte.

## Notes

- `[P]` indica tarefas em arquivos distintos, sem dependências pendentes.
- `[US1]` e `[US2]` identificam a história atendida.
- Não adicionar chamada real ao OpenRouter aos testes padrão; usar modelos e stores fake.
- Não criar migração ou dependência nova: `MemoryStore` e `memories` já existem.
