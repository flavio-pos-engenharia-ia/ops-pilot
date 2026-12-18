---
description: "Task list for Deploy da War Room (web/) no GitHub Pages via Actions (018-web-pages-deploy)"
---

# Tasks: Deploy da War Room (`web/`) no GitHub Pages via Actions

**Input**: Design documents from `/specs/018-web-pages-deploy/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [contracts/pages-workflow-and-readme.md](./contracts/pages-workflow-and-readme.md), [quickstart.md](./quickstart.md)

**Tests**: Incluídos — exigidos por **FR-008** e pelo Princípio III (*Testes primeiro* com `node:test`) da Constituição do OpsPilot.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode executar em paralelo (arquivos distintos, sem dependência de tarefa incompleta)
- **[Story]**: História de usuário correspondente (`[US1]`, `[US2]`, `[US3]`)
- Caminhos exatos de arquivos incluídos em todas as tarefas

---

## Phase 1: Setup

**Purpose**: Garantir estrutura de diretórios de workflows e testes de deploy.

- [X] T001 Create `.github/workflows/` and `web/src/deploy/` directories for GitHub Pages workflow and verification tests

---

## Phase 2: User Story 1 & User Story 2 - Workflow oficial do GitHub Pages com `upload-pages-artifact`, `deploy-pages`, `permissions` e `concurrency` (Priority: P1) 🎯 MVP

**Goal**: Publicar automaticamente `web/dist` (construído sob `/opspilot/` em Node.js 24 após `typecheck` e `test`) usando `actions/upload-pages-artifact` e `actions/deploy-pages`, com `permissions` mínimas (`contents: read`, `pages: write`, `id-token: write`) e `concurrency` segura (`group: "pages"`, `cancel-in-progress: false`).

**Independent Test**: Executar `npm run web:test` validando a estrutura completa de `.github/workflows/deploy-pages.yml` e rodar localmente `npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build` confirmando `web/dist/index.html` com base `/opspilot/`.

### Tests for User Stories 1 & 2 ⚠️

- [X] T002 [P] [US1] Write `node:test` workflow contract tests validating triggers (`push` on `master`/`main` + `workflow_dispatch`), Node 24 build/typecheck/test steps, `actions/upload-pages-artifact` (`path: web/dist`), `actions/deploy-pages`, `environment: github-pages`, minimal `permissions` (`contents: read`, `pages: write`, `id-token: write`), and `concurrency` (`group: "pages"`, `cancel-in-progress: false`) in `web/src/deploy/pages-workflow.test.ts`

### Implementation for User Stories 1 & 2

- [X] T003 [US1] Create GitHub Actions workflow with `build` job (`npm --prefix web ci`, `typecheck`, `test`, `build`, `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3` targeting `web/dist`) and `deploy` job (`actions/deploy-pages@v4` in `github-pages` environment) in `.github/workflows/deploy-pages.yml`
- [X] T004 [US2] Ensure `.github/workflows/deploy-pages.yml` declares minimal `permissions` (`contents: read`, `pages: write`, `id-token: write`) and `concurrency` (`group: "pages"`, `cancel-in-progress: false`) per `contracts/pages-workflow-and-readme.md`

**Checkpoint**: Workflow do GitHub Pages pronto e verificado por teste automatizado.

---

## Phase 3: User Story 3 - Documentar no `README.md` execução local, War Room e Deploy no Pages (Priority: P2)

**Goal**: Criar/atualizar `README.md` na raiz do repositório explicando como rodar a API e a War Room localmente, configurar a URL da API pela engrenagem + `CORS_ORIGIN`, e ativar/disparar o deploy no GitHub Pages via Actions.

**Independent Test**: Executar a verificação automatizada do `README.md` em `web/src/deploy/pages-workflow.test.ts` confirmando presença das seções de execução local, War Room (`/opspilot/`, engrenagem, CORS, `202` e "Ver raciocínio") e deploy no GitHub Pages (Source: GitHub Actions + `.github/workflows/deploy-pages.yml`).

### Tests for User Story 3 ⚠️

- [X] T005 [P] [US3] Add `node:test` assertions verifying `README.md` documents local API/War Room startup, `/opspilot/`, API URL gear + `CORS_ORIGIN`, and GitHub Pages Actions deployment steps in `web/src/deploy/pages-workflow.test.ts`

### Implementation for User Story 3

- [X] T006 [US3] Create/update comprehensive project documentation covering OpsPilot API, War Room `web/`, local scripts, API gear/CORS setup, and GitHub Pages Actions deployment in `README.md`

**Checkpoint**: Documentação operacional completa e verificada por teste.

---

## Phase 4: Polish & Quality Gates

**Purpose**: Confirmar que todos os gates do repositório (backend + frontend + build `/opspilot/`) passam integralmente.

- [X] T007 Run full repository quality gates (`npm run typecheck`, `npm test`, `npm run web:typecheck`, `npm run web:test`, `npm run web:build`) and verify `web/dist/index.html` references `/opspilot/assets/`

---

## Dependencies & Execution Order

- **Phase 1 (Setup)**: Inicia imediatamente (`T001`).
- **Phase 2 (US1 & US2 - P1 🎯 MVP)**: Depende da Phase 1 (`T002` → `T003` → `T004`).
- **Phase 3 (US3 - P2)**: Depende de `T001` e pode evoluir em paralelo com o workflow (`T005` → `T006`).
- **Phase 4 (Polish)**: Depende de `T001`–`T006` (`T007`).

## Implementation Strategy

1. **MVP First**: `T001`–`T004` entregam o workflow oficial de deploy no GitHub Pages com `upload-pages-artifact`, `deploy-pages` e `permissions` mínimas.
2. **Documentação**: `T005`–`T006` atualizam `README.md` com instruções completas de uso e deploy.
3. **Validação Final**: `T007` garante 100% dos testes e builds verdes.
