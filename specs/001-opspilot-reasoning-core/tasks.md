# Tarefas: Núcleo de raciocínio do OpsPilot

**Entrada**: documentos de design em `specs/001-opspilot-reasoning-core/`

**Pré-requisitos**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`

**Testes**: Incluídos para cumprir a constituição do projeto: toda lógica nova começa com testes `node:test`. Testes de estratégias, ferramentas e arena usam dependências controladas, sem rede ou MySQL.

**Organização**: Tarefas agrupadas por história de usuário; setup e fundação precedem as histórias.

## Fase 1: Setup

**Objetivo**: Preparar driver, scripts e configuração de ambiente para MySQL.

- [X] T001 Adicionar `mysql2`; configurar `dev`, `arena`, `seed` JSON (`node --import tsx src/db/seed-json.ts`) e `seed:mysql` (`node --env-file-if-exists=.env --import tsx src/db/seed.ts`); acrescentar `DATABASE_URL=` e `NODE_ENV=development` ao `.env.example` (`package.json`, `package-lock.json`, `.env.example`).

---

## Fase 2: Fundação

**Objetivo**: Fornecer a conexão Sequelize validada que será usada pelas histórias.

- [X] T002 Escrever testes `node:test` para rejeitar `DATABASE_URL` ausente ou inválida e aceitar uma URL MySQL sem conectar ao banco (`src/models/database.test.ts`); confirmar que falham antes da implementação.
- [X] T003 Implementar a criação tipada da conexão Sequelize, validando `DATABASE_URL` com Zod e sem conectar automaticamente (`src/models/database.ts`); depende de T001 e T002.

**Checkpoint**: Conexão configurada; nenhuma história deve ler `.env` diretamente.

---

## Fase 3: História de usuário 1 — Consultar alertas e operar incidentes (P1)

**Objetivo**: Disponibilizar ferramentas validadas sobre o JSON temporário desta etapa e manter MySQL/Sequelize como persistência definitiva disponível.

**Teste independente**: Testar store em memória, service e tools com fixtures, sem rede ou MySQL.

### Testes — escrever antes da implementação

- [X] T004 [P] [US1] Escrever testes do store em memória e do service para filtrar alertas, consultar serviços, abrir e resolver incidentes e reportar referências inexistentes (`src/services/incident-service.test.ts`); confirmar falhas antes da implementação.
- [X] T005 [P] [US1] Escrever testes das tools para schemas Zod, encaminhamento ao service e rejeição de argumentos e referências inválidas; verificar que `all` lista ambos os status e que o padrão é `firing` (`src/agents/tools.test.ts`); confirmar falhas antes da implementação.

### Implementação

- [X] T006 [US1] Implementar o model `Service`; seguir as regras de `data-model.md` para `Service.id`, `Service.slug` e `Service.name` (`src/models/service.ts`).
- [X] T007 [P] [US1] Implementar o model `Alert` e sua referência ao serviço; seguir as regras de `data-model.md` para `Alert.id`, `Alert.serviceId`, `Alert.seedKey`, `Alert.status`, `Alert.severity` e `Alert.title` (`src/models/alert.ts`); depende de T006.
- [X] T008 [P] [US1] Implementar o model `Incident` e sua referência ao serviço; seguir as regras de `data-model.md` para `Incident.id`, `Incident.serviceId`, `Incident.title`, `Incident.severity`, `Incident.status`, `Incident.createdAt` e `Incident.resolvedAt` (`src/models/incident.ts`); depende de T006.
- [X] T009 [US1] Registrar os três models e associações `Service`–`Alert` e `Service`–`Incident` na inicialização Sequelize (`src/models/database.ts`); depende de T006, T007 e T008.
- [X] T010 [US1] Definir o contrato `IncidentStore` e implementar o adapter em memória usado exclusivamente por testes (`src/services/incident-store.ts`, `src/services/memory-incident-store.ts`); depende de T006–T009.
- [X] T011 [P] [US1] Implementar classes de erro de domínio e `IncidentService` para listar alertas, abrir incidentes e resolver incidentes via `IncidentStore` (`src/services/domain-errors.ts`, `src/services/incident-service.ts`); depende de T010.
- [X] T012 [P] [US1] Implementar o adapter Sequelize/MySQL do contrato `IncidentStore`, sem mover regras de negócio para os models (`src/services/sequelize-incident-store.ts`); depende de T009 e T010.
- [X] T013 [US1] Implementar `list_alerts`, `open_incident` e `resolve_incident` como tools com schemas Zod, delegando operações ao service e propagando erros explicitamente (`src/agents/tools.ts`); depende de T011 e T012.
- [X] T014 [P] [US1] Implementar seed MySQL transacional e idempotente usando os fixtures JSON; exigir `NODE_ENV=development`, usar chaves estáveis e `sequelize.sync()` não destrutivo, sem truncar tabelas (`src/db/seed.ts`); depende de T001, T003 e T009.
- [X] T029 [US1] Implementar `JsonIncidentStore` como persistência temporária do runtime, seed JSON idempotente e comandos separados para os seeds JSON/MySQL; validar JSON com Zod e serializar mutações (`src/services/json-incident-store.ts`, `src/db/seed-json.ts`, `data/opspilot.json`, `package.json`); depende de T010 e T013.
- [X] T028 [US1] Inicializar stores em memória isolados para testes a partir do JSON compartilhado; verificar cinco services, seis alertas, distribuição 3/3 e isolamento de incidentes (`src/services/memory-seed.ts`, `src/services/memory-seed.test.ts`); depende de T010 e T029.
- [ ] T015 [US1] Executar `npm run seed:mysql` somente no MySQL de desenvolvimento; verificar cinco services e seis alertas seed (três `firing`, três `resolved`), repetir a execução para confirmar idempotência e preservar registros não relacionados (`src/db/seed.ts`, `specs/001-opspilot-reasoning-core/quickstart.md`); depende de T014 e T029.

**Checkpoint**: As tools usam JSON no runtime temporário e `MemoryIncidentStore` nos testes; MySQL/Sequelize permanece disponível como persistência definitiva. A validação do seed MySQL permanece pendente em T015 até o banco de desenvolvimento estar configurado.

---

## Fase 4: História de usuário 2 — Obter resposta com estratégia de raciocínio (P1)

**Objetivo**: Implementar ReAct e Plan-and-Execute com resultado, trace tipado, métricas e limite de execução.

**Teste independente**: Usar modelos e tools controlados para verificar resposta, trace, contagem de chamadas e limites, sem rede ou banco.

### Testes — escrever antes da implementação

- [X] T016 [P] [US2] Escrever testes determinísticos para ordenação e formatação dos eventos de trace (`src/agents/trace.test.ts`); confirmar falhas antes da implementação.
- [X] T017 [P] [US2] Escrever testes da fábrica de modelo para variáveis obrigatórias, base URL OpenRouter e temperatura zero, sem chamadas de rede (`src/agents/model.test.ts`); confirmar falhas antes da implementação.
- [X] T018 [P] [US2] Escrever testes ReAct com modelo e tools falsos para trace, `llmCalls`, resposta e parada no limite de ciclos (`src/agents/react.test.ts`); confirmar falhas antes da implementação.
- [X] T019 [P] [US2] Escrever testes Plan-and-Execute para plano vazio, execução e replanejamento passo a passo, limite de oito ciclos, limite solicitado e `llmCalls` (`src/agents/plan-and-execute.test.ts`); confirmar falhas antes da implementação.

### Implementação

- [X] T020 [P] [US2] Definir `ReasoningStrategy`, resultado, métricas e união discriminada de eventos; implementar formatação determinística e sequência crescente, cobrindo `TraceEvent.type`, `TraceEvent.sequence`, `TraceEvent.action.tool`, `TraceEvent.action.args`, `TraceEvent.observation.result` e `StrategyResult.answer`, `StrategyResult.trace`, `StrategyResult.metrics.llmCalls` e `StrategyResult.metrics.latencyMs` conforme `data-model.md` (`src/agents/types.ts`, `src/agents/trace.ts`).
- [X] T021 [P] [US2] Implementar a fábrica única de `ChatOpenAI`, validando `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` com Zod, configurando a base URL do OpenRouter e `temperature: 0` (`src/agents/model.ts`); depende de T001.
- [X] T022 [P] [US2] Implementar ReAct com `createReactAgent`, tools compartilhadas e trace ordenado de ações, observações e resposta; limitar `thought` a resumo operacional, aplicar orçamento explícito de decisões do modelo, contar chamadas/latência em `llmCalls`, validar resposta e terminar explicitamente no limite (`src/agents/react.ts`); depende de T013, T020 e T021.
- [X] T023 [P] [US2] Implementar Plan-and-Execute com estado `input/plan/done/answer`, planner estruturado, executor com tools e replanner com decisões `adjust`/`continue`/`finish`; limitar a `min(maxIterations, 8)` passos e contar chamadas de todos os nós em `llmCalls` (`src/agents/plan-and-execute.ts`); depende de T013, T020 e T021.

**Checkpoint**: Ambas as estratégias retornam resposta, eventos tipados e métricas sem ultrapassar os limites definidos.

---

## Fase 5: História de usuário 3 — Comparar estratégias na arena (P2)

**Objetivo**: Executar estratégias selecionadas com a mesma entrada e imprimir resultados comparáveis.

**Teste independente**: Usar estratégias falsas para verificar parsing, ordem, saída e tratamento de erros sem rede ou MySQL.

### Testes — escrever antes da implementação

- [X] T024 [US3] Escrever testes do controller para argumentos Zod, defaults, seleção, execução sequencial no banco compartilhado, apresentação de resposta/trace/métricas e erros com código de saída não zero (`src/controllers/arena-controller.test.ts`); confirmar falhas antes da implementação.

### Implementação

- [X] T025 [US3] Implementar controller CLI com solicitação posicional, `--strategies`, `--max-iterations`, defaults documentados e execução sequencial no mesmo store, sem resetar mutações entre estratégias (`src/controllers/arena-controller.ts`); depende de T013, T022 e T023.
- [X] T026 [US3] Implementar a entrada CLI que encaminha `process.argv` ao controller e apresenta falhas no `stderr` com código de saída não zero, sem expor credenciais (`src/arena.ts`); depende de T025.

**Checkpoint**: A arena executa uma ou mais estratégias na ordem solicitada e imprime resposta, trace e métricas.

---

## Fase 6: Polish e validação cruzada

**Objetivo**: Confirmar testes, typecheck e correspondência entre a documentação e os scripts reais.

- [X] T027 Executar `npm test` e `npm run typecheck`, corrigir falhas relacionadas à feature e revisar os comandos documentados no quickstart (`specs/001-opspilot-reasoning-core/quickstart.md`, `package.json`). A execução do seed permanece em T015 até a configuração do MySQL.

---

## Dependências e ordem de execução

### Dependências das fases

- **Setup**: T001; sem dependências.
- **Fundação**: T002 após T001; T003 após T002. Bloqueia as histórias.
- **US1**: após T003. T004 e T005 podem ser escritos em paralelo; models e associações precedem adapters, service e tools. T029 prepara persistência JSON temporária; T028 inicializa stores isolados dos mesmos fixtures. T015 depende de T014 e T029 e aguarda MySQL de desenvolvimento configurado.
- **US2**: usa as tools de US1. T016–T019 podem ser escritos em paralelo; tipos/trace e fábrica precedem as estratégias. T022 e T023 podem ser implementados em paralelo depois dos contratos compartilhados.
- **US3**: depende das tools e das duas estratégias; teste precede controller e entrada CLI.
- **Polish**: após as três histórias.

### Dependências entre histórias

- **US1 (P1)**: depende da fundação; entrega tools e dados operacionais.
- **US2 (P1)**: depende das tools de US1 para runtime; os testes de estratégia usam dependências controladas.
- **US3 (P2)**: depende de US1 e US2 para executar estratégias reais.

### Oportunidades de paralelismo

- US1: T004 e T005; T007 e T008 após T006; T011 e T012 após T010; T014 após os models, em paralelo às implementações de service/adapters.
- US2: T016–T019; T020 e T021; T022 e T023 após dependências comuns.
- As três histórias não são totalmente independentes em runtime: arena precisa de tools e estratégias; priorize a conclusão de US1 e depois US2.

## Exemplo de execução paralela

```text
Após T003:
  T004: testes do IncidentService/store em memória
  T005: testes dos schemas e delegação das tools

Após T006:
  T007: model Alert
  T008: model Incident

Após T010:
  T011: IncidentService e erros de domínio
  T012: adapter Sequelize
  T014: seed, após T009

Na US2:
  T016: testes de trace
  T017: testes da fábrica de modelo
  T018: testes ReAct
  T019: testes Plan-and-Execute
```

## Estratégia de implementação

### MVP

1. Concluir setup e fundação.
2. Concluir US1: models, services, tools, seed JSON e seed MySQL protegido implementados.
3. Validar US1 com testes JSON/in-memory; executar o seed MySQL idempotente quando o banco de desenvolvimento estiver configurado (T015).

### Entrega incremental

1. US1 entrega consulta de alertas e operações de incidentes.
2. US2 adiciona estratégias de raciocínio testáveis sem rede.
3. US3 disponibiliza comparação pela arena.
4. Finalizar com `npm test`, `npm run typecheck` e quickstart atualizado.

## Notas

- `[P]` indica tarefas em arquivos distintos sem dependência pendente.
- Testes devem ser escritos e observados falhando antes da implementação correspondente.
- Use `.env.example` como referência; não inspecione `.env` durante o desenvolvimento.
- Não crie endpoints HTTP nesta feature.
