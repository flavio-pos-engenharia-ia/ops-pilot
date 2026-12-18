# Tasks: Persistência Real de Operações

**Input**: Design documents from `specs/004-sqlite-ops-persistence/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`

**Tests**: Incluídos porque `spec.md` exige cobertura de armazenamento, tools e benchmark, e
a constituição exige teste antes da implementação.

**Organization**: Tasks are grouped by user story to enable independent implementation and
testing of each story.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Preparar fixture versionável e configuração de ambiente antes da persistência.

- [X] T001 [P] Mover `data/opspilot.json` para `src/fixtures/mercadinho.json` e atualizar o carregamento do fixture em `src/services/memory-seed.ts` e `src/services/memory-seed.test.ts`, preservando IDs, slugs e cenário mock.
- [X] T002 [P] Substituir `DATABASE_URL` por `OPSPILOT_DB=./data/opspilot.db` em `.env.example`.
- [X] T003 Adicionar `/data/` ao `.gitignore` depois de T001, para ignorar o banco local sem ignorar o fixture versionável em `src/fixtures/mercadinho.json`.

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Definir o contrato de persistência compartilhado antes das histórias.

**⚠️ CRITICAL**: Nenhuma história começa antes deste contrato e dos tipos estarem disponíveis.

- [X] T004 Criar `OpsStore`, enums e tipos de registros em `src/store/ops-store.ts`, reexportando temporariamente os tipos necessários por `src/services/incident-store.ts`; seguir [data-model.md](./data-model.md) para `Service.id`, `Service.slug`, `Service.name`, `Service.tier`, `Alert.id`, `Alert.service_id`, `Alert.seed_key`, `Alert.status`, `Alert.severity`, `Alert.title`, `Incident.id`, `Incident.service_id`, `Incident.title`, `Incident.severity`, `Incident.status`, `Incident.created_at`, `Incident.resolved_at`, `Incident.summary`, `Runbook.service_slug` e `Runbook.content`.

**Checkpoint**: Contrato e tipos comuns prontos para os adapters e serviços.

## Phase 3: User Story 1 - Preservar o estado operacional (Priority: P1) 🎯 MVP

**Goal**: Persistir o cenário operacional entre inicializações e manter o seed reproduzível.

**Independent Test**: Criar e semear um banco, fechar e reabrir a conexão, e confirmar que os
registros e estados permanecem intactos; repetir o seed não duplica nem redefine dados.

### Tests for User Story 1

> **TDD**: Escrever os testes antes das implementações e confirmar que falham pelos motivos
> esperados.

- [X] T005 [P] [US1] Criar testes em `src/store/sqlite-ops-store.test.ts` para construtor idempotente, persistência após reabertura de arquivo, uso de `:memory:`, seed repetido, relacionamentos e rejeição de CHECK/NOT NULL em serviços, alertas, incidentes e runbooks.
- [X] T006 [P] [US1] Adicionar teste em `src/services/incident-service.test.ts` para aceitar severidades legadas e persistir o valor canônico conforme [data-model.md](./data-model.md), campo `Incident.severity`.
- [X] T007 [P] [US1] Atualizar `src/services/memory-seed.test.ts` e `src/bench.test.ts` para confirmar que a fixture Mercadinho mantém cinco serviços, seis alertas e cenários de benchmark independentes e reproduzíveis.

### Implementation for User Story 1

