# Research: Deploy da War Room (`web/`) no GitHub Pages via Actions (`018-web-pages-deploy`)

**Date**: 2026-12-18
**Spec**: [spec.md](./spec.md)

## 1. Estrutura oficial do workflow do GitHub Pages via Actions

- **Decision**: Criar `.github/workflows/deploy-pages.yml` com dois jobs separados (`build` e `deploy`):
  - `permissions` no nível do workflow com privilégio mínimo: `contents: read`, `pages: write`, `id-token: write`.
  - `concurrency` com `group: "pages"` e `cancel-in-progress: false`.
  - Gatilhos `push` nas branches `master` e `main` (com `paths` cobrindo `web/**` e `.github/workflows/deploy-pages.yml`) + `workflow_dispatch` para publicação manual sob demanda.
  - Job `build` (`ubuntu-latest`): `actions/checkout@v4` → `actions/setup-node@v4` (Node.js `24`, cache `npm` apontando para `web/package-lock.json`) → `npm --prefix web ci` → `npm --prefix web run typecheck` → `npm --prefix web test` → `npm --prefix web run build` → `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3` com `path: web/dist`.
  - Job `deploy` (`needs: build`, `ubuntu-latest`, `environment: { name: github-pages, url: ${{ steps.deployment.outputs.page_url }} }`): `actions/deploy-pages@v4` com `id: deployment`.
- **Rationale**:
  - Segue exatamente o padrão oficial recomendado pelo GitHub Pages para deploy via GitHub Actions, separando o build de `web/` da etapa de publicação no ambiente `github-pages`.
  - Executar `typecheck` e `test` antes de `build` garante que artefatos quebrados nunca sejam enviados ao `upload-pages-artifact`.
  - `cancel-in-progress: false` garante que um deploy em andamento conclua com integridade antes de iniciar o próximo.
- **Alternatives considered**:
  - *Publicar via branch `gh-pages` com `peaceiris/actions-gh-pages`*: rejeitado porque a spec exige explicitamente `upload-pages-artifact` + `deploy-pages` e permissões OIDC mínimas (`pages: write`, `id-token: write`), evitando commits automáticos no histórico Git.

## 2. Verificação automatizada sem novas dependências (`node:test`)

- **Decision**: Adicionar teste determinístico em `web/src/deploy/pages-workflow.test.ts` (executado por `npm run web:test`) validando:
  1. Presença e conteúdo obrigatório de `.github/workflows/deploy-pages.yml` (`permissions` com `contents: read`, `pages: write`, `id-token: write`; `concurrency` com `group: "pages"` e `cancel-in-progress: false`; `push` + `workflow_dispatch`; `actions/upload-pages-artifact` com `path: web/dist`; `actions/deploy-pages` no ambiente `github-pages`).
  2. Presença das seções essenciais no `README.md` (execução local API + War Room, deploy no GitHub Pages via Actions, `/opspilot/`, engrenagem da URL da API e `CORS_ORIGIN`, sem segredos).
- **Rationale**:
  - Atende ao Princípio III (*Testes primeiro* com `node:test`) e ao Princípio V (*zero novas dependências*), sem precisar adicionar um parser YAML externo ao repositório.

## 3. Conteúdo e organização do `README.md`

- **Decision**: Criar/atualizar `README.md` na raiz do repositório em português (alinhado ao idioma da documentação e specs do OpsPilot) cobrindo:
  - Visão geral do OpsPilot (API + Agente LangGraph + War Room `web/`).
  - Pré-requisitos (Node.js 24 LTS, `.env` a partir de `.env.example` sem expor segredos).
  - Execução local (API `npm run dev`, War Room `npm run web:dev` em `http://localhost:5173/opspilot/`).
  - Scripts úteis (`typecheck`, `test`, `web:typecheck`, `web:test`, `web:build`, `seed`, `mcp`).
  - Uso da War Room (chat `/chat`, **"Ver raciocínio"**, cartão **Aprovar / Negar** em `202`, engrenagem de URL da API e `CORS_ORIGIN`).
  - Deploy automático da War Room no GitHub Pages via Actions (habilitar *Settings → Pages → Source: GitHub Actions*, workflow `.github/workflows/deploy-pages.yml`, disparo manual via `workflow_dispatch` e acesso em `https://<usuario>.github.io/opspilot/`).
- **Rationale**:
  - Fornece um guia completo e direto para quem clona o repositório ou acessa a War Room publicada no GitHub Pages.
