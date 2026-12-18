# Feature Specification: Estatísticas Agregadas de Requisições (`GET /stats`)

**Feature Branch**: `[016-request-stats]`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "Crie GET /stats?since=24h sobre requests: total, erros, tokens, custo (free=0), p50/p95, por rota e modelo"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar indicadores globais de volume, erros, tokens, custo e latência (Priority: P1)

Como pessoa responsável pela operação do OpsPilot, quero consultar `GET /stats?since=24h` (com janela padrão de `24h` quando `since` for omitido) para visualizar o total de requisições, a contagem de erros, o consumo de tokens, o custo estimado (considerando modelos gratuitos `:free` com custo `0`) e os percentis `p50` e `p95` de latência na janela selecionada.

**Why this priority**: Fornece visão imediata de saúde operacional, latência e custo do serviço sobre a base persistida de `requests`.

**Independent Test**: Registrar requisições concluídas (`status: "ok"`) e com falha de execução (`status: "error"`), dentro e fora da janela `since`, com modelos `:free` e pagos, e validar os totais, custo e percentis `p50`/`p95` retornados por `GET /stats`.

**Acceptance Scenarios**:

1. **Given** requisições registradas dentro e fora das últimas 24 horas, **When** `GET /stats` ou `GET /stats?since=24h` é chamado, **Then** apenas as requisições com `createdAt` dentro da janela são contabilizadas em `total`, `errors`, `tokens`, `cost` e `latencyMs` (`p50` e `p95`).
2. **Given** requisições atendidas por modelos gratuitos (identificador terminando em `:free` ou igual a `free`) e por modelos pagos, **When** `GET /stats` calcula o custo, **Then** requisições de modelos gratuitos contribuem com `0` para `cost` e modelos pagos contribuem proporcionalmente aos seus `promptTokens`.
3. **Given** nenhuma requisição registrada na janela solicitada, **When** `GET /stats` é consultado, **Then** retorna `total: 0`, `errors: 0`, `tokens: 0`, `cost: 0`, `latencyMs: { p50: null, p95: null }`, `byRoute: {}` e `byModel: {}`.
4. **Given** um parâmetro `since` malformado, zero ou negativo (ex.: `?since=abc`, `?since=0h`, `?since=-2h`), **When** `GET /stats` valida a entrada, **Then** responde com status `400` e lista estruturada de `issues`.

---

### User Story 2 - Analisar métricas segmentadas por rota e por modelo (Priority: P1)

Como pessoa que otimiza o roteamento e a resiliência de modelos do OpsPilot, quero que `GET /stats` decomponha `total`, `errors`, `tokens`, `cost` e `latencyMs` (`p50`/`p95`) por rota (`byRoute`) e por modelo (`byModel`), para comparar desempenho, falhas e custo entre estratégias e modelos primário/reserva.

**Why this priority**: A segmentação por rota e por modelo permite localizar gargalos de latência, erros concentrados e consumo de tokens por estratégia ou provedor.

**Independent Test**: Registrar requisições distribuídas entre `react`, `plan-and-execute` e `reflect:react`, bem como entre modelos distintos e falhas sem modelo/rota definidos (`"unknown"`), verificando que a soma dos segmentos em `byRoute` e `byModel` coincide com os totais globais.

**Acceptance Scenarios**:

1. **Given** requisições executadas em diferentes rotas e modelos dentro da janela, **When** `GET /stats` é consultado, **Then** `byRoute` e `byModel` apresentam para cada chave seu próprio resumo `{ total, errors, tokens, cost, latencyMs: { p50, p95 } }`.
2. **Given** uma falha de execução em `/chat` (`500`, `503` ou `504`) antes da definição da rota ou do modelo, **When** a falha é contabilizada em `requests` com `status: "error"`, **Then** ela incrementa `total` e `errors` e é agrupada sob a chave `"unknown"` quando `route` ou `modelUsed` for nulo.

### Edge Cases

