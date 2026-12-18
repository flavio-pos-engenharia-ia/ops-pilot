---

description: "Task list for the Chat API feature"
---

# Tasks: API de Chat

**Input**: Design documents from `specs/003-chat-api/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/chat-api.md`

**Tests**: Testes são necessários pela especificação e pela constituição do projeto. Escreva cada teste antes da implementação correspondente e confirme que falha pelo comportamento ausente.

**Organization**: As tarefas são agrupadas por história de usuário para permitir implementação e validação incremental.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: A tarefa pode ser executada em paralelo sem depender de arquivos incompletos de outra tarefa.
- **[Story]**: História de usuário correspondente (`US1`, `US2` ou `US3`).
- Cada tarefa indica o caminho exato dos arquivos que deve criar ou alterar.

## Phase 1: Setup

**Purpose**: Preparar dependências e estrutura do projeto.

Não são necessárias tarefas de setup: Express, Zod, TypeScript ESM estrito e `node:test` com `tsx` já estão configurados em `package.json` e `tsconfig.json`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Centralizar as estratégias existentes para que a API e a arena usem a mesma composição.

- [X] T001 Criar testes de unidade em `src/agents/index.test.ts` que verifiquem que o registro expõe `react` e `plan-and-execute` e não instancia o modelo antes da execução (`data-model.md`: `Estratégia registrada.name`, `Estratégia registrada.run`).
- [X] T002 Implementar em `src/agents/index.ts` a criação do registro de estratégias base a partir das dependências de tools e modelo, tipado com o contrato `ReasoningStrategy` (`data-model.md`: `Estratégia registrada.name`, `Estratégia registrada.run`).
- [X] T003 Refatorar `src/arena.ts` para obter estratégias base de `src/agents/index.ts` e manter os aliases refletidos existentes; confirmar a compatibilidade com `src/arena.test.ts`.

**Checkpoint**: A arena continua funcional e a composição das estratégias está centralizada; as histórias podem iniciar.

---

## Phase 3: User Story 1 - Consultar o agente pelo chat (Priority: P1) 🎯 MVP

**Goal**: Executar uma estratégia conhecida, opcionalmente refletida, e retornar resposta, trace e métricas por `POST /chat`.

**Independent Test**: Enviar solicitações ao servidor Express local com estratégias e decorator fakes determinísticos; verificar default `react`, seleção explícita, reflexão e os três campos da resposta sem rede externa.

### Tests for User Story 1

- [X] T004 [P] [US1] Criar testes de unidade em `src/services/chat-service.test.ts` para estratégia padrão, seleção explícita, conversão da mensagem e `maxIterations: 8`, além da aplicação condicional de um decorator de reflexão fake.
- [X] T005 [P] [US1] Criar teste de integração em `src/http/server.test.ts` para `POST /chat` com estratégia e decorator fakes, verificando status 200, resposta `answer`, `trace` e `metrics`, reflexão e padrão/rejeição de `PORT`, sem chamadas externas.

### Implementation for User Story 1

- [X] T006 [US1] Implementar `ChatService` em `src/services/chat-service.ts` para resolver o registro, aplicar `react`/`false` quando os campos forem omitidos, mapear a solicitação para `StrategyInput` com `maxIterations: 8` e aplicar decorator injetável apenas quando `reflect` for verdadeiro (`data-model.md`: `Solicitação de chat.message`, `Solicitação de chat.strategy`, `Solicitação de chat.reflect`, `Estratégia registrada.name`, `Estratégia registrada.run`).
- [X] T007 [US1] Implementar schema Zod e controller `POST /chat` em `src/controllers/chat-controller.ts`, validando o body e encaminhando a solicitação normalizada ao serviço; devolver o resultado sem alterar seu contrato (`data-model.md`: `Solicitação de chat.message`, `Solicitação de chat.strategy`, `Solicitação de chat.reflect`, `Resultado de chat.answer`, `Resultado de chat.trace`, `Resultado de chat.metrics.llmCalls`, `Resultado de chat.metrics.latencyMs`).
- [X] T008 [US1] Compor a aplicação Express e inicialização em `src/http/server.ts`, montar parser JSON e controller, validar `PORT` com Zod (padrão 3000), criar runtime JSON e registro real; ligar o processo a `npm run dev` por `src/index.ts`.

**Checkpoint**: Solicitações válidas para estratégias conhecidas respondem com os defaults, a seleção e o resultado definidos pelo contrato.

---

## Phase 4: User Story 2 - Receber erros de solicitação claros (Priority: P1)

**Goal**: Distinguir corpo inválido de estratégia não registrada e impedir execução em ambos os casos.

**Independent Test**: Enviar corpos ausentes, malformados ou com tipos inválidos e estratégia desconhecida ao servidor local; confirmar `400` com `issues`, `422` com erro explícito e zero chamadas à estratégia.

### Tests for User Story 2

- [X] T009 [US2] Adicionar testes de integração em `src/http/server.test.ts` para corpo inválido, JSON malformado, estratégia desconhecida e falha inesperada, verificando status/corpos e que erros não executam a estratégia nem expõem detalhes internos.

### Implementation for User Story 2

- [X] T010 [US2] Completar o tratamento de erros de entrada e estratégia em `src/controllers/chat-controller.ts`, `src/http/server.ts` e `src/services/domain-errors.ts`: preservar os issues Zod em `400`, normalizar JSON sintaticamente inválido para `400`, traduzir estratégia desconhecida para `422` e falhas inesperadas para `500` genérico com registro seguro (`data-model.md`: `Erros de fronteira.HTTP`, `Erros de fronteira.Dados retornados`).

