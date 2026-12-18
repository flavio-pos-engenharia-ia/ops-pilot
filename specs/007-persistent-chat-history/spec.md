# Feature Specification: Conversas Persistentes no Chat

**Feature Branch**: `not-created`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Conversa persistente: ConversationStore (append/lastMessages/create) + tabela messagens como no SqliteOpsStore; /chat: consersationId opcional, devolvido na resposta; 12 últimas mensagens no prompt via composição métrica historyMessages; testes :memory: + fake"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Retomar uma conversa (Priority: P1)

Como cliente do OpsPilot, quero continuar uma conversa anterior usando seu identificador, para que o agente possa responder considerando o contexto já trocado.

**Why this priority**: Sem histórico persistente, cada solicitação perde o contexto da conversa e o cliente não consegue manter um diálogo coerente.

**Independent Test**: Enviar uma mensagem sem identificador, guardar o identificador devolvido, e enviar uma segunda mensagem com ele; confirmar que a segunda resposta considera as mensagens anteriores.

**Acceptance Scenarios**:

1. **Given** uma solicitação válida a `/chat` sem `conversationId`, **When** o cliente a envia, **Then** o sistema inicia uma conversa e devolve seu `conversationId` junto da resposta.
2. **Given** uma conversa existente com mensagens trocadas, **When** o cliente envia uma nova solicitação com seu `conversationId`, **Then** o sistema acrescenta a nova troca à mesma conversa e considera o histórico recente ao responder.
3. **Given** duas conversas diferentes, **When** o cliente continua uma delas, **Then** a resposta usa somente o histórico daquela conversa.
4. **Given** uma solicitação cuja geração de resposta falha, **When** o agente não consegue concluir a resposta, **Then** o sistema comunica um erro explícito, mantém a mensagem do cliente no histórico e não apresenta uma resposta do agente como concluída.

### User Story 2 - Usar somente o contexto recente (Priority: P1)

Como cliente do OpsPilot, quero que as respostas considerem as mensagens mais recentes da conversa, para preservar o contexto útil sem incluir trocas antigas em excesso.

**Why this priority**: O histórico recente é necessário para dar continuidade ao diálogo e manter previsível a quantidade de contexto considerada em cada resposta.

**Independent Test**: Criar uma conversa com mais de 12 mensagens anteriores e verificar que somente as 12 mais recentes são consideradas, enquanto mensagens antigas continuam disponíveis no histórico.

**Acceptance Scenarios**:

1. **Given** uma conversa com até 12 mensagens anteriores, **When** o agente prepara uma resposta, **Then** todas essas mensagens anteriores são consideradas e a métrica `historyMessages` informa a quantidade incluída.
2. **Given** uma conversa com mais de 12 mensagens anteriores, **When** o agente prepara uma resposta, **Then** somente as 12 mais recentes são consideradas e `historyMessages` informa 12.
3. **Given** uma conversa sem mensagens anteriores, **When** o agente prepara a primeira resposta, **Then** nenhum histórico anterior é considerado e `historyMessages` informa 0.

### User Story 3 - Manter o histórico entre solicitações (Priority: P2)

Como cliente do OpsPilot, quero que as mensagens de uma conversa permaneçam salvas entre solicitações, para poder retomá-la mesmo depois que a aplicação reiniciar.

**Why this priority**: A continuidade não é confiável se o histórico existir somente durante uma execução.

**Independent Test**: Criar uma conversa, reiniciar a aplicação e continuar a conversa com o identificador recebido; confirmar que as mensagens anteriores ainda estão disponíveis.

**Acceptance Scenarios**:

1. **Given** uma conversa com mensagens gravadas, **When** a aplicação é reiniciada e a conversa é retomada, **Then** as mensagens anteriores continuam associadas ao mesmo identificador.
2. **Given** um identificador de conversa que não existe, **When** o cliente tenta continuar essa conversa, **Then** recebe um erro explícito e nenhuma conversa nova é criada silenciosamente.

### Edge Cases