- [X] T008 [P] [US1] Implementar `SqliteOpsStore` em `src/store/sqlite-ops-store.ts`, com as quatro tabelas, relações, constraints e statements preparados; seguir [data-model.md](./data-model.md) para `Service.id`, `Service.slug`, `Service.name`, `Service.tier`, `Alert.id`, `Alert.service_id`, `Alert.seed_key`, `Alert.status`, `Alert.severity`, `Alert.title`, `Incident.id`, `Incident.service_id`, `Incident.title`, `Incident.severity`, `Incident.status`, `Incident.created_at`, `Incident.resolved_at`, `Incident.summary`, `Runbook.service_slug` e `Runbook.content`.
- [X] T009 [P] [US1] Implementar `seedMercadinho` em `src/store/seed-mercadinho.ts`, usando statements preparados e conflitos de chaves naturais específicos para semear a fixture de `src/fixtures/mercadinho.json` sem apagar ou redefinir operações existentes.
- [X] T010 [P] [US1] Normalizar severidades legadas para `sev1`–`sev4` antes de persistir em `src/services/incident-service.ts`, preservando os valores aceitos pelo fluxo atual.
- [X] T011 [P] [US1] Adaptar `src/services/memory-incident-store.ts`, `src/services/memory-seed.ts` e `src/bench.ts` para o contrato `OpsStore` e a mesma fixture, mantendo estado isolado por instância no benchmark.
- [X] T012 [US1] Alterar `createRuntimeOpsTools` em `src/agents/tools.ts` para validar `OPSPILOT_DB` com Zod, criar e semear `SqliteOpsStore` por padrão e expor seu fechamento; manter o ciclo de vida correto em `src/http/server.ts` e `src/arena.ts`.

**Checkpoint**: Runtime principal persiste operações em arquivo, o store suporta `:memory:`,
e o seed e benchmark continuam reproduzíveis.

## Phase 4: User Story 2 - Consultar e acompanhar incidentes (Priority: P1)

**Goal**: Abrir, resolver e filtrar incidentes com severidade compatível com dados e callers
existentes.

**Independent Test**: Com tools conectadas a SQLite `:memory:`, abrir incidente com severidade
legada, confirmar a severidade canônica, listar por `open`, `resolved` e `all`, e resolver o
registro sem alterar incidentes preexistentes.

### Tests for User Story 2

> **TDD**: Os testes devem falhar antes de implementar a nova consulta e schema da tool.

- [X] T013 [P] [US2] Adicionar casos de listagem padrão e filtros `open`, `resolved` e `all` em `src/services/incident-service.test.ts`, incluindo ausência de registros incompatíveis com o filtro.
- [X] T014 [P] [US2] Atualizar `src/agents/tools.test.ts` para executar as tools existentes com `SqliteOpsStore(":memory:")` e testar abertura, resolução, schema inválido e `list_incidents` com filtro omitido e explícito.

### Implementation for User Story 2

- [X] T015 [US2] Implementar listagem filtrada de incidentes em `src/services/incident-service.ts`, usando `OpsStore.listIncidents` e preservando os erros de domínio para IDs ou serviços inválidos.
- [X] T016 [US2] Atualizar schemas e descrições em `src/agents/tools.ts`: adicionar `list_incidents` com enum/default `open`, aplicar `.describe()` a cada campo e revisar todas as tools pelas seis regras de `contracts/ops-tools.md`, esclarecendo especialmente quando `open_incident` deve ser usado.

**Checkpoint**: O ciclo de incidente e os filtros podem ser usados pelas tools sem consulta
direta ao armazenamento.

## Phase 5: User Story 3 - Consultar procedimentos de resposta (Priority: P2)

**Goal**: Consultar apenas o runbook do serviço solicitado e informar ausência sem substituição.

**Independent Test**: Com banco `:memory:` semeado, consultar `checkout`, `payments` e `auth`,
e confirmar que um slug inexistente retorna resultado explícito de não encontrado.

### Tests for User Story 3

> **TDD**: Criar o teste da nova tool antes da implementação.

- [X] T017 [P] [US3] Criar `src/agents/runbook-tools.test.ts` com casos de runbook existente, slug sem correspondência e confirmação de que nenhum runbook de outro serviço é retornado.

### Implementation for User Story 3

- [X] T018 [US3] Implementar a consulta de runbook no serviço em `src/services/incident-service.ts` e expor `get_runbook` em `src/agents/tools.ts`, com campo `service` descrito e resposta explícita quando não houver correspondência.

**Checkpoint**: Runbooks dos três slugs seedados são consultáveis pela tool e ausências são
explícitas.

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Remover caminhos de persistência substituídos e validar os gates do projeto.

