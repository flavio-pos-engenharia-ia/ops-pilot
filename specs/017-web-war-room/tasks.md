---
description: "Task list for War Room Web do OpsPilot (017-web-war-room)"
---

# Tasks: War Room Web do OpsPilot

**Input**: Design documents from `/specs/017-web-war-room/`
**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/war-room-and-http-api.md](./contracts/war-room-and-http-api.md), [quickstart.md](./quickstart.md)

**Tests**: Incluídos — exigidos explicitamente por **FR-012** na especificação e pelo Princípio III (*Testes primeiro* com `node:test`) da Constituição do OpsPilot.

**Organization**: Tarefas organizadas por história de usuário para permitir implementação, verificação e entrega incremental independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode executar em paralelo (arquivos distintos, sem dependência de tarefa incompleta)
- **[Story]**: História de usuário correspondente (`[US1]`, `[US2]`, `[US3]`, `[US4]`)
- Caminhos exatos de arquivos incluídos em todas as tarefas

## Path Conventions

- **Backend API**: `src/` na raiz do repositório (`src/agents/`, `src/store/`, `src/services/`, `src/controllers/`, `src/http/`)
- **War Room Web**: `web/` na raiz do repositório (`web/src/schemas/`, `web/src/api/`, `web/src/state/`, `web/src/components/`, `web/src/styles/`)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Inicializar o subprojeto isolado `web/` (Vite + React + TypeScript + Zod) sob `base: "/opspilot/"` e expor os comandos `web:*` no `package.json` raiz.

- [X] T001 Create `web/package.json` with `react`, `react-dom`, `zod`, `vite`, `@vitejs/plugin-react`, `typescript`, `tsx`, `@types/react`, `@types/react-dom`, `@types/node` and scripts (`dev`, `build`, `preview`, `typecheck`, `test`) in `web/package.json`
- [X] T002 [P] Configure strict TypeScript compiler options for browser + `react-jsx` in `web/tsconfig.json` and Vite config with `base: "/opspilot/"` in `web/vite.config.ts`
- [X] T003 [P] Create HTML entry document in `web/index.html`, update `.gitignore` for `web/node_modules` and `web/dist`, and add convenience scripts (`web:dev`, `web:build`, `web:typecheck`, `web:test`) in `package.json`
- [X] T004 Install frontend dependencies in `web/package-lock.json` via `npm --prefix web install` and verify empty TypeScript check in `web/`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Infraestrutura compartilhada que bloqueia as histórias de usuário — tokens base de design (`web/**`), schemas Zod da fronteira HTTP do cliente e estrutura base de estado da War Room.

**⚠️ CRITICAL**: Nenhuma história de usuário deve começar antes da conclusão desta fase.

- [X] T005 [P] Write unit tests for client Zod boundary schemas (`TraceEvent` 10 variants, `PublicChatMetrics`, `200`/`202` responses, approval responses, error envelopes, and API URL normalization) in `web/src/schemas/api.test.ts`
- [X] T006 Implement client Zod boundary schemas in `web/src/schemas/api.ts` conforming to `data-model.md` (`ApiConnectionConfig.apiBaseUrl`, `ThemeMode`, `TraceEvent.sequence`, `TraceEvent.node`, `TraceEvent.type` and all 10 variant fields, `PublicChatMetrics.llmCalls`, `PublicChatMetrics.latencySeconds`, `PublicChatMetrics.historyMessages`, `PublicChatMetrics.promptTokens`, `PublicChatMetrics.modelUsed`, `PublicChatMetrics.contextBreakdown`) and `contracts/war-room-and-http-api.md`
- [X] T007 [P] Create base semantic CSS tokens (spacing scale `4, 8, 12, 16, 24, 32, 48, 64` px, light/dark semantic variables, `color-scheme: light dark`, monospace `tabular-nums`, and `prefers-reduced-motion`) in `web/src/styles/tokens.css` and base layout stylesheet in `web/src/styles/app.css`
- [X] T008 [P] Implement local preference storage adapter with injectable `Storage` for `ApiConnectionConfig.apiBaseUrl` and `ThemeMode` (`data-model.md`) in `web/src/state/storage.ts`

**Checkpoint**: Fundação pronta — schemas validados, tokens semânticos disponíveis e subprojeto `web/` compilando com `node:test` ativo.

---

## Phase 3: User Story 1 - Conversar com o copiloto na War Room e inspecionar o raciocínio (Priority: P1) 🎯 MVP

