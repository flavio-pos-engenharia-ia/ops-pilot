# Implementation Plan: Consulta de Status de Provedores Externos

**Branch**: `master` (checkout atual) | **Feature**: `005-provider-status-check` |
**Date**: 2026-12-06 | **Spec**:
[spec.md](./spec.md)

**Input**: Feature specification from `specs/005-provider-status-check/spec.md`

## Summary

Adicionar a tool `check_provider_status` à composição de tools do agente para consultar o
status público de GitHub ou Cloudflare. A implementação seguirá as factories e schemas Zod
existentes, usará a busca HTTP nativa do runtime com timeout e no máximo uma repetição para
falhas transitórias, validará a resposta e devolverá uma observação compacta ou uma mensagem
de erro como resultado da tool.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS.

**Primary Dependencies**: `@langchain/core` para tools, Zod para schemas, `fetch` e
`AbortSignal.timeout` nativos do Node.js; sem nova dependência.

**Storage**: N/A. O status consultado é transitório e não será persistido.

**Testing**: `node:test` via `tsx`; testes focados em `src/agents/tools.test.ts`, além de
`npm run typecheck` e `npm test`.

**Target Platform**: Processo Node.js 24 que executa o agente OpsPilot.

**Project Type**: Serviço Express e arena CLI com tools integradas ao agente LangChain.

**Performance Goals**: Cada tentativa HTTP termina em no máximo 5 segundos; a consulta faz no
máximo duas tentativas para timeout, falha de rede ou resposta HTTP 5xx.

**Constraints**:
- Suportar somente `github` e `cloudflare`, usando as páginas públicas especificadas e sem
  chave de acesso.
- O parâmetro `provider` assume `github` quando omitido e deve ter descrição própria.
- Validar a resposta `{ status: { indicator, description } }` com Zod.
- Falhas finais da consulta externa são observações retornadas pela tool; não podem propagar
  exceções ao agente.
- Resultado de sucesso contém indicador e descrição em uma linha; testes substituem `fetch`
  por função falsa e não usam rede.
- Preservar a forma existente de compor e exportar tools em `src/agents/tools.ts`.
- Não ler `.env`, adicionar secrets ou introduzir dependências para HTTP.

**Scale/Scope**: Uma tool, dois provedores públicos, uma resposta breve e testes unitários de
sucesso, timeout, resposta inválida, falha de rede e HTTP 5xx. Nenhuma persistência, cache,
nova camada de serviço ou endpoint HTTP é necessário.

## Constitution Check

*GATE: Avaliado antes da pesquisa e novamente após o design.*

| Princípio / restrição | Resultado | Aplicação ao plano |
|---|---|---|
| Arquitetura em camadas e contratos | PASS | A consulta externa é uma capacidade de agente na borda de tools existente; não há regra de domínio ou persistência que justifique nova camada de serviço. |
| Validação nas fronteiras | PASS | O parâmetro da tool e a resposta externa são validados com Zod antes do uso. |
| Erros de domínio | PASS | Não há novo erro de domínio; falhas da integração externa são convertidas em observação legível na borda da tool, conforme a spec. |
| Testes e qualidade | PASS | Testes `node:test` usam `fetch` falso; typecheck e suíte completa continuam sendo os gates do projeto. |
| Segurança e secrets | PASS | Apenas páginas públicas sem chave; nenhum segredo é lido ou incluído. |
| Simplicidade e efeitos controlados | PASS | Busca HTTP fica isolada no callback da tool; usa APIs nativas e não adiciona camada, dependência ou armazenamento. |
| Restrições técnicas do projeto | PASS | TypeScript ESM, Node.js, Zod, LangChain e `node:test` respeitam a constituição. |
| Fluxo Spec Kit | PASS | Esta spec e os artefatos de design precedem tarefas e implementação. |

Nenhuma violação constitucional identificada.

## Project Structure

### Documentation (this feature)

```text
specs/005-provider-status-check/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── provider-status-tool.md
```

### Source Code (repository root)

```text
src/
└── agents/
    ├── tools.ts       # Schema, tool e composição de tools
    └── tools.test.ts  # Testes de tools com fetch falso
```

**Structure Decision**: Manter o monólito TypeScript e a composição existente em
`src/agents/tools.ts`. Incluir a nova tool na lista criada por `createOpsTools`, injetando
`fetch` por argumento opcional para que produção use o fetch nativo e os testes usem uma
implementação falsa.

## Design Decisions

1. **Tool na composição atual**: manter schema, descrição e callback junto às tools existentes
   em `src/agents/tools.ts`; incluir a nova tool no array retornado por `createOpsTools`, que
   é a fonte de tools do agente.
2. **Busca substituível**: aceitar `fetch` como dependência injetável com o fetch nativo como
   padrão. Isso mantém a execução normal simples e permite testar sem rede.
3. **Retry limitado**: aplicar timeout individual de cinco segundos e repetir no máximo uma vez
   para timeout, erro de rede ou HTTP 5xx. Não repetir resposta inválida nem outros erros HTTP.
4. **Falha como observação**: capturar apenas falhas da consulta externa, formatando-as como
   string legível retornada pela tool. A validação de argumentos da tool continua protegida
   pelo schema Zod existente.
5. **Sem persistência ou dependência nova**: status é uma observação transitória; usar APIs
   nativas e não adicionar cache, banco ou pacote HTTP.

## Constitution Check (post-design)

| Princípio / restrição | Resultado | Verificação do design |
|---|---|---|
| Arquitetura em camadas e contratos | PASS | A consulta permanece na borda de tools existente; não há regra de domínio ou estado persistente que justifique service/store. |
| Validação nas fronteiras | PASS | Zod valida a entrada da tool e o payload externo antes de expor a observação. |
| Erros de domínio | PASS | Falhas da dependência externa são observações legíveis na borda; não são convertidas em sucesso vazio nem em erro de domínio artificial. |
| Testes e qualidade | PASS | Fake fetch cobre resultados sem rede; quickstart prevê teste focado, typecheck e suíte completa. |
| Segurança e secrets | PASS | Endpoints são públicos e sem chave; o plano não lê `.env` nem introduz credenciais. |
| Simplicidade e efeitos controlados | PASS | Fetch e retry ficam isolados no callback; APIs nativas evitam dependências e camadas adicionais. |
| Restrições técnicas do projeto | PASS | O desenho mantém Node.js 24, TypeScript ESM, Zod, LangChain e `node:test`. |
| Fluxo Spec Kit | PASS | Spec, pesquisa, modelo, contrato e quickstart foram registrados antes das tarefas e da implementação. |

PASS: o design respeita os princípios e restrições da constituição; nenhuma violação requer
justificativa.

## Complexity Tracking

Nenhuma violação constitucional ou projeto adicional exige justificativa.
