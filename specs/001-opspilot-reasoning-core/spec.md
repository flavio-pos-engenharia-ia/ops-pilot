# Feature Specification: Núcleo de raciocínio do OpsPilot

**Feature Branch**: `not-created`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: Criar estratégias de raciocínio para a APO, ferramentas de alertas/incidentes com dados seed, e uma arena para comparar respostas, traces e métricas.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar alertas e operar incidentes (Priority: P1)

Como pessoa de plantão, quero consultar alertas e abrir ou resolver incidentes por meio da APO, para agir sobre eventos de produção usando dados operacionais.

**Why this priority**: As ferramentas e seus dados são a base para que qualquer estratégia produza respostas úteis ou execute ações.

**Independent Test**: Testar as operações com um store em memória e fixtures, sem chamar uma LLM, acessar a rede ou depender do MySQL.

**Acceptance Scenarios**:

1. **Given** alertas com status `firing` e `resolved`, **When** a APO solicita alertas por status, **Then** recebe somente os alertas correspondentes.
2. **Given** um serviço conhecido, **When** a APO abre um incidente com título e severidade válidos, **Then** o incidente é criado e pode ser identificado.
3. **Given** um incidente existente, **When** a APO o resolve pelo ID, **Then** seu status passa a resolvido.

### User Story 2 - Obter resposta com estratégia de raciocínio (Priority: P1)

Como pessoa de plantão, quero que uma estratégia processe uma solicitação usando ferramentas disponíveis e retorne resposta, trace e métricas, para compreender o resultado e o trabalho realizado.

**Why this priority**: Entregar uma resposta rastreável é a função central do núcleo de raciocínio.

**Independent Test**: Executar cada estratégia com modelo e ferramentas controlados, verificando a resposta, a sequência de eventos e os limites de execução.

**Acceptance Scenarios**:

1. **Given** uma solicitação válida e ferramentas disponíveis, **When** uma estratégia termina, **Then** retorna uma resposta, eventos tipados na ordem de execução e métricas de chamadas à LLM e latência.
2. **Given** um limite de iterações, **When** a estratégia alcança esse limite, **Then** não inicia iterações adicionais e encerra de forma explícita.
3. **Given** um plano com passos restantes, **When** um passo é executado, **Then** o plano é reavaliado antes do próximo passo; a execução termina quando não restam passos ou quando o limite é atingido.

### User Story 3 - Comparar estratégias na arena (Priority: P2)

Como pessoa de plantão ou desenvolvedora, quero executar uma ou mais estratégias sobre a mesma solicitação e comparar seus resultados, para avaliar respostas, traces e custo de execução.

**Why this priority**: A comparação permite avaliar as estratégias com uma entrada comum.

**Independent Test**: Executar a arena com estratégias controladas e verificar que cada uma recebe a mesma entrada e que a saída apresenta resposta, trace e métricas de cada execução.

**Acceptance Scenarios**:

1. **Given** uma entrada e uma ou mais estratégias selecionadas, **When** a arena é executada, **Then** cada estratégia recebe a mesma entrada.
2. **Given** as flags `--strategies` e `--max-iterations`, **When** a arena é executada, **Then** aplica a seleção e o limite informados.
3. **Given** execuções concluídas, **When** a arena imprime os resultados, **Then** mostra separadamente a resposta, o trace e as métricas de cada estratégia.

### Edge Cases