**Goal**: Permitir ao plantonista conversar continuamente com `POST /chat` na War Room, visualizar estado inicial orientativo, métricas operacionais tabulares, erros acionáveis preservando rascunho e abrir **"Ver raciocínio"** com renderização tipada das 10 categorias de `TraceEvent` (inline ou via `GET /requests/:id` com cache).

**Independent Test**: Abrir a War Room em `/opspilot/`, confirmar o empty state acionável, enviar uma mensagem ao `/chat`, receber resposta `200` com métricas e `requestId`, manter `conversationId` no turno seguinte e clicar em **"Ver raciocínio"** para inspecionar as etapas ordenadas (`1..N`) tipadas por categoria.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T009 [P] [US1] Write `node:test` HTTP client tests for `sendChat` (`200 OK`, `X-Request-Id` fallback, network/HTTP error sanitization) and `fetchRequestTrace` (`GET /requests/:id`) in `web/src/api/client.test.ts`
- [X] T010 [P] [US1] Write `node:test` reducer state transition tests for sending messages, preserving `WarRoomState.draft` on failure, `conversationId` continuity, new conversation reset, and `"Ver raciocínio"` lazy-loading/caching (`AssistantAnswerItem.reasoning`) in `web/src/state/war-room-reducer.test.ts`
- [X] T011 [P] [US1] Write `node:test` rendering tests covering `EmptyWarRoomState`, `MessageTurn` metrics/toggle, `ChatComposer` error preservation, and all 10 `TraceEvent` variants in `TracePanel` in `web/src/components/components.test.tsx`

### Implementation for User Story 1

- [X] T012 [P] [US1] Implement typed HTTP client functions `sendChat` and `fetchRequestTrace` with injectable `fetch` and Zod validation in `web/src/api/client.ts`
- [X] T013 [P] [US1] Implement pure session reducer and actions in `web/src/state/war-room-reducer.ts` conforming to `data-model.md` (`WarRoomState.userId`, `WarRoomState.conversationId`, `WarRoomState.apiBaseUrl`, `WarRoomState.isSettingsOpen`, `WarRoomState.theme`, `WarRoomState.draft`, `WarRoomState.isSending`, `WarRoomState.sendError`, `WarRoomState.items`, `UserMessageItem.id`, `UserMessageItem.kind`, `UserMessageItem.content`, `UserMessageItem.createdAt`, `AssistantAnswerItem.id`, `AssistantAnswerItem.kind`, `AssistantAnswerItem.requestId`, `AssistantAnswerItem.conversationId`, `AssistantAnswerItem.answer`, `AssistantAnswerItem.metrics`, `AssistantAnswerItem.createdAt`, `AssistantAnswerItem.reasoning`)
- [X] T014 [P] [US1] Implement `EmptyWarRoomState` with operational explanation and starter prompt actions in `web/src/components/EmptyWarRoomState.tsx` and `ChatComposer` with `<label>`, keyboard submit, draft preservation, and retry alert in `web/src/components/ChatComposer.tsx`
- [X] T015 [US1] Implement `TracePanel` rendering distinct structured layouts for all 10 `TraceEvent.type` variants (`context`, `route`, `fallback`, `thought`, `plan`, `action`, `observation`, `critique`, `summarize`, `answer` per `data-model.md`) ordered by `TraceEvent.sequence` in `web/src/components/TracePanel.tsx`
- [X] T016 [US1] Implement `MessageTurn` displaying user/assistant messages, tabular `PublicChatMetrics`, copyable `requestId`, and accessible **"Ver raciocínio"** toggle (`aria-expanded`, `aria-controls`) in `web/src/components/MessageTurn.tsx`
- [X] T017 [US1] Assemble initial War Room shell (`<header>`, `<main aria-live="polite">`, timeline, composer, and New Conversation flow) in `web/src/App.tsx` and mount application in `web/src/main.tsx`

**Checkpoint**: User Story 1 (MVP) completa e verificável independentemente — conversa contínua + empty/error states + **"Ver raciocínio"** tipado funcionando ponta a ponta.

---

## Phase 4: User Story 2 - Decidir sobre ações pendentes via cartão de Aprovar ou Negar (Priority: P1)

**Goal**: Suportar respostas HTTP `202 Accepted` para ações operacionais mutáveis quando `requireApproval: true`, renderizando na War Room um cartão interativo **Aprovar / Negar** com proteção contra cliques duplicados, feedback de erro recuperável e resolução via `POST /chat/approvals/:id`.

