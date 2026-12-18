# OpsPilot

OpsPilot é um copiloto de plantão para triagem de alertas, observabilidade e resposta a incidentes em produção. O projeto combina uma API Node.js 24 LTS com agente LangChain/LangGraph + SQLite (`src/`) e uma **War Room Web** em Vite + React + TypeScript (`web/`).

## Stack

- **Backend (`src/`)**: Node.js 24 LTS, TypeScript ESM (`strict: true`), Express 5, Zod 4, LangChain/LangGraph (OpenRouter), SQLite (`node:sqlite`) e `node:test` + `tsx`.
- **War Room Web (`web/`)**: Vite, React, TypeScript, Zod, tokens semânticos Light/Dark com escala estrita (`4..64` px) e acessibilidade WCAG AA, servida sob `base: "/opspilot/"`.

## Pré-requisitos e Configuração

1. Instale **Node.js 24 LTS**.
2. Copie `.env.example` para `.env` e preencha suas variáveis locais (nunca versione `.env`):
   - `OPENROUTER_API_KEY`
   - `OPENROUTER_MODEL` / `OPENROUTER_MODEL_FALLBACK`
   - `OPSPILOT_DB` (padrão `./data/opspilot.db`)
   - `CORS_ORIGIN` (opcional; padrão `*` para permitir acesso da War Room em outra origem, incluindo GitHub Pages)
3. Instale as dependências do backend e da War Room:

```sh
npm install
npm --prefix web install
```

## Execução Local (API + War Room)

Em dois terminais separados:

```sh
# Terminal 1: API HTTP do OpsPilot (padrão http://localhost:3000)
npm run dev

# Terminal 2: War Room Web (http://localhost:5173/opspilot/)
npm run web:dev
```

Acesse `http://localhost:5173/opspilot/` no navegador.

### Recursos da War Room (`web/`)

- **Chat operacional (`POST /chat`)**: mantém continuidade de sessão (`conversationId`), exibe métricas tabulares (`latencySeconds`, `llmCalls`, `promptTokens`, `modelUsed`, `requestId`) e oferece estado vazio orientativo + recuperação de erros preservando o rascunho.
- **"Ver raciocínio"**: expande o painel tipado com todas as 10 variantes de `TraceEvent` (`context`, `route`, `fallback`, `thought`, `plan`, `action`, `observation`, `critique`, `summarize`, `answer`), carregadas sob demanda via `GET /requests/:id` com cache local.
- **Cartão Aprovar / Negar (`HTTP 202`)**: quando uma solicitação aciona uma operação mutável (`open_incident`, `resolve_incident`) com `requireApproval: true`, o servidor responde `202 Accepted` e a War Room exibe um cartão interativo para **Aprovar** ou **Negar** via `POST /chat/approvals/:id`.
- **Engrenagem (URL da API) + CORS**: clique no ícone de engrenagem no cabeçalho para apontar a War Room para qualquer instância local ou remota da API (com validação e persistência em `localStorage`). O servidor expõe `X-Request-Id` via CORS e pode restringir origens com `CORS_ORIGIN`.

## Deploy da War Room (`web/`) no GitHub Pages via Actions

O repositório inclui o workflow oficial [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) usando `actions/upload-pages-artifact` e `actions/deploy-pages`:

1. No GitHub, abra **Settings → Pages → Build and deployment**.
2. Em **Source**, selecione **GitHub Actions**.
3. O deploy executa automaticamente a cada push em `master` (ou `main`) que altere `web/**` ou o próprio workflow, ou manualmente em **Actions → Deploy War Room to GitHub Pages → Run workflow** (`workflow_dispatch`).
4. O workflow declara permissões mínimas (`contents: read`, `pages: write`, `id-token: write`), protege deploys concorrentes (`group: "pages"`, `cancel-in-progress: false`), valida `typecheck` + `test`, compila `web/dist` sob `/opspilot/` e publica no ambiente `github-pages`.
5. Ao abrir a War Room publicada em `https://<usuario>.github.io/opspilot/`, clique na **engrenagem** para configurar a URL da API OpsPilot ativa (garantindo que `CORS_ORIGIN` na API autorize a origem do GitHub Pages ou use `*`).

## Scripts e Qualidade

```sh
# Backend
npm run typecheck      # Verificação estática TypeScript (src/)
npm test               # Suíte completa node:test (src/)
npm run seed           # Popula dados de exemplo no SQLite local
npm run mcp            # Inicia o servidor MCP (stdio)

# War Room Web (web/)
npm run web:typecheck  # Verificação estática TypeScript (web/)
npm run web:test       # Testes unitários, contratos, a11y/design e workflow Pages
npm run web:build      # Build estático de produção em web/dist (base /opspilot/)
```
