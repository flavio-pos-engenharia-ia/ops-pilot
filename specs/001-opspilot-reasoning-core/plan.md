# Implementation Plan: Núcleo de raciocínio do OpsPilot

**Branch**: `001-opspilot-reasoning-core` (planejada; branch atual `master`) | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: [Especificação do núcleo de raciocínio](./spec.md)

## Summary

Adicionar uma interface comum para estratégias de raciocínio, configuração única do modelo OpenRouter, ferramentas de alertas/incidentes, duas estratégias (ReAct e Plan-and-Execute), seed JSON e uma arena CLI. Nesta etapa o runtime da arena usa `data/opspilot.json`; os testes usam stores em memória inicializados com o mesmo arquivo. MySQL via Sequelize permanece como armazenamento definitivo do projeto e seu adapter e seed protegido são mantidos.

## Technical Context

**Language/Version**: Node.js 24 LTS; TypeScript 7 ESM com `strict: true`.

**Primary Dependencies**: `@langchain/core`, `@langchain/langgraph`, `@langchain/openai`, Zod, Sequelize 6, `mysql2` e `tsx`; permanecem no manifesto. `createReactAgent` está obsoleto no LangGraph v1, mas será mantido para atender ao requisito explícito e à versão instalada.

**Storage**: JSON via `JsonIncidentStore` no runtime temporário desta etapa; `MemoryIncidentStore` nos testes; MySQL via Sequelize permanece no projeto como persistência definitiva e adapter disponível. `data/opspilot.json` é a fonte dos fixtures.

**Testing**: `node:test` via `tsx`; `npm test` executa `node --import tsx --test "src/**/*.test.ts"`. Typecheck com `npm run typecheck`.

**Target Platform**: CLI Node.js 24; ambiente atual Linux.

**Project Type**: Aplicação TypeScript ESM com núcleo de agentes e interface CLI.

**Performance Goals**: Nenhum SLO de latência definido. Medir `latencyMs` e `llmCalls`; Plan-and-Execute fica limitado a oito passos e todas as estratégias respeitam `max-iterations`.

**Constraints**: Temperatura do modelo zero; configuração OpenRouter por `OPENROUTER_API_KEY` e `OPENROUTER_MODEL`; arena usa arquivo JSON e não exige conexão MySQL nesta etapa; manter `npm run seed:mysql` com `DATABASE_URL` e proteção `NODE_ENV=development`; carregar variáveis com `--env-file-if-exists` nativo, sem `dotenv`; validar fronteiras com Zod; testes determinísticos sem rede; não ler `.env` durante o desenvolvimento.

**Scale/Scope**: Duas estratégias, três ferramentas, cinco serviços e seis alertas seed (três `firing`, três `resolved`); sem novos endpoints HTTP.

## Constitution Check

*GATE: Avaliado antes da pesquisa e novamente após o design.*

- **MVC — PASS**: Sequelize models representam dados; services implementam operações; `arena.ts` delega ao controller CLI. As tools e estratégias usam services, sem contornar as camadas.
- **Zod nas fronteiras — PASS**: validar argumentos CLI e das ferramentas, configuração de ambiente e saída estruturada do planejador/LLM.
- **Erros de domínio — PASS**: services lançam classes próprias; arena/controller traduz erros para mensagens e códigos de saída CLI.
- **Testes e qualidade — PASS**: testes `node:test` para store, ferramentas, formatação de trace, configuração e limites das estratégias e controller da arena, usando dependências controladas sem rede; rodar `npm test` e `npm run typecheck` antes de commit.
- **Segurança — PASS**: nunca imprimir chaves ou credenciais; `--env-file-if-exists` é carregado pelo runtime; não ler `.env` como agente. Seed limitado ao banco de desenvolvimento configurado, transacional, idempotente e sem truncar dados.
- **Funções puras — PASS**: manter formatação, normalização e regras sem I/O puras; acesso ao banco, LLM e relógio fica nas bordas.
- **Spec Kit — PASS**: este plano segue a spec versionada; `/speckit.tasks` criará tarefas antes da implementação.

## Project Structure

### Documentation (this feature)

```text
specs/001-opspilot-reasoning-core/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── reasoning.md
│   ├── tools.md
│   └── arena-cli.md
├── checklists/
│   └── requirements.md
└── tasks.md              # criado por /speckit.tasks
```

### Source Code (repository root)

```text
src/
├── index.ts
├── arena.ts
├── agents/
│   ├── model.ts
│   ├── types.ts
│   ├── trace.ts
│   ├── tools.ts
│   ├── react.ts
│   ├── plan-and-execute.ts
│   ├── model.test.ts
│   ├── trace.test.ts
│   ├── tools.test.ts
│   ├── react.test.ts
│   └── plan-and-execute.test.ts
├── controllers/
│   ├── arena-controller.ts
│   └── arena-controller.test.ts
├── models/
│   ├── database.ts
│   ├── database.test.ts
│   ├── service.ts
│   ├── alert.ts
│   └── incident.ts
├── services/
│   ├── incident-store.ts
│   ├── incident-service.ts
│   ├── domain-errors.ts
│   ├── sequelize-incident-store.ts
│   ├── memory-incident-store.ts
│   ├── memory-seed.ts
│   ├── json-incident-store.ts
│   ├── json-incident-store.test.ts
│   └── incident-service.test.ts
└── db/
    ├── seed-json.ts
    ├── seed-json.test.ts
    └── seed.ts
data/
└── opspilot.json
```

**Structure Decision**: Projeto único conforme o esqueleto existente. `arena.ts` é a entrada CLI; o controller trata argumentos e apresentação. Estratégias e tools ficam em `agents/`; models e services mantêm a separação MVC. Nesta etapa `JsonIncidentStore` lê e persiste em `data/opspilot.json`; a arena executa estratégias sequencialmente sobre o mesmo arquivo. `createSeededMemoryStore` inicializa stores independentes para testes a partir do JSON. `SequelizeIncidentStore` e o seed MySQL protegido são mantidos como caminho de persistência definitiva; `npm run seed:mysql` carrega `.env` nativamente e não foi executado sem banco configurado. `npm run seed` valida o JSON sem carregar `.env`.

## Complexity Tracking

Nenhuma violação da constituição ou camada adicional sem justificativa.