**Independent Test**: Enviar na War Room uma solicitação mutável (ou simular resposta `202`), verificar o cartão de aprovação pendente com resumo e argumentos, acionar **Aprovar** ou **Negar**, confirmar bloqueio de envio duplicado e atualização do cartão + resposta resultante na mesma conversa.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T018 [P] [US2] Write `node:test` persistence and single-transition tests (`pending` → `approved` / `denied`) for `SqliteApprovalStore` and `MemoryApprovalStore` in `src/store/sqlite-approval-store.test.ts`
- [X] T019 [P] [US2] Write `node:test` service and HTTP integration tests for `requireApproval: true` returning `202 Accepted` on mutating tools (`open_incident`, `resolve_incident`) and `POST /chat/approvals/:id` (`approve`, `deny`, `404`, `409`) in `src/services/approval-service.test.ts` and `src/http/server.test.ts`
- [X] T020 [P] [US2] Write `node:test` frontend tests for `202` response handling, `decideApproval` API call, duplicate-click prevention (`approving`/`denying`), error recovery, and `ApprovalCard` rendering in `web/src/api/client.test.ts`, `web/src/state/war-room-reducer.test.ts`, and `web/src/components/components.test.tsx`

### Implementation for User Story 2

- [X] T021 [P] [US2] Define `ApprovalNotFoundError` and `ApprovalAlreadyResolvedError` in `src/services/domain-errors.ts` and implement `ApprovalStore` contract, Zod schema, and `MemoryApprovalStore` in `src/store/approval-store.ts` conforming to `data-model.md` (`PendingApproval.approvalId`, `PendingApproval.requestId`, `PendingApproval.conversationId`, `PendingApproval.userId`, `PendingApproval.route`, `PendingApproval.tool`, `PendingApproval.args`, `PendingApproval.summary`, `PendingApproval.status`, `PendingApproval.traceBeforeApproval`, `PendingApproval.metricsBeforeApproval`, `PendingApproval.createdAt`, `PendingApproval.decidedAt`)
- [X] T022 [US2] Implement `SqliteApprovalStore` transactional persistence over `OPSPILOT_DB` in `src/store/sqlite-approval-store.ts`
- [X] T023 [US2] Implement mutating-tool approval interception wrapper in `src/agents/approval-tools.ts`, extend `ChatService` (`requireApproval?: boolean`, default `false`) in `src/services/chat-service.ts`, and implement `ApprovalService` (`approve` / `deny` execution, conversation append, and `RequestTraceStore` persistence) in `src/services/approval-service.ts`
- [X] T024 [US2] Update `src/controllers/chat-controller.ts` to accept `requireApproval` and emit `202 Accepted` on pending approvals, create `POST /chat/approvals/:id` handler in `src/controllers/approvals-controller.ts`, and wire routes + `404`/`409` error mappings + `SqliteApprovalStore` lifecycle in `src/http/server.ts`
- [X] T025 [P] [US2] Extend `web/src/api/client.ts` (`decideApproval` and `202` branch in `sendChat`) and `web/src/state/war-room-reducer.ts` conforming to `data-model.md` (`ApprovalCardItem.id`, `ApprovalCardItem.kind`, `ApprovalCardItem.approvalId`, `ApprovalCardItem.requestId`, `ApprovalCardItem.conversationId`, `ApprovalCardItem.action`, `ApprovalCardItem.createdAt`, `ApprovalCardItem.decisionState`, `ApprovalCardItem.errorMessage`)
- [X] T026 [US2] Implement `ApprovalCard` component with action summary, formatted arguments, **Aprovar** / **Negar** buttons, in-flight disabled states, and retryable `role="alert"` error banner in `web/src/components/ApprovalCard.tsx` and integrate into `web/src/App.tsx`

**Checkpoint**: User Stories 1 e 2 completas — respostas `200` e `202` (cartão Aprovar/Negar) operam ponta a ponta sem regressão nos testes legados do backend.

---

## Phase 5: User Story 3 - Configurar a URL da API pela engrenagem, operar sob `/opspilot/` e comunicar entre origens (Priority: P2)

**Goal**: Permitir ao operador editar, validar, persistir e restaurar a URL da API pelo diálogo da engrenagem no cabeçalho, garantir carregamento completo sob `/opspilot/` e habilitar CORS no servidor Express expondo `X-Request-Id`.

