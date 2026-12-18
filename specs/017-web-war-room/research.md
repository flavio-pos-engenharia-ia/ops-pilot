# Research: War Room Web do OpsPilot (`017-web-war-room`)

**Date**: 2026-12-18
**Spec**: [spec.md](./spec.md)

## 1. Estrutura do subprojeto `web/` (Vite + React + TypeScript ESM) e caminho base `/opspilot/`

- **Decision**: Criar a aplicação web em `web/` como um subprojeto isolado (`web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html` e `web/src/`) com `base: "/opspilot/"` configurado no Vite, mantendo o `package.json` e o `tsconfig.json` da raiz dedicados ao backend Node.js 24 LTS e adicionando scripts de conveniência na raiz (`web:dev`, `web:build`, `web:test`, `web:typecheck`) que delegam via `npm --prefix web`.
- **Rationale**:
  - O backend raiz usa `"module": "NodeNext"` e `"types": ["node"]`, enquanto o cliente React/Vite requer `"moduleResolution": "bundler"`, `"jsx": "react-jsx"` e tipos `DOM` / `DOM.Iterable`. Manter `web/package.json` e `web/tsconfig.json` isolados evita poluir `node_modules` e tipos globais do servidor Express/LangGraph (Princípio V da Constituição: simplicidade e isolamento).
  - Configurar `base: "/opspilot/"` em `web/vite.config.ts` garante que tanto `vite` (dev server em `http://localhost:5173/opspilot/`) quanto `vite build` (assets estáticos referenciados sob `/opspilot/assets/...`) funcionem nativamente sob o subcaminho exigido sem roteador complexo.
- **Alternatives considered**:
  - *Misturar dependências React/DOM no `package.json` e `tsconfig.json` da raiz*: rejeitado por vazar tipos `DOM` (`window`, `document`, `fetch` browser vs Node) para `src/` e aumentar risco de conflito com `NodeNext`.
  - *Adicionar `react-router-dom`*: rejeitado por ser desnecessário para uma tela única de War Room; a base `/opspilot/` do Vite resolve integralmente o subcaminho sem dependências extras.

## 2. Testes determinísticos de `web/` alinhados à Constituição (`node:test` + lógica pura)

- **Decision**: Estruturar `web/src/` separando rigorosamente lógica pura/contratos (`web/src/schemas/`, `web/src/api/`, `web/src/state/`, `web/src/components/trace-presenter.ts`) da camada visual React, executando testes automatizados com `node:test` nativo via `tsx` (e renderização estática via `react-dom/server` + simulação de cliente HTTP com `fetch` injetável), além de `tsc --noEmit` no `web/` e na raiz.
- **Rationale**:
  - A Constituição do OpsPilot estabelece `node:test` nativo executado com `tsx` e preferência por funções puras com efeitos colaterais isolados nas bordas.
  - Usando `react-dom/server` (`renderToStaticMarkup`), reducers/state machines puros para o fluxo da conversa (`200`, `202` pendente → aprovando/negando → resolvido/erro, cache de trace e persistência da engrenagem com `Storage` injetável) e validação Zod de todos os payloads HTTP, testamos 100% dos contratos, estados de UI, acessibilidade estrutural (atributos `aria-*`, `role`, `<dialog>`, `<button>`, rótulos) e todas as 10 variantes de `TraceEvent` com zero flakiness e sem precisar instalar Vitest/JSDOM pesados.
- **Alternatives considered**:
  - *Vitest + `@testing-library/react` + `jsdom`*: considerado, mas adiciona dezenas de pacotes transitivos e um segundo runner diferente do `node:test` exigido nas restrições técnicas da Constituição.

## 3. Validação Zod nas fronteiras do cliente e carregamento de "Ver raciocínio"

- **Decision**: Validar com `zod` no cliente (`web/src/schemas/api.ts`) todas as respostas recebidas da API (`POST /chat` com status `200` ou `202`, `POST /chat/approvals/:id` ou decisão equivalente, `GET /requests/:id` e envelopes de erro `{ error }` / `{ issues }`), espelhando a união discriminada `TraceEvent` de 10 variantes (`context`, `route`, `fallback`, `thought`, `action`, `observation`, `plan`, `critique`, `summarize`, `answer`). Ao clicar em **"Ver raciocínio"**:
  1. Se a mensagem já possuir `trace` validado em memória, expande imediatamente sem chamada de rede;
  2. Caso contrário, consulta `GET {apiBaseUrl}/requests/{requestId}` (onde `requestId` vem do corpo `200` ou do cabeçalho `X-Request-Id`), valida com Zod, armazena em cache no estado da mensagem e renderiza cada evento com componente específico por `event.type`.