**Checkpoint**: Entradas inválidas e nomes não registrados recebem os status e corpos definidos, sem resposta de sucesso nem execução da estratégia.

---

## Phase 5: User Story 3 - Receber resposta limitada por tempo (Priority: P2)

**Goal**: Responder com `504` quando a execução completa, incluindo reflexão, ultrapassar 180 segundos.

**Independent Test**: Usar uma estratégia controlada que não conclui e um prazo curto injetado no teste; verificar que o servidor responde `504` ao atingir o prazo, sem depender de serviços externos.

### Tests for User Story 3

- [X] T011 [P] [US3] Adicionar teste de unidade em `src/services/chat-service.test.ts` para timeout do serviço e limpeza do timer quando a estratégia termina antes do prazo.
- [X] T012 [P] [US3] Criar teste de integração em `src/http/server.test.ts` para execução fake pendente com prazo curto, verificando status `504` e corpo de timeout.

### Implementation for User Story 3

- [X] T013 [US3] Implementar limite configurável por dependência de teste e padrão de 180000 ms em `src/services/chat-service.ts`; criar erro de domínio de timeout em `src/services/domain-errors.ts` e traduzi-lo para `504` em `src/http/server.ts`, limpando o timer ao concluir. O limite encerra a espera HTTP, sem prometer cancelamento da estratégia em andamento (`data-model.md`: `Erros de fronteira.HTTP`, `Erros de fronteira.Dados retornados`).

**Checkpoint**: Uma execução longa termina com resposta `504` dentro do prazo configurado; execuções concluídas antes do prazo preservam o resultado normal.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validar o conjunto completo da feature.

- [X] T014 Executar `npm test` e `npm run typecheck`, corrigir regressões relacionadas à feature nos arquivos `src/**/*.ts` e confirmar que os cenários do `specs/003-chat-api/quickstart.md` correspondem ao contrato.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Sem tarefas; dependências e configuração existentes já atendem à feature.
- **Foundational (Phase 2)**: T001 precede T002, e T002 precede T003; todas devem concluir antes das histórias.
- **User Story 1 (Phase 3)**: Depende de T003; entrega o MVP funcional.
- **User Story 2 (Phase 4)**: Depende da rota e execução base da US1; adiciona e valida erros HTTP.
- **User Story 3 (Phase 5)**: Depende do serviço de execução da US1 e do middleware de erros consolidado na US2; adiciona timeout total e mapeamento `504`.
- **Polish (Phase 6)**: Depende das histórias que serão entregues.

### User Story Dependencies

- **US1 (P1)**: Após a fundação; independente das demais histórias.
- **US2 (P1)**: Requer a rota e o fluxo de execução estabelecidos pela US1.
- **US3 (P2)**: Requer o serviço de execução da US1 e o middleware de erros consolidado na US2.

### Within Each User Story

- Escrever os testes antes da implementação correspondente e confirmar que falham antes da correção.
- US1: T004 e T005 podem ocorrer em paralelo; depois T006, T007 e T008 em sequência.
- US2: T009 precede T010.
- US3: T011 e T012 podem ocorrer em paralelo; ambos precedem T013.

### Parallel Opportunities

- Após T003, os testes de serviço e de integração da US1 (T004 e T005) podem ser escritos em paralelo, pois ficam em arquivos distintos.
- Na US3, os testes do serviço e da resposta HTTP (T011 e T012) podem ser escritos em paralelo, pois ficam em arquivos distintos.
- Não há paralelismo entre US2 e US3: ambas alteram o tratamento HTTP e devem ser integradas em sequência para evitar conflitos.

## Parallel Example: User Story 1

```text
T004: Criar testes de unidade do ChatService em src/services/chat-service.test.ts
T005: Criar teste HTTP de sucesso em src/http/server.test.ts
```

## Parallel Example: User Story 3

```text
T011: Adicionar testes do prazo em src/services/chat-service.test.ts
T012: Criar teste HTTP de timeout em src/http/server.test.ts
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Centralizar as estratégias na Phase 2.
2. Completar US1 para servir sucesso com `react`, seleção explícita e reflexão.
3. Executar os testes de serviço e integração da US1 e validar o typecheck.
4. Parar no checkpoint da US1 para demonstrar o endpoint funcional com dependências fake.

### Incremental Delivery

1. Phase 2: reutilizar o registro de estratégia pela arena e API.
2. US1: entregar a rota de sucesso determinística (MVP).
3. US2: acrescentar erros `400` e `422` sem alterar o caminho de sucesso.
4. US3: acrescentar o prazo total e erro `504`.
5. Phase 6: executar a suíte e o typecheck completos.

## Notes

- `[P]` identifica tarefas em arquivos distintos sem dependência de implementação incompleta.
- `[US1]`, `[US2]` e `[US3]` mapeiam às histórias da especificação.
- Campos e restrições dos dados são referenciados pelo nome da entidade e campo em `data-model.md`.
- Os testes HTTP usam loopback local; não acessam OpenRouter, MySQL ou serviços externos.

## Validation Notes

- `npm run typecheck`: aprovado.
- Testes da feature e do registro/arena: 12/12 aprovados; todos os outros testes existentes: 52/52 aprovados.
- A execução completa de `npm test` resulta em 52/53: `src/db/seed-json.test.ts` falha isoladamente porque copia incidentes existentes com IDs 1–6 de `data/opspilot.json` e acrescenta outro incidente com ID 1. O fixture e o teste preexistentes não foram alterados por estarem fora do escopo desta feature.