**Independent Test**: Servir a War Room em `/opspilot/` numa origem distinta da API, abrir a engrenagem, validar rejeição de URL inválida, salvar uma URL válida (com normalização de barra final), recarregar a página confirmando persistência e executar `OPTIONS` + `POST /chat` + `GET /requests/:id` lendo `X-Request-Id` via CORS.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T027 [P] [US3] Write `node:test` HTTP tests for CORS preflight (`OPTIONS` → `204`), `Access-Control-Allow-Origin`, `Access-Control-Allow-Headers`, and `Access-Control-Expose-Headers: X-Request-Id` across `/chat`, `/chat/approvals/:id`, and `/requests/:id` in `src/http/server.test.ts`
- [X] T028 [P] [US3] Write `node:test` tests for `storage.ts` persistence/reset, URL sanitization (trimming spaces and trailing slashes), `HeaderBar` gear trigger, and `ApiSettingsDialog` validation/restore behavior in `web/src/components/components.test.tsx`

### Implementation for User Story 3

- [X] T029 [US3] Implement dependency-free CORS middleware supporting `CORS_ORIGIN` (default `"*"`), `OPTIONS` `204`, and `Access-Control-Expose-Headers: X-Request-Id` in `src/http/cors.ts` and register it at the top of `createChatApp` in `src/http/server.ts`
- [X] T030 [P] [US3] Implement `HeaderBar` displaying active normalized API endpoint, New Conversation button, theme control, and gear button (`aria-label="Configurar URL da API"`) in `web/src/components/HeaderBar.tsx`
- [X] T031 [US3] Implement accessible `<dialog>` `ApiSettingsDialog` with `<label>`, inline URL validation via `ApiConnectionConfig.apiBaseUrl` (`data-model.md`), **Salvar**, **Restaurar padrão**, and `Escape` close handling in `web/src/components/ApiSettingsDialog.tsx` and wire persistence in `web/src/App.tsx`

**Checkpoint**: War Room operável sob `/opspilot/` contra qualquer instância configurada na engrenagem com comunicação cross-origin completa.

---

## Phase 6: User Story 4 - Operar com clareza visual, tema escuro e acessibilidade completa (Priority: P2)

**Goal**: Garantir conformidade integral com `.github/instructions/design.instructions.md` e `.agents/rules/design.md` — hierarquia visual clara, escala estrita de espaçamento (`4..64` px), dark mode calibrado com alternância persistida e acessibilidade WCAG AA / teclado completo.

**Independent Test**: Auditar temas claro/escuro/sistema, verificar ausência de cores hexadecimais fixas nos componentes e de valores fora da escala `4..64` px, confirmar `tabular-nums` em todos os dados técnicos e percorrer todos os controles apenas por teclado (`Tab`, `Shift+Tab`, `Enter`, `Espaço`, `Escape`).

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T032 [P] [US4] Write automated design-guideline and accessibility audit tests verifying semantic HTML landmarks/controls, `aria-live` / `role="alert"` / `aria-expanded` attributes, theme switching (`ThemeMode` in `data-model.md`), zero hardcoded hex colors in `web/src/components/**` and `web/src/styles/app.css`, and strict spacing token usage in `web/src/components/design-compliance.test.ts`

### Implementation for User Story 4

- [X] T033 [P] [US4] Implement reactive `prefers-color-scheme: dark` synchronization and explicit `[data-theme="light" | "dark"]` switching persisted via `ThemeMode` (`data-model.md`) in `web/src/state/storage.ts` and `web/src/App.tsx`
- [X] T034 [US4] Refine component styles, dark-mode surface elevation, calibrated status badges (paired with text/icons, never color-only), WCAG AA contrast ratios (`4.5:1` text / `3:1` controls), `:focus-visible` outlines, `36px`–`44px` interactive targets, and `@media (prefers-reduced-motion: reduce)` rules in `web/src/styles/tokens.css` and `web/src/styles/app.css`

**Checkpoint**: Todas as 4 histórias de usuário implementadas e conformes às instruções de design e acessibilidade.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validação integrada final entre `src/` e `web/`, build estático sob `/opspilot/` e verificação de todos os gates de qualidade.