- Um identificador ausente inicia uma conversa; um identificador existente continua somente a conversa correspondente.
- Um identificador informado, mas inexistente, resulta em erro explícito, sem criar uma conversa substituta.
- Uma conversa com menos de 12 mensagens anteriores inclui todas as disponíveis; uma conversa mais longa inclui exatamente as 12 mais recentes no contexto.
- Mensagens antigas permanecem no histórico persistido mesmo quando deixam de fazer parte do contexto recente.
- Se a geração falhar, a mensagem do cliente permanece no histórico, mas nenhuma mensagem do agente é acrescentada e a solicitação não é apresentada como concluída.
- O histórico de uma conversa não pode aparecer no contexto de outra conversa.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A operação `/chat` MUST aceitar o campo opcional `conversationId`. Quando omitido, o sistema MUST iniciar uma nova conversa.
- **FR-002**: Toda resposta de sucesso MUST devolver o campo `conversationId` correspondente, tanto para conversas novas quanto para conversas retomadas.
- **FR-003**: O sistema MUST preservar as mensagens de cada conversa entre solicitações e reinicializações da aplicação.
- **FR-004**: O sistema MUST associar cada mensagem a uma única conversa e preservar a ordem em que as mensagens foram trocadas.
- **FR-005**: Para gerar uma resposta, o sistema MUST considerar no máximo as 12 mensagens anteriores mais recentes da mesma conversa. Mensagens anteriores à janela MUST permanecer disponíveis no histórico persistido.
- **FR-006**: A métrica `historyMessages` MUST informar a quantidade de mensagens anteriores efetivamente consideradas na resposta, de 0 a 12.
- **FR-007**: Um identificador de conversa informado que não corresponda a uma conversa existente MUST resultar em erro explícito, sem criar uma nova conversa nem iniciar a geração da resposta.
- **FR-008**: O sistema MUST acrescentar a mensagem do cliente ao histórico antes de iniciar a geração. Se a geração falhar, MUST comunicar um erro explícito, manter a mensagem do cliente e não acrescentar uma resposta do agente nem apresentar a solicitação como concluída.
- **FR-009**: Os fluxos de criação, retomada, isolamento de histórico e seleção das mensagens recentes MUST ser verificáveis de forma repetível, sem depender de chamadas a serviços externos de geração de respostas.

### Key Entities *(include if feature involves data)*

- **Conversa**: sequência persistente de mensagens identificada por um valor que o cliente pode usar para retomá-la.
- **Mensagem**: conteúdo enviado pelo cliente ou produzido pelo agente, associado a uma conversa e ordenado dentro dela.
- **Resultado de chat**: resposta produzida para uma solicitação, com o identificador da conversa e a métrica da quantidade de mensagens anteriores consideradas.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das solicitações de chat bem-sucedidas devolvem o identificador da conversa correspondente.
- **SC-002**: Em todos os testes de retomada após reinicialização, 100% das mensagens gravadas permanecem associadas à conversa correta e disponíveis em ordem.
- **SC-003**: Em todos os testes, nenhuma resposta considera mais de 12 mensagens anteriores; a métrica `historyMessages` corresponde exatamente à quantidade considerada.
- **SC-004**: Em todos os testes com conversas distintas, nenhuma mensagem de uma conversa é considerada na resposta da outra.
- **SC-005**: Um identificador inexistente é rejeitado em 100% dos testes correspondentes e não resulta em criação silenciosa de conversa.
- **SC-006**: Os fluxos de sucesso, retomada, erro de identificador e limite de histórico podem ser verificados sem chamadas externas e com resultados repetíveis.

## Assumptions

- Uma mensagem anterior é uma mensagem individual enviada pelo cliente ou produzida pelo agente; a mensagem atual da solicitação não conta entre as 12 mensagens de histórico.
- A mensagem do cliente é persistida antes da geração; a resposta do agente é persistida somente após geração bem-sucedida. Uma geração que falha deixa a mensagem do cliente disponível para uma tentativa posterior, mas não é tratada como troca concluída.
- O identificador de conversa é opaco para o cliente e não concede acesso a outras conversas além daquela identificada.
- Esta funcionalidade não inclui listagem, edição ou exclusão de conversas.
- A métrica `historyMessages` reporta a contagem real de mensagens anteriores usadas, inclusive quando a conversa tem menos de 12 mensagens.