- [X] T019 Substituir o seed JSON/MySQL pelo comando SQLite em `src/db/seed-sqlite.ts` e atualizar os scripts `seed` e `seed:mysql` em `package.json` para que o seed executável use `SqliteOpsStore` e feche a conexão.
- [X] T020 Remover adapters MySQL/JSON sem consumidores em `src/services/sequelize-incident-store.ts`, `src/services/json-incident-store.ts`, `src/services/json-incident-store.test.ts`, `src/models/database.ts`, `src/models/database.test.ts`, `src/models/service.ts`, `src/models/alert.ts`, `src/models/incident.ts`, `src/db/seed.ts`, `src/db/seed-json.ts` e `src/db/seed-json.test.ts`; remover `mysql2`, `sequelize` e `@types/sequelize` de `package.json` e atualizar `package-lock.json`.
- [X] T021 Executar `npm run typecheck`, `npm test` e os cenários de [quickstart.md](./quickstart.md); corrigir regressões nos arquivos `src/`, `package.json` e `package-lock.json` antes de concluir.

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 e T002 não dependem um do outro; T003 depende de T001 para não ignorar o fixture antes de movê-lo.
- **Foundational (Phase 2)**: T004 depende do Setup completo e bloqueia as histórias.
- **User Stories (Phase 3+)**: Cada história depende de T004. US2 depende de US1 para runtime/store SQLite; US3 depende de US1 e US2 porque os testes e tools compartilham o serviço e `src/agents/tools.ts`.
- **Polish (Phase 6)**: T019 e T020 dependem das histórias; T021 depende de todas as alterações e da remoção de código obsoleto.

### User Story Dependencies

- **US1 (P1)**: começa após T004 e o fixture de Setup; independente das outras histórias.
- **US2 (P1)**: começa após US1; depende do store SQLite e da composição por `:memory:`.
- **US3 (P2)**: começa após US1 e US2; consulta os runbooks sem alterar o ciclo de incidentes.

### Within Each User Story

- Escrever testes primeiro e confirmar a falha esperada antes da implementação.
- Em US1, T005–T007 são independentes; após esses testes, T008–T011 podem ser implementados em paralelo por atuarem em arquivos separados; T012 integra runtime depois deles.
- Em US2, T013 e T014 podem ser escritos em paralelo; T015 precede T016 porque a tool depende do comportamento do serviço.
- Em US3, T017 precede T018.

### Parallel Opportunities

- Setup: T001 e T002.
- US1: T005, T006 e T007; depois T008, T009, T010 e T011.
- US2: T013 e T014.
- US3: T017.
- US2 e US3 não são paralelos entre si porque alteram `src/services/incident-service.ts` e `src/agents/tools.ts`.

## Parallel Example: User Story 1

```text
Antes da implementação:
Task: T005 testes SQLite em src/store/sqlite-ops-store.test.ts
Task: T006 teste de compatibilidade em src/services/incident-service.test.ts
Task: T007 testes de fixture/benchmark em src/services/memory-seed.test.ts e src/bench.test.ts

Depois que os testes falharem:
Task: T008 adapter em src/store/sqlite-ops-store.ts
Task: T009 seed em src/store/seed-mercadinho.ts
Task: T010 mapeamento em src/services/incident-service.ts
Task: T011 memória/benchmark em src/services/memory-incident-store.ts e src/bench.ts
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir Setup e o contrato `OpsStore`.
2. Escrever e executar os testes de US1 primeiro.
3. Implementar schema SQLite, seed, compatibilidade de severidade, adapter em memória e
   composição runtime.
4. **STOP AND VALIDATE**: provar persistência após reabertura, idempotência e isolamento
   `:memory:`.
5. Demonstrar os dados operacionais persistidos antes de avançar para novas tools.

### Incremental Delivery

1. Setup + fundação → contrato e fixture disponíveis.
2. US1 → persistência/runtime validados independentemente.
3. US2 → listagem e ciclo de incidentes disponíveis pelas tools.
4. US3 → consulta de runbooks disponível.
5. Polish → remover backend substituído e executar typecheck, suíte completa e quickstart.

## Format Validation

- Todas as tarefas usam checkbox, ID sequencial, marcador `[P]` apenas quando paralelizáveis,
  rótulo `[US#]` nas histórias e caminhos explícitos.
- Os campos com restrições estão citados em tarefas de implementação por
  `data-model.md` e `Entity.field`.
- Não há tarefas de implementação genéricas sem arquivo ou comando de validação definido.
