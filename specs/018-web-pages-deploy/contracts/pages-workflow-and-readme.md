# Contracts: GitHub Pages Workflow & README (`018-web-pages-deploy`)

**Date**: 2026-12-18
**Spec**: [spec.md](./spec.md)

## 1. Contrato do Workflow (`.github/workflows/deploy-pages.yml`)

- **Triggers (`on`)**:
  - `push` em `branches: ["master", "main"]` com `paths: ["web/**", ".github/workflows/deploy-pages.yml"]`
  - `workflow_dispatch:` (disparo manual sob demanda)
- **Permissions (`permissions`)**:
  - `contents: read`
  - `pages: write`
  - `id-token: write`
- **Concurrency (`concurrency`)**:
  - `group: "pages"`
  - `cancel-in-progress: false`
- **Job `build`**:
  - `runs-on: ubuntu-latest`
  - Checkout do repositório (`actions/checkout@v4`)
  - Setup Node.js `24` com cache npm (`cache-dependency-path: web/package-lock.json`)
  - `npm --prefix web ci`
  - `npm --prefix web run typecheck`
  - `npm --prefix web test`
  - `npm --prefix web run build`
  - `actions/configure-pages@v5`
  - `actions/upload-pages-artifact@v3` com `with.path: web/dist`
- **Job `deploy`**:
  - `needs: build`
  - `runs-on: ubuntu-latest`
  - `environment`: `name: github-pages`, `url: ${{ steps.deployment.outputs.page_url }}`
  - Step `id: deployment` usando `actions/deploy-pages@v4`

## 2. Contrato de Documentação (`README.md`)

O `README.md` na raiz do repositório deve documentar:
1. Visão geral do OpsPilot (API + War Room `web/`).
2. Configuração de ambiente baseada em `.env.example` (nunca versionar `.env`).
3. Execução local da API (`npm run dev`) e da War Room (`npm run web:dev` → `http://localhost:5173/opspilot/`).
4. Recursos da War Room: chat `/chat`, **"Ver raciocínio"** (trace tipado), cartão **Aprovar / Negar** (`202`), engrenagem da URL da API e `CORS_ORIGIN`.
5. Deploy no GitHub Pages via Actions:
   - Habilitar **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   - Referência ao workflow `.github/workflows/deploy-pages.yml` (`upload-pages-artifact` + `deploy-pages`).
   - Como disparar manualmente (`workflow_dispatch`) e acessar sob `/opspilot/`.
6. Comandos de validação (`npm run typecheck`, `npm test`, `npm run web:typecheck`, `npm run web:test`, `npm run web:build`).
