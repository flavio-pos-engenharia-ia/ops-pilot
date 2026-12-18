# Implementation Plan: Persistência Real de Operações

**Branch**: `004-sqlite-ops-persistence` | **Date**: 2026-12-06 | **Spec**:
[spec.md](./spec.md)

**Input**: Feature specification from `specs/004-sqlite-ops-persistence/spec.md`

## Summary

Introduzir persistência operacional SQLite como runtime padrão, mantendo o contrato do
domínio desacoplado do banco. A implementação usa `node:sqlite` com `DatabaseSync`, cria
quatro tabelas no construtor e prepara as consultas com valores vinculados. A composição
principal semeia o cenário Mercadinho idempotentemente; testes de integração usam `:memory:`
e o benchmark continua usando a implementação em memória para repetir seus cenários.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS (runtime verificado: v24.21.0)

**Primary Dependencies**: `node:sqlite` nativo, Zod, `node:test` e `tsx`; nenhuma dependência
SQLite externa necessária.

**Storage**: SQLite. `OPSPILOT_DB` seleciona o arquivo; padrão `./data/opspilot.db`;
`:memory:` para testes.

**Testing**: `npm test` e `npm run typecheck`; casos específicos com `node:test` e `tsx`.

**Target Platform**: Processo Node.js 24 em Linux/macOS/Windows, com arquivo local SQLite.

**Project Type**: Serviço HTTP Express e arena CLI com ferramentas de agente.

**Performance Goals**: Não há metas numéricas fornecidas. O escopo inicial é o cenário local
Mercadinho (cinco serviços, seis alertas e o conjunto existente de incidentes); as consultas
são locais e pequenas.

**Constraints**:
- `DatabaseSync` executa operações síncronas; manter cada operação curta e fechar a conexão
  no encerramento do runtime.
- Usar statements preparados e parâmetros vinculados em leituras e gravações; não construir
  SQL com dados externos.
- Aplicar `NOT NULL` além de `CHECK` nos campos fechados obrigatórios, pois SQLite aceita
  `NULL` em uma expressão `CHECK`.
- Não ignorar arquivos sob `data/`. O fixture atualmente em `data/opspilot.json` precisa ser
  movido para um caminho versionável, como `src/fixtures/mercadinho.json`, antes de ignorar
  `data/` por completo.
- O código atual tem `IncidentStore`, não `OpsStore`; criar o contrato `OpsStore` para as
  quatro entidades e adaptar os consumidores existentes sem expor SQL aos serviços.
- O repositório não contém runbooks atuais. Os registros iniciais devem ser fixture/mock
  identificado como tal; procedimentos operacionais reais precisam de conteúdo aprovado.
- Não há requisito de migração dos dados de MySQL para SQLite. O seed do mock não substitui
  uma eventual migração de dados operacionais preexistentes.

**Scale/Scope**: Quatro tabelas (`services`, `alerts`, `incidents`, `runbooks`), novos
comportamentos de listagem de incidentes e consulta de runbook, composição SQLite e cobertura
de armazenamento e tools.

## Constitution Check

*GATE: Avaliado antes da pesquisa e novamente após o design.*

| Princípio / restrição | Resultado | Aplicação ao plano |
|---|---|---|
| Arquitetura Model → Service → Controller | PASS | `OpsStore` fica na fronteira de persistência; `IncidentService` mantém regras de domínio; tools e runtime continuam nas bordas. |
| Zod nas fronteiras | PASS | Validar `OPSPILOT_DB`, argumentos das tools e dados que entram no domínio; enums e aliases são explícitos. |
| Erros de domínio | PASS | Serviços traduzem ausência de serviço/incidente; violações do banco não viram sucesso ou fallback silencioso. |
| Testes e qualidade | PASS | Testes `node:test` cobrem regras e armazenamento; executar typecheck e suíte antes de qualquer commit. |
| Segurança e secrets | PASS | Parâmetros vinculados; nenhum segredo no banco ou no código; usar `--env-file` nativo e atualizar apenas `.env.example`. |
| Funções puras e efeitos isolados | PASS | Acesso ao arquivo SQLite limitado à store e à composição; benchmark permanece em memória. |
| SQLite obrigatório | PASS | SQLite via `node:sqlite` é o único armazenamento persistente usado pelo runtime principal. |
| Fluxo Spec Kit | PASS | Spec precede plano, contratos e modelo; artefatos permanecem versionáveis em `specs/`. |

