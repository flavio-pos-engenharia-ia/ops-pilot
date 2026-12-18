# Implementation Plan: Deploy da War Room (`web/`) no GitHub Pages via Actions

**Branch**: `018-web-pages-deploy` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/018-web-pages-deploy/spec.md`

## Summary

Adicionar o workflow oficial de publicação contínua da War Room (`web/`) no GitHub Pages em `.github/workflows/deploy-pages.yml` utilizando `actions/upload-pages-artifact` (sobre `web/dist`, gerado com `base: "/opspilot/"`) e `actions/deploy-pages` no ambiente `github-pages`, com permissões mínimas explícitas (`contents: read`, `pages: write`, `id-token: write`) e concorrência segura (`group: "pages"`, `cancel-in-progress: false`). Criar/atualizar o `README.md` na raiz do repositório documentando a execução local, a War Room (engrenagem de URL da API + CORS) e o deploy no GitHub Pages, acompanhado de verificação automatizada em `node:test`.

## Technical Context

**Language/Version**: YAML (GitHub Actions workflow), Markdown (`README.md`) e TypeScript ESM (`node:test` via `tsx`) sob Node.js 24 LTS.

**Primary Dependencies**: Zero novas dependências npm; uso exclusivo de GitHub Actions oficiais (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`).

**Storage**: N/A (artefato estático gerado em `web/dist` e publicado no GitHub Pages).

**Testing**: `node:test` nativo via `tsx` (`web/src/deploy/pages-workflow.test.ts` executado em `npm run web:test`), mais `npm run web:build`, `npm run web:typecheck`, `npm run typecheck` e `npm test`.

**Target Platform**: GitHub Actions (`ubuntu-latest` com Node.js 24) publicando no GitHub Pages sob `/opspilot/`.

**Project Type**: Automação CI/CD + documentação operacional para o subprojeto SPA `web/` no repositório OpsPilot.

**Performance Goals**: Cache de dependências npm de `web/package-lock.json` no runner e execução condicional por caminhos (`web/**`, `.github/workflows/deploy-pages.yml`) em push, além de `workflow_dispatch`.

**Constraints**: Permissões mínimas (`contents: read`, `pages: write`, `id-token: write`); zero segredos ou `.env` versionados; `cancel-in-progress: false` para não corromper deploys ativos; `typecheck` e `test` obrigatórios antes do `upload-pages-artifact`.

**Scale/Scope**: 1 arquivo de workflow (`.github/workflows/deploy-pages.yml`), 1 arquivo de documentação (`README.md`) e 1 suíte de validação automatizada (`web/src/deploy/pages-workflow.test.ts`).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. Arquitetura em camadas e contratos**: PASS — Não altera camadas do backend; mantém o contrato de build estático de `web/` (`web/dist` sob `/opspilot/`).
- **II. Validação nas fronteiras**: PASS — O workflow executa `typecheck` e `test` de `web/` antes de empacotar `web/dist`, impedindo publicação de artefato inválido.
- **III. Testes e qualidade**: PASS — Inclui teste `node:test` determinístico validando o manifesto do workflow e o `README.md`, mantendo `typecheck` e `test` verdes na raiz e em `web/`.
- **IV. Segurança e secrets**: PASS — Declara apenas permissões mínimas (`contents: read`, `pages: write`, `id-token: write`) via OIDC do GitHub Actions, sem PATs, sem acesso a `.env` e sem expor segredos no `README.md`.
- **V. Simplicidade e efeitos controlados**: PASS — Zero dependências externas adicionadas; workflow enxuto com dois jobs (`build` → `deploy`).

## Phase 0 & Phase 1 Artifacts

- [Research](./research.md): estrutura oficial `build` + `deploy` no GitHub Pages, estratégia de validação sem dependências extras e escopo do `README.md`.
- [Contracts](./contracts/pages-workflow-and-readme.md): contrato declarativo do workflow `.github/workflows/deploy-pages.yml` e seções obrigatórias do `README.md`.
- [Quickstart](./quickstart.md): validação local equivalente ao job `build`, gates completos e passos para ativar GitHub Pages (*Source: GitHub Actions*).

## Project Structure

### Documentation (this feature)

```text
specs/018-web-pages-deploy/
├── plan.md                                  # Este plano (/speckit-plan)
├── research.md                              # Fase 0
├── quickstart.md                            # Fase 1
├── contracts/
│   └── pages-workflow-and-readme.md         # Fase 1
├── checklists/
│   └── requirements.md                      # Checklist de qualidade da spec
└── tasks.md                                 # Fase 2 (/speckit-tasks - não criado neste comando)
```

### Source Code (repository root)

```text
.github/
└── workflows/
    └── deploy-pages.yml                     # Workflow oficial: build web/ + upload-pages-artifact + deploy-pages

README.md                                    # Documentação operacional completa (API, War Room, engrenagem/CORS e Pages)

web/
└── src/
    └── deploy/
        └── pages-workflow.test.ts           # Validação automatizada (node:test) do workflow e do README.md
```

**Structure Decision**: Posicionar o workflow no caminho padrão do GitHub Actions (`.github/workflows/deploy-pages.yml`), o guia principal na raiz (`README.md`) e o teste de conformidade junto à suíte de `web/` (`web/src/deploy/pages-workflow.test.ts`).

## Complexity Tracking

Nenhuma violação constitucional.
