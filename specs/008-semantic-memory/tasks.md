# Tasks: Memória Semântica por Usuário

**Input**: Design documents from `specs/008-semantic-memory/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/chat-api.md`

**Tests**: Incluídos porque a especificação exige testar recall sem palavras em comum e a constituição exige testes `node:test` para lógica nova. Testes determinísticos devem preceder a implementação; o smoke test do modelo real é opt-in.

**Organization**: Tasks agrupadas por história para permitir implementação e validação incremental.

## Phase 1: Setup

**Purpose**: Adicionar a dependência necessária para inferência local.

- [X] T001 Adicionar `@huggingface/transformers` às dependências e atualizar `package.json` e `package-lock.json`.

---

## Phase 2: Foundational

**Purpose**: Definir o contrato de memória compartilhado pelas histórias.

- [X] T002 Definir `MemoryStore`, `MemoryMatch` e seus tipos de operação em `src/memory/memory-store.ts`, mapeando os campos retornados para `Memory.id`, `Memory.fact` e `Memory.created_at` conforme `specs/008-semantic-memory/data-model.md`.

**Checkpoint**: Contrato pronto; a implementação do store e a integração com chat podem começar.

---

## Phase 3: User Story 1 - Registrar e recuperar fatos relevantes (Priority: P1) 🎯 MVP

**Goal**: Registrar fatos persistentes por usuário e recuperá-los por significado, incluindo consultas sem palavras em comum.

**Independent Test**: Com embeddings determinísticos, registrar um fato e consultá-lo por uma frase semanticamente próxima sem palavras compartilhadas; confirmar que recall aplica o limite de similaridade, retorna até três resultados e nunca mistura usuários. Reabrir o banco de teste e confirmar persistência.

### Tests for User Story 1

- [X] T003 [P] [US1] Criar testes de inicialização lazy singleton e validação do vetor em `src/memory/embeddings.test.ts`, além de um smoke test do modelo real opt-in em `src/memory/embeddings.integration.test.ts`.
- [X] T004 [P] [US1] Criar testes com SQLite `:memory:` e embeddings determinísticos para remember, recall sem palavras em comum, isolamento por usuário, limiar `0.3`, ordenação top-3 e persistência em `src/store/sqlite-memory-store.test.ts`.

### Implementation for User Story 1

- [X] T005 [US1] Implementar em `src/memory/embeddings.ts` o pipeline `feature-extraction` com `onnx-community/all-MiniLM-L6-v2-ONNX`, mean pooling, normalização e inicialização lazy singleton, limpando a promise cacheada após falha.
- [X] T006 [US1] Implementar schema SQLite, codec BLOB, mapeamento de registros e operações iniciais remember/recall em `src/store/sqlite-memory-store.ts`, aplicando as definições canônicas de `Memory.id`, `Memory.user_id`, `Memory.fact`, `Memory.embedding` e `Memory.created_at` em `specs/008-semantic-memory/data-model.md`.

**Checkpoint**: US1 pode ser validada sem HTTP, OpenRouter ou download de modelo; a busca usa embeddings injetados nos testes.

---

## Phase 4: User Story 3 - Usar lembranças durante o chat (Priority: P1)

**Goal**: Exigir `userId` em `/chat` e incluir somente lembranças relevantes desse usuário no contexto da estratégia.

**Independent Test**: Com estratégia e store fake, enviar chat com `userId` e confirmar que o prompt recebe fatos desse usuário; confirmar que outro usuário não os recebe, ausência de resultados mantém o chat funcional e falha de recall não chama a estratégia.

### Tests for User Story 3

- [X] T007 [P] [US3] Atualizar fixtures existentes em `src/services/chat-service.test.ts` e `src/services/chat-service.persistence.test.ts` e testar contexto de memória, ausência de resultados e falha de recall em `src/services/chat-service.test.ts`.
- [X] T008 [P] [US3] Atualizar fixtures HTTP existentes e testar `userId` obrigatório, isolamento no prompt e resposta `503 MEMORY_UNAVAILABLE` em `src/http/server.test.ts`.

### Implementation for User Story 3

- [X] T009 [US3] Criar `MemoryUnavailableError` em `src/services/domain-errors.ts`; atualizar `ChatRequest` e dependências do `ChatService` para receber `userId` e `MemoryStore`, traduzir falhas de recall para esse erro e compor o prompt apenas com os fatos retornados em `src/services/chat-service.ts`.
- [X] T010 [US3] Validar `userId` como string não vazia após trim e encaminhá-lo ao serviço em `src/controllers/chat-controller.ts`.
- [X] T011 [US3] Compor e fechar o `SqliteMemoryStore` em `startServer` e mapear `MemoryUnavailableError` para `503 MEMORY_UNAVAILABLE` em `src/http/server.ts`.

**Checkpoint**: `/chat` continua funcionando sem resultados de memória e falha explicitamente sem executar a estratégia quando recall não pode ser concluído.

---

## Phase 5: User Story 2 - Evitar duplicatas e esquecer fatos (Priority: P2)

**Goal**: Não criar duplicatas acima do limiar solicitado e permitir que cada usuário esqueça somente suas próprias lembranças.