- **Rationale**:
  - Cumpre o Princípio II da Constituição (*Validação nas fronteiras*) também na borda HTTP do frontend.
  - Mantém `POST /chat` leve por padrão (`includeTrace: false`), aproveitando integralmente `GET /requests/:id` entregue na feature `015`, mas também aceita `trace` inline caso uma resposta já o inclua.
- **Alternatives considered**:
  - *Enviar sempre `includeTrace: true` em `POST /chat`*: descartado como único caminho porque desperdiça banda quando o plantonista não abre o raciocínio e deixaria de exercitar `GET /requests/:id`; suportar `trace` inline **ou** lazy-fetch em `GET /requests/:id` oferece o melhor dos dois mundos.
  - *Renderizar eventos com `JSON.stringify(event, null, 2)`*: rejeitado porque a spec exige visualização tipada e legível para todas as 10 variantes conhecidas.

## 4. Contrato HTTP `202 Accepted` e fluxo de cartão Aprovar / Negar

- **Decision**: Padronizar o contrato `202 Accepted` de ponta a ponta entre cliente (`web/`) e servidor (`src/`):
  - **Resposta `202` em `POST /chat`** (ou endpoint compatível): retorna status `202` com cabeçalho `X-Request-Id` e corpo JSON validado por Zod:
    ```json
    {
      "status": "pending_approval",
      "approvalId": "<uuid>",
      "requestId": "<uuid>",
      "conversationId": "<uuid>",
      "action": {
        "tool": "open_incident | resolve_incident | ...",
        "summary": "Descrição legível da operação proposta",
        "args": { "...": "..." }
      },
      "expiresAt": "2026-12-18T00:30:00.000Z"
    }
    ```
    *(No cliente, o schema Zod de `202` aceita campos canônicos `approvalId`, `conversationId`, `requestId` e `action: { tool, summary?, args }`, tolerando opcionalidade de `expiresAt` e `summary` para máxima interoperabilidade com mocks ou evoluções do servidor).*
  - **Resolução da decisão (`POST /chat/approvals/:id`)**: recebe `{ "decision": "approve" | "deny", "userId": "..." }`:
    - Quando `decision === "approve"`, o backend executa a operação pendente previamente retida, registra a mensagem resultante na mesma `conversationId`, persiste o trace/métricas e responde `200` com `{ status: "approved", approvalId, requestId, conversationId, answer, metrics }`.
    - Quando `decision === "deny"`, o backend marca a pendência como negada sem executar a mutação, registra a recusa no histórico da conversa e responde `200` com `{ status: "denied", approvalId, requestId, conversationId, answer }`.
  - **Gatilho opt-in seguro no backend (`requireApproval` em `POST /chat`)**: para **não quebrar nenhum dos testes existentes de `POST /chat`** (que esperam `200` direto), `POST /chat` aceita o booleano opcional `requireApproval?: boolean` (padrão `false`; a War Room envia `requireApproval: true`). Quando `requireApproval === true` e o turno aciona uma ferramenta mutável de operação (`open_incident` ou `resolve_incident`), a execução intercepta a mutação antes de gravá-la no `OpsStore`, armazena a pendência em `ApprovalStore` (em memória / SQLite) e devolve `202 Accepted` para decisão humana na War Room. Consultas somente leitura (`list_alerts`, `list_incidents`, `get_runbook`, `check_provider_status`) continuam respondendo `200` imediatamente mesmo com `requireApproval: true`.
- **Rationale**:
  - Entrega uma experiência real e demonstrável na War Room (ex.: pedir *"Abra um incidente sev1 para o checkout"* na War Room gera de verdade um `202` com cartão **Aprovar / Negar**, e clicar em **Aprovar** cria de fato o incidente e responde na conversa!), ao mesmo tempo em que `requireApproval` com default `false` preserva **100% de retrocompatibilidade** com toda a suíte existente de `src/`.
