# Implementation Plan: War Room Web do OpsPilot

**Branch**: `017-web-war-room` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/017-web-war-room/spec.md`

## Summary

Implementar a **War Room Web** do OpsPilot em `web/` (Vite + React + TypeScript ESM, servida sob `base: "/opspilot/"`) seguindo rigorosamente as instruções de design de `web/**` (hierarquia operacional, escala estrita `4..64` px, estados vazios e de erro acionáveis, dark mode com tokens semânticos e acessibilidade WCAG AA / teclado). No cliente, conectar o fluxo de conversa a `POST /chat`, validar toda fronteira HTTP com Zod, renderizar **"Ver raciocínio"** com apresentadores tipados para todas as 10 variantes de `TraceEvent` (usando `trace` inline ou busca sob demanda em `GET /requests/:id`), transformar respostas HTTP `202` em cartões interativos **Aprovar / Negar**, e disponibilizar configuração persistente da URL da API via diálogo da **engrenagem**. No backend (`src/`), adicionar middleware CORS sem dependências externas expondo `X-Request-Id` e suporte opt-in (`requireApproval: true`) ao ciclo `202 Accepted` + `POST /chat/approvals/:id` em camadas (Store → Service → Controller), mantendo 100% de retrocompatibilidade com toda a suíte existente.

## Technical Context

**Language/Version**: TypeScript ESM (`"type": "module"`, `strict: true`) sob Node.js 24 LTS no backend (`src/`) e TypeScript + JSX (`react-jsx`) compilado com Vite no cliente (`web/`).

**Primary Dependencies**:
- Backend (`package.json` raiz): dependências já instaladas — Express 5, Zod 4, `@langchain/core`, `@langchain/langgraph`, `@langchain/openai` (zero novas dependências de produção no backend).
- Frontend (`web/package.json`): `react`, `react-dom`, `zod`; devDependencies enxutas: `vite`, `@vitejs/plugin-react`, `typescript`, `tsx`, `@types/react`, `@types/react-dom`, `@types/node`.

**Storage**:
- Backend: SQLite via `node:sqlite` (`DatabaseSync` em `OPSPILOT_DB`, padrão `./data/opspilot.db`) para conversas, memórias, `requests`/`trace_events` e pendências de aprovação (`pending_approvals` via `SqliteApprovalStore`), com `MemoryApprovalStore` em testes isolados.
- Frontend: `localStorage` do navegador para a URL base da API (`opspilot.warRoom.apiBaseUrl`) e preferência de tema (`opspilot.warRoom.theme`), encapsulado por adaptador injetável.

**Testing**: `node:test` nativo executado com `tsx` tanto no backend (`npm test`) quanto no frontend (`npm --prefix web test`, cobrindo schemas Zod, normalização de URL/engrenagem, cliente HTTP com `fetch` fake, máquina de estados `200`/`202`/erros e renderização estrutural/a11y de todas as 10 variantes de trace via `react-dom/server`), além de `tsc --noEmit` e `vite build`.

**Target Platform**: Navegadores modernos desktop/mobile servidos sob `/opspilot/` (Light/Dark Mode, teclado completo) consumindo servidor HTTP Node.js 24 LTS em Linux/POSIX (mesma origem ou cross-origin via CORS).

**Project Type**: Aplicação web full-stack no mesmo repositório — API Express existente em `src/` + SPA Vite/React isolada em `web/`.

**Performance Goals**: Build estático enxuto sem bibliotecas pesadas de UI; resposta imediata `204` a preflights CORS; abertura instantânea de traces já em cache e busca indexada `O(E)` em `GET /requests/:id`; zero animações bloqueantes e respeito integral a `prefers-reduced-motion`.

**Constraints**:
- Cumprir integralmente `.github/instructions/design.instructions.md` e `.agents/rules/design.md` em tudo sob `web/**` (escala `4, 8, 12, 16, 24, 32, 48, 64` px, zero cores hexadecimais hardcoded em componentes, `tabular-nums` monoespaçado para métricas/IDs/timestamps, contraste WCAG AA `4.5:1` / `3:1`, HTML semântico nativo e navegação por teclado).
- Seguir Model/Store → Service → Controller no backend e validação Zod em toda fronteira HTTP (servidor e cliente).
- Nunca ler nem versionar `.env`.
- Preservar 100% dos testes existentes em `src/` passando sem regressão.

**Scale/Scope**: Subprojeto completo `web/` (1 tela principal War Room com timeline de chat, inspetor tipado de trace de 10 variantes, cartão de aprovação `202`, diálogo modal da engrenagem e seletor de tema) + extensão cirúrgica do backend para CORS (`src/http/cors.ts`) e fluxo de aprovação humana `202` (`ApprovalStore`, `ApprovalService` / integração `ChatService`, `approvals-controller.ts`).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Initial Gate (Pre-Phase 0)

- **I. Arquitetura em camadas e contratos**: PASS — No backend, o suporte a `202` e à decisão de aprovação segue `ApprovalStore` (contrato explícito) → `ChatService` / `ApprovalService` (regras e classes `DomainError`: `ApprovalNotFoundError`, `ApprovalAlreadyResolvedError`) → `chat-controller.ts` / `approvals-controller.ts` / `http/server.ts`. No frontend `web/`, a arquitetura separa contratos/schemas (`web/src/schemas/`), cliente de API (`web/src/api/`), estado puro (`web/src/state/`) e componentes de apresentação (`web/src/components/`).
- **II. Validação nas fronteiras**: PASS — Toda entrada e saída HTTP é validada com Zod: no servidor (`requireApproval`, `POST /chat/approvals/:id`, parâmetros e payloads persistidos) e no cliente (`200`, `202`, decisão de aprovação, `GET /requests/:id`, envelopes de erro e URL da engrenagem).
- **III. Testes e qualidade**: PASS — Toda lógica nova em `src/` e `web/` terá testes `node:test` determinísticos executados via `tsx` antes/junto à implementação, sem chamadas de rede reais, mantendo `typecheck` e `test` verdes nos dois alvos.
- **IV. Segurança e secrets**: PASS — Nenhum acesso a `.env`; erros renderizados na War Room são sanitizados em linguagem humana sem stack traces brutos; `X-Request-Id` é o único cabeçalho customizado exposto via CORS.
- **V. Simplicidade e efeitos controlados**: PASS — Middleware CORS escrito sem dependências externas; `web/` utiliza CSS com tokens nativos sem frameworks pesados; estado da War Room e formatação de eventos de trace são funções puras com `fetch` e `localStorage` isolados nas bordas.

## Phase 0: Research

Ver [research.md](./research.md). Todas as decisões técnicas foram consolidadas sem pendências:
1. Isolamento de `web/package.json` e `web/tsconfig.json` com `base: "/opspilot/"` no Vite.
2. Execução de testes do `web/` com `node:test` + `tsx` + `react-dom/server` para manter alinhamento com a Constituição.
3. Validação Zod espelhada das 10 variantes de `TraceEvent` e carregamento híbrido (inline ou sob demanda via `GET /requests/:id`).
4. Protocolo `202 Accepted` opt-in (`requireApproval: true`) + `POST /chat/approvals/:id` retendo ferramentas mutáveis (`open_incident`, `resolve_incident`) até decisão humana, sem afetar clientes legados.
5. Middleware CORS nativo expondo `X-Request-Id` e respondendo `OPTIONS` com `204`.
6. Tokens CSS semânticos, escala estrita `4..64` px, `<dialog>` nativo acessível na engrenagem e conformidade WCAG AA.

## Phase 1: Design & Contracts

- [Data Model](./data-model.md): `ApiConnectionConfig`, `ThemeMode`, união discriminada `TraceEvent` (10 variantes), `PendingApproval` (`ApprovalStore`) e máquina de estados imutável `WarRoomState` / `TimelineItem`.
- [Contracts](./contracts/war-room-and-http-api.md): caminho base `/opspilot/`, política CORS (`Access-Control-Expose-Headers: X-Request-Id`), contratos `POST /chat` (`200` e `202`), `POST /chat/approvals/:id`, `GET /requests/:id` e contrato de UI/acessibilidade.
- [Quickstart](./quickstart.md): instalação, gates de `typecheck`/`test`/`build` para `src/` e `web/`, execução simultânea API + Vite e roteiro de validação funcional e de acessibilidade.

## Project Structure

### Documentation (this feature)

```text
specs/017-web-war-room/
├── plan.md                                  # Este plano (/speckit-plan)
├── research.md                              # Fase 0 (/speckit-plan)
├── data-model.md                            # Fase 1 (/speckit-plan)
├── quickstart.md                            # Fase 1 (/speckit-plan)
├── contracts/
│   └── war-room-and-http-api.md             # Fase 1 (/speckit-plan)
├── checklists/
│   └── requirements.md                      # Checklist de qualidade da spec (/speckit-specify)
└── tasks.md                                 # Fase 2 (/speckit-tasks - não criado neste comando)
```

### Source Code (repository root)

```text
src/
├── agents/
│   └── approval-tools.ts                    # Wrapper puro de retenção de tools mutáveis quando requireApproval=true
├── store/
│   ├── approval-store.ts                    # Contrato ApprovalStore, schema Zod PendingApproval e MemoryApprovalStore
│   ├── sqlite-approval-store.ts             # Persistência SQLite transacional em OPSPILOT_DB (pending_approvals)
│   └── sqlite-approval-store.test.ts        # Testes isolados de persistência e transição única pending -> approved/denied
├── services/
│   ├── domain-errors.ts                     # Novos erros ApprovalNotFoundError (404) e ApprovalAlreadyResolvedError (409)
│   ├── approval-service.ts                  # Execução/negação de pendências 202, gravação na conversa e persistência de trace
│   ├── approval-service.test.ts             # Testes unitários de aprovação, negação, conflito 409 e 404
│   └── chat-service.ts                      # Suporte opcional a requireApproval retornando resultado concluído (200) ou pendente (202)
├── controllers/
│   ├── chat-controller.ts                   # Aceita requireApproval opcional e serializa 200 OK ou 202 Accepted com X-Request-Id
│   └── approvals-controller.ts              # Validação Zod e handler POST /chat/approvals/:id
└── http/
    ├── cors.ts                              # Middleware CORS enxuto (OPTIONS 204, Allow-Origin, Expose-Headers: X-Request-Id)
    ├── server.ts                            # Registro do CORS, rota POST /chat/approvals/:id, wiring de SqliteApprovalStore e erros 404/409
    └── server.test.ts                       # Testes HTTP de preflight/headers CORS e ciclo completo 202 -> aprovar/negar

web/
├── package.json                             # Subprojeto Vite + React + TypeScript + Zod + testes node:test via tsx
├── tsconfig.json                            # Strict TS config isolado para DOM + react-jsx
├── vite.config.ts                           # base: "/opspilot/" e plugin React
├── index.html                               # Documento HTML pt-BR com título OpsPilot War Room e root semântico
└── src/
    ├── main.tsx                             # Bootstrap React e importação de tokens/estilos
    ├── App.tsx                              # Shell da War Room (<header>, <main>, timeline, compositor e diálogo da engrenagem)
    ├── styles/
    │   ├── tokens.css                       # Escala 4..64px, tipografia tabular, tokens semânticos Light/Dark e reduced-motion
    │   └── app.css                          # Estilos de componentes usando exclusivamente tokens semânticos e :focus-visible
    ├── schemas/
    │   ├── api.ts                           # Schemas Zod de 200, 202, decisão de aprovação, GET /requests/:id, erros e URL da API
    │   └── api.test.ts                      # Testes de validação de todas as 10 variantes de trace, respostas 200/202 e normalização de URL
    ├── api/
    │   ├── client.ts                        # Cliente HTTP tipado (sendChat, decideApproval, fetchRequestTrace) com fetch injetável
    │   └── client.test.ts                   # Testes de integração do cliente HTTP (200, 202, cache/busca de trace, CORS X-Request-Id e falhas)
    ├── state/
    │   ├── storage.ts                       # Persistência segura de apiBaseUrl e theme com Storage injetável
    │   ├── war-room-reducer.ts              # Reducer puro da sessão (mensagens, loading, Ver raciocínio, cartão 202, preservação de draft)
    │   └── war-room-reducer.test.ts         # Testes determinísticos de transições de estado, bloqueio de duplo clique e recuperação de erro
    └── components/
        ├── HeaderBar.tsx                    # Cabeçalho com endpoint ativo, Nova conversa, tema e botão da engrenagem
        ├── ApiSettingsDialog.tsx            # <dialog> acessível para editar/validar/restaurar URL da API
        ├── EmptyWarRoomState.tsx            # Empty state orientativo com sugestões acionáveis de plantão
        ├── MessageTurn.tsx                  # Mensagem do usuário/copiloto, métricas tabulares e toggle "Ver raciocínio"
        ├── TracePanel.tsx                   # Renderizador tipado das 10 categorias de TraceEvent (nunca dump JSON bruto)
        ├── ApprovalCard.tsx                 # Cartão 202 com resumo, argumentos, Aprovar/Negar, bloqueio concorrente e erro acionável
        ├── ChatComposer.tsx                 # Formulário acessível com preservação de entrada e banner role="alert" com retry
        └── components.test.tsx              # Testes de renderização e atributos a11y de todas as 10 variantes de trace, cartão 202, empty/error states e engrenagem
```

**Structure Decision**: Manter o backend em `src/` seguindo estritamente as camadas existentes (`agents/`, `store/`, `services/`, `controllers/`, `http/`) e isolar a aplicação web solicitada no diretório de topo `web/` com seu próprio `package.json`, `tsconfig.json` e `vite.config.ts` (`base: "/opspilot/"`), expondo scripts `web:*` no `package.json` raiz para conveniência operacional.

## Complexity Tracking

Nenhuma violação constitucional. O isolamento de `web/` foi solicitado diretamente pela especificação (`War room web/ (Vite+react+TS)`) e mantém o backend Node.js 24 LTS livre de dependências de navegador.

## Constitution Check (Post-Design)

- **I. Arquitetura em camadas e contratos**: PASS — `approvals-controller.ts` → `ApprovalService` → `ApprovalStore` + `IncidentService` + `ConversationStore` + `RequestTraceStore` respeita toda a cadeia de camadas sem acoplamento a SQLite nos serviços; `web/src/` mantém separação limpa entre schemas, cliente HTTP, reducer puro e componentes React.
- **II. Validação nas fronteiras**: PASS — Todos os contratos documentados em `contracts/war-room-and-http-api.md` possuem validação Zod explícita tanto na entrada do servidor quanto na recepção do cliente web e no formulário da engrenagem.
- **III. Testes e qualidade**: PASS — Ambos os pacotes (`src/` e `web/`) utilizam `node:test` via `tsx` e `tsc --noEmit`, permitindo TDD determinístico e offline para CORS, ciclo `202`, as 10 variantes do trace, configuração da engrenagem e diretrizes de acessibilidade.
- **IV. Segurança e secrets**: PASS — `.env` nunca é lido ou exposto; stack traces e payloads inválidos são interceptados e convertidos em estados de erro humanos; `src/obs/logger.ts` continua registrando exclusivamente metadados.
- **V. Simplicidade e efeitos controlados**: PASS — Zero dependências novas no backend; frontend enxuto apenas com React, Vite e Zod; CSS baseado em tokens nativos cumprindo 100% de `.github/instructions/design.instructions.md` e `.agents/rules/design.md`.
