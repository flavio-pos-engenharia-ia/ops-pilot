# Feature Specification: Unified Production Graph

**Feature Branch**: `[013-unified-production-graph]`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: A unified conversation flow with context, routing, three strategies, and response; automatic routing based on a decision table; consistent routing and node information in traces; and an optional chat strategy that is recorded as an override when supplied.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Processar conversas com estratégia adequada (Priority: P1)

Como pessoa que usa o OpsPilot para conversar sobre operações, quero que o sistema selecione uma estratégia apropriada ao contexto da conversa e produza uma resposta, para que o atendimento siga um fluxo único e coerente.

**Why this priority**: A seleção automática e a resposta são o fluxo principal do grafo unificado.

**Independent Test**: Enviar uma solicitação de chat sem estratégia predefinida e verificar que o processamento seleciona uma das três estratégias disponíveis e retorna uma resposta.

**Acceptance Scenarios**:

1. **Given** uma solicitação de chat sem estratégia explícita, **When** o sistema processa o contexto, **Then** seleciona uma das três estratégias disponíveis e gera a resposta por esse fluxo.
2. **Given** um contexto que leva a uma estratégia identificável, **When** o sistema decide o encaminhamento, **Then** registra a estratégia selecionada e a justificativa associada.

### User Story 2 - Fornecer uma estratégia explicitamente (Priority: P2)

Como pessoa que integra com o chat, quero poder informar uma estratégia opcionalmente, para direcionar o processamento quando o fluxo automático não for desejado.

**Why this priority**: O override mantém o encaminhamento previsível para casos em que o solicitante já conhece o fluxo necessário, sem remover a seleção automática padrão.

**Independent Test**: Enviar uma solicitação com cada estratégia suportada e confirmar que o trace registra o override e que a estratégia informada é usada.

**Acceptance Scenarios**:

1. **Given** uma solicitação com uma estratégia suportada, **When** o chat a processa, **Then** usa essa estratégia como override e registra essa escolha no trace.
2. **Given** uma solicitação sem estratégia, **When** o chat a processa, **Then** mantém o encaminhamento automático.
3. **Given** uma solicitação com uma estratégia não suportada, **When** o chat valida a entrada, **Then** informa o erro sem substituir silenciosamente a escolha por outra estratégia.

### User Story 3 - Acompanhar o fluxo de processamento (Priority: P3)

Como pessoa que investiga uma resposta do OpsPilot, quero consultar um trace com o nó associado a cada evento e um evento de encaminhamento, para entender como o fluxo percorreu o grafo.

**Why this priority**: Um trace consistente permite compreender decisões e diagnosticar o fluxo unificado.

**Independent Test**: Processar uma solicitação e examinar todos os eventos do trace, confirmando que cada evento identifica seu nó e que o encaminhamento está representado.

**Acceptance Scenarios**:

1. **Given** um processamento concluído, **When** consulto seu trace, **Then** todo evento identifica o nó que o emitiu.
2. **Given** que o sistema seleciona uma estratégia automaticamente, **When** registra o encaminhamento, **Then** o trace contém um evento `route` com a estratégia e a justificativa.
3. **Given** que uma estratégia foi informada como override, **When** o processamento registra o encaminhamento, **Then** o trace identifica a escolha como override em vez de apresentá-la como decisão automática.

### Edge Cases

- Se a decisão automática não corresponder a uma estratégia suportada, o sistema não deve seguir para um nó de estratégia inválido; deve expor uma falha clara no processamento.
- Se a saída de encaminhamento não contiver uma justificativa utilizável, o trace não deve omitir ou inventar silenciosamente essa informação; o processamento deve sinalizar a falha.
- O override explícito deve prevalecer sobre a sugestão automática, sem deixar de registrar a origem da escolha no trace.
- Erros durante qualquer etapa devem preservar a identificação do nó nos eventos de trace que forem emitidos.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST processar conversas por um fluxo unificado que inclua preparação de contexto, encaminhamento, execução de uma das três estratégias disponíveis e produção de resposta.
- **FR-002**: Na ausência de override, o sistema MUST selecionar uma estratégia suportada e registrar uma justificativa para a seleção.
- **FR-003**: A instrução de encaminhamento MUST apresentar uma tabela que descreva as estratégias disponíveis e quando selecionar cada uma.
- **FR-004**: O resultado do encaminhamento MUST conter os campos `route` e `reason`, e `route` MUST corresponder a uma das três estratégias disponíveis.
- **FR-005**: O trace MUST incluir um evento `route` para registrar o encaminhamento, sua estratégia e sua justificativa.
- **FR-006**: Todo evento emitido no trace MUST identificar o nó responsável pela emissão no campo `node`.
- **FR-007**: A solicitação de chat MUST aceitar um campo `strategy` opcional. Quando informado e válido, ele MUST substituir a escolha automática e seu uso MUST estar identificado como override no trace.
- **FR-008**: Quando `strategy` estiver ausente, o sistema MUST manter o encaminhamento automático.
- **FR-009**: Quando `strategy` não corresponder a uma estratégia suportada, o sistema MUST rejeitar a solicitação com erro explícito, sem aplicar fallback silencioso.

### Key Entities

- **Solicitação de chat**: mensagem e contexto enviados para processamento, com um campo opcional de estratégia escolhida.
- **Decisão de encaminhamento**: estratégia selecionada e justificativa correspondente, originada por seleção automática ou override.
- **Evento de trace**: registro de uma etapa do processamento, incluindo o nó que o emitiu; eventos de encaminhamento incluem a decisão registrada.
- **Estratégia**: um dos três fluxos de processamento disponíveis para produzir uma resposta.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos testes de encaminhamento automático, o sistema seleciona uma das três estratégias disponíveis, registra a justificativa e produz uma resposta.
- **SC-002**: Em 100% dos testes com override válido, a estratégia solicitada é a utilizada e o trace a identifica como override.
- **SC-003**: Em 100% dos traces produzidos nos testes, todos os eventos incluem o nó de origem e cada encaminhamento contém estratégia e justificativa.
- **SC-004**: Em 100% dos testes com estratégia não suportada, a solicitação termina com erro explícito e não é encaminhada automaticamente para outra estratégia.

## Assumptions

- As três estratégias disponíveis são as já definidas pelo produto; a definição de seus nomes e critérios detalhados pertence ao planejamento da implementação.
- A tabela de encaminhamento descreve essas mesmas três estratégias e será a referência para decisões automáticas.
- O trace mantém o formato atual, acrescentando a identificação de nó e o evento de encaminhamento sem remover informações existentes.
- O override é válido somente quando corresponde exatamente a uma das estratégias suportadas.