- A configuração do modelo está ausente ou incompleta.
- A ferramenta recebe argumentos inválidos, um serviço desconhecido ou um ID de incidente inexistente.
- A estratégia atinge o limite de iterações ou o plano ultrapassa oito passos.
- O planejador retorna uma lista vazia de passos.
- O arquivo JSON está ausente, inválido ou contém referências para serviços inexistentes.
- O seed JSON é executado novamente depois de incidentes terem sido adicionados.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Todas as estratégias MUST expor o mesmo contrato: `name` e `run(input)`, que retorna resposta, trace e métricas.
- **FR-002**: O trace MUST conter eventos tipados `thought`, `action`, `observation`, `plan`, `critique` e `answer`. Eventos `action` MUST incluir ferramenta e argumentos.
- **FR-003**: As métricas MUST incluir `llmCalls`, total de chamadas à LLM feitas pela estratégia, e `latencyMs`, duração total da execução.
- **FR-004**: Uma única fábrica comum MUST configurar o modelo usando `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` do ambiente, a URL base do OpenRouter e temperatura zero. Ausência de configuração obrigatória MUST produzir erro explícito.
- **FR-005**: As ferramentas MUST oferecer `list_alerts(status)` para `firing`, `resolved` ou `all` (padrão `firing`), `open_incident(title, service, severity)` e `resolve_incident(id)`, validando seus argumentos com Zod.
- **FR-006**: `data/opspilot.json` MUST conter cinco serviços e seis alertas variados: três `firing` e três `resolved`.
- **FR-007**: `npm run seed` MUST validar e preparar o arquivo JSON de forma idempotente, preservando incidentes já registrados.
- **FR-008**: Durante esta etapa, as ferramentas em runtime MUST ler e alterar `data/opspilot.json` via `JsonIncidentStore`; testes MUST usar stores em memória independentes inicializados com esses fixtures. O adapter e o seed MySQL via Sequelize permanecem disponíveis para a persistência definitiva.
- **FR-009**: A estratégia ReAct MUST usar o agente ReAct pré-construído do LangGraph e capturar o trace completo da execução, incluindo todos os eventos aplicáveis.
- **FR-010**: A estratégia Plan-and-Execute MUST manter `input`, `plan`, `done` (pares `[passo, resultado]`) e `answer`; executar um passo por vez com tools e adicionar o resultado a `done`. Após cada passo, o replanner MUST escolher `adjust`, `continue` ou `finish`. A execução MUST respeitar `maxIterations` e nunca executar mais de oito passos.
- **FR-011**: Todas as estratégias MUST respeitar o limite de iterações solicitado e contabilizar suas chamadas à LLM.
- **FR-012**: A arena MUST aceitar seleção de estratégias por `--strategies` e limite por `--max-iterations`, executar uma ou mais estratégias sobre a mesma entrada e imprimir respostas, traces e métricas.
- **FR-013**: Testes do store e da formatação de trace MUST ser determinísticos e não depender de rede.

### Key Entities *(include if feature involves data)*

- **Serviço**: unidade operacional associada a alertas e incidentes.
- **Alerta**: evento de produção associado a um serviço e a um status, incluindo `firing` ou `resolved`.
- **Incidente**: ocorrência aberta para um serviço, com título, severidade, ID e status resolvível.
- **Evento de trace**: registro tipado de uma etapa do raciocínio ou interação com ferramenta.
- **Resultado de estratégia**: resposta, sequência de eventos e métricas de execução.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: O seed inicial contém exatamente cinco serviços e seis alertas, distribuídos em três `firing` e três `resolved`.
- **SC-002**: As três ferramentas executam suas operações válidas e rejeitam argumentos inválidos ou referências inexistentes.
- **SC-003**: Cada estratégia retorna resposta, trace tipado e ambas as métricas; nenhuma excede o limite de iterações e Plan-and-Execute não excede oito passos.
- **SC-004**: A arena executa todas as estratégias selecionadas com a mesma entrada e exibe resposta, trace e métricas para cada uma.
- **SC-005**: Testes do store e da formatação de trace passam sem acesso à rede.

## Assumptions

- A entrada da arena é uma solicitação textual fornecida pela pessoa que a executa.
- Na ausência de `--strategies`, a arena executa ReAct e Plan-and-Execute; o limite padrão de iterações é oito.
- `latencyMs` mede o tempo total de cada estratégia, incluindo planejamento e replanejamento.
- A temperatura zero é aplicada a todas as chamadas do modelo feitas pelas estratégias.
- MySQL via Sequelize permanece como armazenamento definitivo do projeto; nesta etapa, o runtime da arena usa temporariamente `data/opspilot.json`, sem depender de `DATABASE_URL`.
- O seed MySQL continua protegido para desenvolvimento e é executado separadamente por `npm run seed:mysql`.
- Quando a arena executa várias estratégias, elas rodam sequencialmente e compartilham o mesmo arquivo JSON; mutações persistem e são visíveis às estratégias seguintes.
