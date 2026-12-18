# Implementation Plan: Camada Reflection

**Branch**: `002-reflection-layer` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: [Especificação da Camada Reflection](./spec.md)

## Summary

Adicionar `withReflection(strategy, opts)` como decorator de estratégias: executa a estratégia base, avalia a resposta com o modelo OpenRouter já configurado usando saída estruturada e as observações do trace, e repete com feedback quando reprovada até aprovação ou `maxReflections` (padrão 2). O resultado agrega traces cronológicos, chamadas de LLM e latência. A arena passa a disponibilizar `reflect:react` e `reflect:plan-and-execute`, mantendo inalteradas as opções existentes.

## Technical Context

**Language/Version**: Node.js 24 LTS; TypeScript 7 ESM com `strict: true`.

**Primary Dependencies**: Dependências existentes `@langchain/core`, `@langchain/langgraph`, `@langchain/openai`, Zod e `tsx`; nenhuma dependência nova.

**Storage**: Nenhum armazenamento novo; reflexão opera sobre o resultado em memória de cada estratégia.

**Testing**: `node:test` via `tsx`; `npm test` executa `node --import tsx --test "src/**/*.test.ts"`. Typecheck com `npm run typecheck`. Testes de reflexão usam estratégia e modelo controlados, sem rede.

**Target Platform**: CLI Node.js 24; ambiente atual Linux.

**Project Type**: Aplicação TypeScript ESM com núcleo de agentes e interface CLI.

**Performance Goals**: Nenhum SLO definido. O padrão executa no máximo duas avaliações críticas e, portanto, até três execuções base por estratégia refletida. `latencyMs` mede o tempo total do decorator.

**Constraints**: Reutilizar `createModel` e o mesmo modelo configurado no OpenRouter; validar a saída estruturada do crítico com Zod; preservar o contrato de entrada e saída e os limites de execução de cada estratégia base; contar cada avaliação crítica em `llmCalls`; manter inalterados os prompts das estratégias base, tools, seed e persistência; não ler `.env` diretamente.

**Scale/Scope**: Duas aliases na arena; decorator reutilizável para qualquer estratégia existente; no máximo duas reflexões por padrão, configuráveis por `opts`.

## Constitution Check

*GATE: Avaliado antes da pesquisa e novamente após o design.*

- **MVC — PASS**: A reflexão fica na camada de agentes/estratégias; a arena continua delegando seleção e apresentação ao controller.
- **Zod nas fronteiras — PASS**: Validar `maxReflections` e a saída estruturada do crítico com Zod; preservar a validação de entrada existente das estratégias.
- **Erros de domínio — PASS**: Erros do modelo crítico ou da estratégia base são propagados; não há conversão para resultado de sucesso.
- **Testes e qualidade — PASS**: Testes `node:test` determinísticos para aprovação, reprovação, feedback, limites, ordenação de trace, agregação de métricas e seleção na arena; executar `npm test` e `npm run typecheck`.
- **Segurança — PASS**: Reutilizar configuração nativa já existente; não imprimir nem ler credenciais; nenhuma alteração no seed ou na persistência.
- **Funções puras — PASS**: Agregação de resultados e trace pode ser pura; chamadas de modelo e execução base permanecem nas bordas.
- **Spec Kit — PASS**: Design segue a spec versionada; `/speckit.tasks` criará tarefas antes da implementação.

## Project Structure

### Documentation (this feature)

```text
specs/002-reflection-layer/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── reflection.md
│   └── arena-cli.md
├── checklists/
│   └── requirements.md
└── tasks.md              # criado por /speckit.tasks
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── types.ts                         # permitir nomes de estratégias refletidas
│   ├── reflection.ts                    # decorator, crítico e agregação
│   └── reflection.test.ts               # testes determinísticos
├── arena.ts                             # registrar estratégias refletidas
├── arena.test.ts                        # testar registro das aliases sem executar LLM
└── controllers/
    ├── arena-controller.ts              # aceitar aliases na seleção
    └── arena-controller.test.ts         # validar seleção e saída
```

**Structure Decision**: Projeto único existente. `reflection.ts` fica junto às estratégias; recebe a estratégia base e uma factory de modelo injetável para testes, usando `createModel` no runtime. A avaliação usa instrução própria do crítico, sem alterar prompts das estratégias base. O decorator acrescenta feedback ao texto original da solicitação para cada nova execução, preservando `maxIterations`. `arena.ts` expõe `createArenaStrategies({ tools, modelFactory })`, que retorna as duas estratégias originais e suas versões refletidas; a factory injetável permite testar a composição sem executar o CLI ou chamar modelos. O controller reconhece as aliases sem mudar o padrão nem remover os nomes originais. A sequência agregada de eventos é resequenciada pelo helper existente em `trace.ts`.

## Constitution Check — Pós-design

- **MVC — PASS**: O design mantém a reflexão na camada de agentes e seleção/apresentação na borda CLI.
- **Zod nas fronteiras — PASS**: Opções e saída estruturada do crítico são validadas; entradas das estratégias mantêm validação existente.
- **Erros de domínio — PASS**: Falhas de estratégia, crítico ou validação continuam explícitas.
- **Testes e qualidade — PASS**: Casos de fluxo e métricas têm doubles determinísticos; a validação do repositório segue `npm test` e `npm run typecheck`.
- **Segurança — PASS**: Sem leitura direta de `.env`, exposição de credenciais ou alteração de dados/persistência.
- **Funções puras — PASS**: A junção e resequenciamento do trace são operações puras; LLM e estratégia permanecem efeitos de borda.
- **Spec Kit — PASS**: Artefatos de design estão versionados na pasta da feature; tarefas ficam para `/speckit-tasks`.

## Complexity Tracking

Nenhuma violação da constituição ou camada adicional sem justificativa.