- Falhas de validação de entrada ou pré-condição antes do início do turno (`400`, `404` conversa inexistente, `422` estratégia desconhecida) continuam não gerando registro em `requests`; falhas durante a execução do turno (`500`, `503`, `504`) são gravadas em `requests` com `status: "error"` e `trace: []`, mantendo `404` em `GET /requests/:id` para turnos não concluídos.
- Requisições com `promptTokens: null` contribuem com `0` para a soma de `tokens` e `0` para `cost`, sem invalidar a agregação.
- Bancos SQLite existentes criados pela feature `015` com restrição `status IN ('ok')` devem migrar de forma transparente e idempotente ao inicializar a store, preservando todos os registros e `trace_events` já gravados.
- `since` aceita janelas relativas positivas em segundos (`s`), minutos (`m`), horas (`h`) ou dias (`d`), com padrão `"24h"`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST disponibilizar `GET /stats` aceitando o parâmetro de query opcional `since` (padrão `"24h"`), validado na fronteira HTTP para durações relativas positivas (`<inteiro_positivo><s|m|h|d>`), retornando `400` (`{ issues }`) para valores inválidos.
- **FR-002**: O armazenamento de `requests` MUST suportar registros com `status` `"ok"` ou `"error"` e `route` anulável para falhas anteriores ao roteamento, migrando automaticamente bancos SQLite existentes sem perda de dados.
- **FR-003**: Falhas ocorridas durante a execução de um turno iniciado em `/chat` (`500`, `503`, `504`, exceto falha do próprio armazenamento de trace) MUST registrar uma linha em `requests` com `status: "error"` e latência medida, enquanto `GET /requests/:id` MUST continuar retornando apenas requisições concluídas (`status: "ok"`) e `404` para as demais.
- **FR-004**: `GET /stats` MUST agregar sobre `requests` com `created_at` dentro da janela `since`: `total`, `errors` (`status === "error"`), `tokens` (soma de `promptTokens` não nulos), `cost` (em USD, onde qualquer `modelUsed` gratuito `:free` / `free` ou nulo tem custo `0`) e `latencyMs` (`p50` e `p95` por nearest-rank, ou `null` quando `total === 0`).
- **FR-005**: `GET /stats` MUST incluir `byRoute` e `byModel`, mapeando cada rota e cada modelo observado na janela (usando `"unknown"` quando `route` ou `modelUsed` for `null`) para a mesma estrutura de métricas `{ total, errors, tokens, cost, latencyMs: { p50, p95 } }`.
- **FR-006**: Testes automatizados determinísticos em `node:test` MUST cobrir validação de `since`, migração e consulta temporal em SQLite, gravação de erros de execução, custo zero para modelos `:free`, cálculo de `p50`/`p95` e agrupamentos `byRoute` e `byModel`.

### Key Entities

- **Resumo Estatístico (`RequestStatsBucket`)**: conjunto agregado `{ total, errors, tokens, cost, latencyMs: { p50, p95 } }` calculado globalmente, por rota (`byRoute`) e por modelo (`byModel`).
- **Janela Temporal (`since`)**: duração relativa positiva contada retroativamente a partir do instante atual da consulta (padrão `24h`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos cenários de teste com registros dentro e fora da janela `since`, `GET /stats` contabiliza exclusivamente os registros pertencentes ao intervalo solicitado.
- **SC-002**: Em 100% dos cenários com modelos gratuitos (`:free` / `free`), o custo calculado para essas requisições é exatamente `0`, enquanto modelos pagos refletem o custo proporcional aos tokens reportados.
- **SC-003**: Em 100% dos cenários de teste, a soma de `total`, `errors` e `tokens` em `byRoute` e em `byModel` coincide exatamente com os totais globais da janela, e `p50`/`p95` correspondem aos percentis nearest-rank das latências observadas.

## Assumptions

- Como a tabela `requests` armazena `prompt_tokens` e `model_used`, o custo estimado é calculado sobre os tokens registrados usando `0` para modelos `:free`/`free` e uma tabela local determinística de preços de entrada por 1M de tokens (USD) com taxa padrão para modelos pagos não listados, sem chamadas de rede externas.
- Os percentis `p50` e `p95` são reportados em milissegundos (`latencyMs.p50` e `latencyMs.p95`), alinhados à coluna `latency_ms` da tabela `requests`.