- **Alternatives considered**:
  - *Implementar `202` apenas no frontend com mock artificial*: rejeitado porque em uso real contra `npm run dev` o cartão `202` nunca poderia ser aprovado/negado sem um endpoint correspondente no servidor, ou falharia com `404` ao clicar em Aprovar/Negar.
  - *Tornar `202` obrigatório para toda chamada `POST /chat` sem flag*: rejeitado porque quebraria testes existentes de integração de `POST /chat` que testam abertura/resolução direta sem etapa `202`.

## 5. Suporte a CORS no servidor Express (`src/http/server.ts`)

- **Decision**: Implementar um middleware CORS enxuto e sem dependências externas em `src/http/cors.ts` (registrado no topo de `createChatApp` antes das rotas), configurável via variável opcional `CORS_ORIGIN` (padrão `"*"` para permitir `http://localhost:5173` / qualquer porta local servindo `/opspilot/`):
  - Define `Access-Control-Allow-Origin` (`*` ou origem permitida com `Vary: Origin`),
  - Define `Access-Control-Allow-Methods: GET, POST, OPTIONS`,
  - Define `Access-Control-Allow-Headers: Content-Type, Accept, X-Request-Id`,
  - Define `Access-Control-Expose-Headers: X-Request-Id` (essencial para que `fetch` cross-origin no navegador consiga ler `response.headers.get("x-request-id")`),
  - Responde `204 No Content` imediatamente para requisições preflight `OPTIONS`.
- **Rationale**:
  - Zero dependências externas (sem pacote `cors` + `@types/cors`), código pequeno, auditável, puramente testável em `src/http/server.test.ts` e resolve a leitura cross-origin de `X-Request-Id` pelo cliente em `/opspilot/`.
- **Alternatives considered**:
  - *Instalar pacote `cors` do npm*: rejeitado pelo Princípio V da Constituição (*sem adicionar abstrações ou dependências desnecessárias*), já que 25 linhas cobrem preflight `OPTIONS` e `Access-Control-Expose-Headers: X-Request-Id` com precisão total.

## 6. Configuração da URL da API (Engrenagem) e Conformidade com Design Instructions (`web/**`)

- **Decision**:
  - **Engrenagem (URL da API)**: persistir em `localStorage` sob a chave `opspilot.warRoom.apiBaseUrl`. Valor padrão derivado de `import.meta.env.VITE_API_BASE_URL` (quando definido) ou `http://localhost:3000`. Validar entrada com Zod (`http:` ou `https:` via `new URL(...)`, removendo espaços nas pontas e barras finais redundantes) dentro de um `<dialog>` nativo acessível (fechamento com `Escape`, retorno de foco ao botão da engrenagem, botões **Salvar**, **Restaurar padrão** e **Cancelar**).
  - **Sistema de Design (`web/src/styles/tokens.css` e `app.css`)**:
    - Escala estrita de espaçamento em CSS Custom Properties (`--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-6: 24px`, `--space-8: 32px`, `--space-12: 48px`, `--space-16: 64px`). Zero valores mágicos fora da escala.
    - Tokens semânticos completos para Light e Dark Mode (`--bg-canvas`, `--bg-surface`, `--bg-elevated`, `--text-primary`, `--text-secondary`, `--text-muted`, `--border-subtle`, `--accent-primary`, `--status-critical`, `--status-warning`, `--status-ok`, `--status-info`), `color-scheme: light dark`, suporte automático a `@media (prefers-color-scheme: dark)` + seletor explícito `[data-theme="light" | "dark"]` persistido localmente.
    - Fonte monoespaçada + `font-variant-numeric: tabular-nums` em todos os timestamps, latências, `requestId`, `sequence`, tokens e métricas.
    - Acessibilidade WCAG AA: landmarks semânticos (`<header>`, `<main>`, `<section>`, `<dialog>`), `<label>` explícito em inputs, `aria-expanded` e `aria-controls` em **"Ver raciocínio"**, `aria-live="polite"` para novas mensagens/respostas, `role="alert"` para falhas, `:focus-visible` de alto contraste e `@media (prefers-reduced-motion: reduce)`.
- **Rationale**:
  - Atende 100% das regras em `.github/instructions/design.instructions.md` e `.agents/rules/design.md` sem depender de frameworks CSS externos pesados.
- **Alternatives considered**:
  - *Tailwind CSS ou biblioteca de componentes externa (MUI/Radix)*: rejeitado para manter o bundle enxuto, evitar dependências desnecessárias e garantir controle exato sobre os tokens semânticos e a escala de espaçamento definidos nas instruções de design do projeto.