**Independent Test**: Registrar formulações com similaridade acima e exatamente igual a `0.92`; confirmar que só a primeira é deduplicada. Esquecer uma lembrança própria e confirmar que uma tentativa com ID de outro usuário não a remove nem a revela.

### Tests for User Story 2

- [X] T012 [P] [US2] Adicionar testes para deduplicação estrita `> 0.92`, caso de fronteira `0.92`, concorrência de remember, esquecimento e isolamento por proprietário em `src/store/sqlite-memory-store.test.ts`.

### Implementation for User Story 2

- [X] T013 [US2] Implementar deduplicação atômica por usuário em `src/store/sqlite-memory-store.ts`, respeitando o limiar estrito e a precisão Float32 definida em `specs/008-semantic-memory/data-model.md`; manter o `forget` condicionado a `Memory.id` e `Memory.user_id` conforme esse modelo.

**Checkpoint**: US2 pode ser validada diretamente pelo contrato `MemoryStore`, sem adicionar endpoints HTTP.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Manter o guia executável e verificar os gates do projeto.

- [X] T014 Atualizar `specs/008-semantic-memory/quickstart.md` com os comandos exatos para testes determinísticos, smoke test opt-in `OPSPILOT_MODEL_SMOKE=1 node --import tsx --test src/memory/embeddings.integration.test.ts` e validação HTTP.
- [X] T015 Executar os cenários e comandos de `specs/008-semantic-memory/quickstart.md`, `npm run typecheck` e `npm test`; corrigir falhas nos arquivos da feature antes de concluir.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: independente; instala o pacote necessário.
- **Foundational (Phase 2)**: depende de Setup e bloqueia as histórias por definir o contrato compartilhado.
- **User Story 1 (Phase 3)**: depende de Foundation; cria o embedding e a primeira implementação persistente.
- **User Story 3 (Phase 4)**: depende de US1 para integrar o store real ao serviço HTTP; seus testes podem usar store fake.
- **User Story 2 (Phase 5)**: depende de US1, pois amplia o comportamento do store implementado nessa história.
- **Polish (Phase 6)**: depende das histórias selecionadas para entrega.

### User Story Dependencies

- **US1 (P1)**: começa após Foundation; sem dependências de outras histórias.
- **US3 (P1)**: requer US1 para composição de runtime; seus testes de serviço e HTTP usam dependências fake.
- **US2 (P2)**: requer US1; pode ser desenvolvida em paralelo com US3 depois de US1 porque modifica o adapter de SQLite, enquanto US3 modifica serviço/controller/HTTP.

### Within Each User Story

- Escrever testes antes da lógica de cada história e confirmar que falham pelo comportamento ausente.
- Manter o contrato antes dos consumidores; manter o codec e o schema antes das operações SQLite.
- Na US3, implementar serviço antes do controller e da composição/error mapping do servidor.
- Executar testes focados no checkpoint de cada história; executar a suíte completa na fase de Polish.

### Parallel Opportunities

- **Após T002**: T003 e T004 podem ser escritos em paralelo, pois alteram arquivos diferentes.
- **Após US1**: T007 e T008 podem ser escritos em paralelo; T012 também pode ser escrito em paralelo com ambos, pois cada tarefa altera um arquivo de teste distinto.
- **Após os testes de US3**: T009–T011 são sequenciais por dependências de serviço → controller → servidor.
- **Após US1**: a implementação T013 da US2 pode ocorrer em paralelo com T009–T011 da US3, pois os arquivos de implementação são distintos.

## Parallel Examples

### User Story 1

```text
Task T003: testes de singleton e smoke do embedding em src/memory/embeddings.test.ts e src/memory/embeddings.integration.test.ts
Task T004: testes do store em src/store/sqlite-memory-store.test.ts
```

### User Story 3

```text
Task T007: testes do serviço em src/services/chat-service.test.ts
Task T008: testes HTTP em src/http/server.test.ts
```

### User Stories 2 e 3, após US1

```text
Task T013: implementação de deduplicação/forget em src/store/sqlite-memory-store.ts
Tasks T009–T011: integração do recall em src/services/chat-service.ts, src/controllers/chat-controller.ts e src/http/server.ts
```

## Implementation Strategy

### MVP técnico

1. Concluir Setup e Foundation.
2. Concluir US1 e validar o fluxo de remember/recall com dados e embeddings determinísticos.
3. Executar o smoke test real opt-in se houver rede/cache disponível.

### MVP visível no chat

US1 isolada valida a memória, mas a entrega visível ao usuário exige também US3. Depois de US1, integrar e validar US3 para disponibilizar recall em `/chat`; adicionar US2 para deduplicação e esquecimento controlado.

### Incremental Delivery

1. US1 entrega memória persistente e busca semântica verificável de forma isolada.
2. US3 torna os resultados da memória disponíveis no chat, sem alterar o formato de sucesso.
3. US2 acrescenta deduplicação e esquecimento por proprietário.
4. Executar os gates completos e o walkthrough do `quickstart.md`.

## Notes

- `[P]` identifica tarefas que alteram arquivos distintos e não dependem de tarefas incompletas.
- O rótulo `[USn]` liga cada tarefa de história à especificação.
- A busca e os testes normais não podem depender de serviço de embeddings externo.
- O modelo real pode precisar baixar pesos no primeiro smoke test; não executar esse teste opt-in como parte da suíte padrão.