Nenhuma violação constitucional identificada. O uso de uma API síncrona em Node é uma escolha
explicitamente exigida pela constituição e fica limitado a operações curtas sobre o banco local.

## Project Structure

### Documentation (this feature)

```text
specs/004-sqlite-ops-persistence/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── ops-store.md
    └── ops-tools.md
```

### Source Code (repository root)

```text
src/
├── agents/
│   └── tools.ts                  # Schemas e descrições das tools
├── services/
│   └── incident-service.ts       # Regras de operações e normalização de severidade
├── store/
│   ├── ops-store.ts              # Contrato OpsStore e tipos persistidos
│   └── sqlite-ops-store.ts       # DatabaseSync, DDL, statements preparados e seed
├── fixtures/
│   └── mercadinho.json           # Fixture versionável; substitui data/opspilot.json
├── arena.ts                      # Runtime padrão com store SQLite e encerramento
├── bench.ts                      # Cenários reproduzíveis com store em memória
└── ...

src/
├── agents/tools.test.ts           # Tools executadas com SQLite :memory:
├── store/sqlite-ops-store.test.ts # Schema, seed, filtros e ciclo de vida
└── ...
```

**Structure Decision**: Manter o monólito TypeScript atual e suas camadas. Adicionar
`src/store/` para o contrato e o adapter SQLite, sem criar um projeto ou camada de aplicação
separados. Evoluir o adapter em memória existente para cobrir `OpsStore`; usá-lo no benchmark,
enquanto os testes de integração das tools instanciam SQLite com `:memory:`.

## Design Decisions

1. **Contrato unificado**: o código contém apenas `IncidentStore`. Criar `OpsStore` com as
   operações necessárias a serviços, alertas, incidentes e runbooks; migrar a dependência do
   serviço sem manter uma falsa afirmação de que o contrato já existe.
2. **SQLite em runtime**: a factory principal lê e valida `OPSPILOT_DB`, instancia
   `SqliteOpsStore`, executa o seed idempotente antes de expor as tools e retorna `close()`
   para o ciclo de vida do servidor/arena.
3. **Schema inicial**: quatro `CREATE TABLE IF NOT EXISTS`; `CHECK` e `NOT NULL` nos enums e
   campos obrigatórios; relações de alertas/incidentes para serviços. Runbooks usam o slug
   como chave independente porque `auth` não integra os cinco serviços do fixture.
4. **Seed sem efeitos destrutivos**: chaves naturais únicas para serviços, alertas e runbooks;
   inserts preparados que ignoram apenas conflitos da chave de seed. Reexecutar não substitui
   incidentes alterados nem apaga dados operacionais.
5. **Severidades compatíveis**: converter aliases legados na camada de serviço (`critical` →
   `sev1`, `high` → `sev2`, `warning`/`medium` → `sev3`, `low` → `sev4`); SQLite armazena
   apenas `sev1`–`sev4` para incidentes. Alertas aceitam apenas `critical`, `high`, `medium`,
   `low`.
6. **Fixture e diretório ignorado**: mover o mock de `data/opspilot.json` para
   `src/fixtures/mercadinho.json`; então `data/` pode ser ignorado sem esconder dados-fonte.
   O benchmark carrega o mesmo fixture em store em memória.
7. **Transição do backend antigo**: retirar a composição MySQL/JSON como runtime padrão e
   atualizar `.env.example` de `DATABASE_URL` para `OPSPILOT_DB`. Código Sequelize/MySQL e
   comandos de seed que ficarem sem consumidores devem ser removidos junto com suas
   dependências e testes específicos, em vez de manter um backend persistente concorrente.

## Complexity Tracking

Nenhuma violação constitucional ou projeto adicional exige justificativa.

## Constitution Check (post-design)

PASS: o design mantém a separação de camadas, usa validação Zod nas entradas externas, não
acopla regras de domínio ao SQLite, cobre efeitos colaterais em stores/runtime e mantém os
gates `npm test` e `npm run typecheck`. O arquivo do banco fica em `data/`, que é ignorado;
fixtures ficam em `src/fixtures/` e podem ser versionadas.