- [X] T035 [P] Verify static production bundle generation under `/opspilot/` (`npm run web:build`) and inspect generated asset base paths in `web/dist/index.html`
- [X] T036 Run full quality gates across repository (`npm run typecheck`, `npm test`, `npm run web:typecheck`, `npm run web:test`) and validate end-to-end scenarios documented in `specs/017-web-war-room/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Sem dependências — inicia imediatamente.
- **Foundational (Phase 2)**: Depende da Phase 1 — **BLOQUEIA** todas as histórias de usuário.
- **User Stories (Phases 3 a 6)**: Dependem da conclusão da Phase 2:
  - **US1 (Phase 3 - P1)** 🎯 MVP: Independente de US2, US3 e US4.
  - **US2 (Phase 4 - P1)**: Parte de backend (`T018`–`T024`) pode rodar 100% em paralelo com US1; integração visual do `ApprovalCard` em `web/src/App.tsx` (`T026`) conecta-se ao shell criado em `T017`.
  - **US3 (Phase 5 - P2)**: Middleware CORS no backend (`T027`, `T029`) pode rodar em paralelo com US1/US2; engrenagem na UI (`T030`, `T031`) conecta-se ao cabeçalho do shell em `web/src/App.tsx`.
  - **US4 (Phase 6 - P2)**: Consolida tema reativo, auditoria de tokens/a11y e refinamento visual sobre todos os componentes de US1–US3.
- **Polish (Phase 7)**: Depende da conclusão de US1–US4.

### User Story Dependencies

```text
Phase 1 (Setup)
   └── Phase 2 (Foundational: Zod schemas + Design tokens + Storage adapter)
          ├── Phase 3: US1 (P1 - Chat + "Ver raciocínio" tipado) 🎯 MVP
          ├── Phase 4: US2 (P1 - 202 -> Cartão Aprovar/Negar + Backend Approval flow)
          ├── Phase 5: US3 (P2 - Engrenagem URL da API + /opspilot/ + Backend CORS)
          └── Phase 6: US4 (P2 - Dark Mode reativo + Auditoria Design/WCAG AA)
                 └── Phase 7 (Polish & Full Quality Gates)
```

### Within Each User Story

- Testes `node:test` escritos primeiro e falhando antes da implementação correspondente.
- Backend segue estritamente: `DomainError` / `Store` → `Service` → `Controller` → `HTTP Server`.
- Frontend segue estritamente: `Schemas (Zod)` → `API Client / Pure Reducer` → `Components` → `App Shell`.

---

## Parallel Opportunities & Examples

### Parallel Example: Phase 2 (Foundational)

```bash
# Podem executar em paralelo após T004:
Task T005: "Write unit tests for client Zod boundary schemas in web/src/schemas/api.test.ts"
Task T007: "Create base semantic CSS tokens in web/src/styles/tokens.css and web/src/styles/app.css"
Task T008: "Implement local preference storage adapter in web/src/state/storage.ts"
```

### Parallel Example: User Story 1 (MVP)

```bash
# Testes iniciais em paralelo:
Task T009: "Write HTTP client tests in web/src/api/client.test.ts"
Task T010: "Write reducer state transition tests in web/src/state/war-room-reducer.test.ts"
Task T011: "Write component rendering tests in web/src/components/components.test.tsx"

# Implementações desacopladas em paralelo:
Task T012: "Implement typed HTTP client in web/src/api/client.ts"
Task T013: "Implement pure session reducer in web/src/state/war-room-reducer.ts"
Task T014: "Implement EmptyWarRoomState.tsx and ChatComposer.tsx"
```

### Parallel Example: User Story 2 + User Story 3 (Backend vs Frontend)

```bash
# Enquanto o frontend evolui em web/, o backend pode avançar em paralelo em src/:
Task T021: "Implement ApprovalStore contract and MemoryApprovalStore in src/store/approval-store.ts"
Task T029: "Implement dependency-free CORS middleware in src/http/cors.ts"
Task T030: "Implement HeaderBar in web/src/components/HeaderBar.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir **Phase 1: Setup** (`T001`–`T004`).
2. Concluir **Phase 2: Foundational** (`T005`–`T008`).
3. Concluir **Phase 3: User Story 1** (`T009`–`T017`).
4. **PARAR e VALIDAR**: Executar `npm run web:typecheck` e `npm run web:test` para validar o chat contínuo e o painel **"Ver raciocínio"** com todas as 10 variantes tipadas de trace.

### Incremental Delivery

1. **Setup + Foundational** → Base `web/` em `/opspilot/` com Zod e tokens de design prontos.
2. **+ US1 (P1)** → Chat operacional + **"Ver raciocínio"** tipado (MVP funcional).
3. **+ US2 (P1)** → Respostas `202` viram cartão **Aprovar / Negar** ponta a ponta com `POST /chat/approvals/:id`.
4. **+ US3 (P2)** → Engrenagem com URL da API persistida + CORS completo expondo `X-Request-Id`.
5. **+ US4 (P2) & Polish** → Alternância reativa de Dark Mode, auditoria automatizada de design/a11y, build `/opspilot/` e todos os gates verdes.
