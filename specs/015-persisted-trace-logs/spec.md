# Feature Specification: Trace Persistido e Logs Estruturados

**Feature Branch**: `[015-persisted-trace-logs]`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "Trace persistido + logs JSON:
- /chat: requestId no corpo e no header X-Request-id.
- - SQLite: request (métricas)  e trace_events (node, payloads)
- - src/obs/logger.ts: 1 linha JSON por evento, só metadados
- - GET /requests/id registro + trace ordenado"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Correlacionar cada atendimento do chat por identificador único (Priority: P1)

Como pessoa ou sistema que consome o chat do OpsPilot, quero receber um identificador único da requisição (`requestId`) tanto no corpo da resposta quanto no cabeçalho `X-Request-Id`, para correlacionar respostas, logs operacionais e consultas posteriores de auditoria sem precisar habilitar o trace completo em toda chamada de chat.

**Why this priority**: O identificador de requisição é a chave de correlação que conecta a resposta entregue ao cliente, os eventos emitidos nos logs e o histórico diagnóstico persistido.

**Independent Test**: Enviar solicitações válidas ao `/chat` (com e sem `includeTrace`) e confirmar que cada resposta traz um `requestId` único e não vazio no corpo e o mesmo valor exato no cabeçalho `X-Request-Id`, preservando os demais campos do contrato atual.

**Acceptance Scenarios**:

1. **Given** uma solicitação válida enviada a `/chat`, **When** o atendimento é concluído com sucesso, **Then** a resposta inclui o campo `requestId` no corpo e o cabeçalho `X-Request-Id` com exatamente o mesmo identificador não vazio.
2. **Given** duas solicitações distintas enviadas a `/chat` (mesmo dentro da mesma conversa), **When** ambas são processadas, **Then** cada resposta recebe um `requestId` exclusivo e independente do `conversationId`.
3. **Given** uma solicitação enviada a `/chat` com `includeTrace` omitido ou `false`, **When** a resposta é entregue, **Then** o campo `trace` continua omitido no corpo de `/chat`, enquanto `requestId` e `X-Request-Id` permanecem presentes para consulta posterior.
4. **Given** uma solicitação enviada a `/chat` que resulta em erro de validação ou falha de execução, **When** a resposta de erro é retornada, **Then** o cabeçalho `X-Request-Id` ainda identifica a tentativa de requisição sem expor dados internos sensíveis.

---

### User Story 2 - Persistir métricas e trace completo e consultá-los por requisição (Priority: P1)

Como pessoa responsável pela operação e diagnóstico do OpsPilot, quero que o registro de cada atendimento concluído (com suas métricas) e todos os seus eventos de trace (com `node` e payloads) sejam persistidos e possam ser consultados em `GET /requests/:id` com o trace ordenado, para investigar decisões do agente, uso de ferramentas, fallbacks e consumo de contexto mesmo após reinicializações ou quando o cliente não pediu o trace na chamada original.

**Why this priority**: A persistência das métricas e dos eventos de trace com consulta dedicada viabiliza auditoria pós-incidente sem sobrecarregar todas as respostas síncronas do chat.

**Independent Test**: Executar um atendimento em `/chat` com `includeTrace: false`, capturar o `requestId` retornado, reiniciar a instância sobre o mesmo armazenamento e consultar `GET /requests/:id`, verificando o registro com métricas completas e todos os eventos de trace em ordem sequencial crescente.

**Acceptance Scenarios**:

1. **Given** um atendimento concluído em `/chat` (independentemente de `includeTrace` ser `true` ou `false`), **When** o operador consulta `GET /requests/:id` usando o `requestId` retornado, **Then** recebe o registro da requisição com suas métricas consolidadas e a lista completa de eventos de trace ordenada crescentemente por sequência (`1..N`).
2. **Given** um atendimento que percorre múltiplos nós (como preparação de contexto, sumarização, roteamento, uso de ferramentas, reflexão, fallback e resposta), **When** `GET /requests/:id` é consultado, **Then** cada evento retornado preserva sua posição sequencial, o identificador de `node`, o tipo de evento e seu payload estruturado original.
3. **Given** registros de requisições e eventos de trace já gravados no armazenamento configurado, **When** o serviço é encerrado e iniciado novamente sobre o mesmo armazenamento, **Then** `GET /requests/:id` continua retornando integralmente o registro de métricas e o trace ordenado.
4. **Given** um identificador inexistente (ou pertencente a uma tentativa de chat não concluída), **When** `GET /requests/:id` é consultado, **Then** o sistema responde com erro explícito de recurso não encontrado (`404`).

---

### User Story 3 - Acompanhar eventos em logs JSON enxutos apenas com metadados (Priority: P2)

Como pessoa que monitora a operação do OpsPilot em tempo real por coletores de log, quero que cada evento de trace gere exatamente uma linha JSON contendo apenas metadados operacionais — sem mensagens de usuário, respostas, argumentos de ferramentas ou conteúdos internos — para observar o fluxo por nó e por requisição com privacidade, baixo volume e facilidade de indexação.

**Why this priority**: Logs estruturados de linha única alimentam observabilidade contínua sem vazar conteúdos potencialmente sensíveis ou extensos que já estão resguardados no armazenamento persistente de trace.

**Independent Test**: Executar um turno de chat que produza múltiplos eventos de trace (incluindo pensamento, chamada de ferramenta, observação e resposta final) com captura da saída do registrador de logs e confirmar que cada evento gera exatamente uma linha JSON válida contendo somente metadados correlacionados pelo `requestId`, sem nenhum texto de payload.

**Acceptance Scenarios**:

1. **Given** um atendimento de chat que produz `N` eventos de trace, **When** o turno é registrado, **Then** são emitidas exatamente `N` linhas independentes, cada uma contendo um objeto JSON válido em linha única.
2. **Given** qualquer linha JSON emitida pelo registrador de observabilidade, **When** seu conteúdo é inspecionado, **Then** ela contém apenas metadados do evento (como instante de emissão, `requestId`, ordem sequencial, `node` e `type`), permitindo correlacionar a linha ao registro completo da requisição.
3. **Given** eventos de trace cujos payloads contenham perguntas do usuário, respostas do assistente, pensamentos, críticas, passos de plano, argumentos de ferramentas, resultados de observações ou justificativas textuais, **When** as linhas JSON de log são emitidas, **Then** nenhum desses payloads ou conteúdos textuais aparece na saída de log.

### Edge Cases

- A leitura e a comparação de cabeçalhos HTTP são insensíveis a maiúsculas e minúsculas; o cabeçalho `X-Request-Id` (`X-Request-id`) deve transportar exatamente o mesmo valor retornado em `requestId` no corpo de `/chat`.
- Mesmo quando o cliente envia `includeTrace: false` (ou omite o campo) em `/chat`, 100% dos eventos de trace gerados no turno devem ser persistidos no armazenamento e registrados como linhas JSON de metadados.
- A gravação do registro da requisição (`request`) e de seus eventos (`trace_events`) deve ser atômica: em caso de falha de persistência, o sistema não deve deixar requisição órfã sem seus eventos nem eventos parciais sem registro pai.
- Se eventos de trace forem lidos do armazenamento fora da ordem física de inserção, `GET /requests/:id` deve sempre entregá-los estritamente ordenados pela sequência crescente do turno (`sequence` de `1` até `N`).
- Métricas opcionais ou anuláveis do turno — como `promptTokens` indisponível (`null`) ou `modelUsed` nulo em cenários isolados — devem preservar fielmente a distinção entre zero e nulo (`null`) tanto na persistência quanto na resposta de `GET /requests/:id`.
- Solicitações de `/chat` rejeitadas na entrada (`400`, `404`, `422`) ou interrompidas antes de concluir o turno (`500`, `503`, `504`) não devem persistir registros parciais como atendimentos concluídos; consultar seu identificador em `GET /requests/:id` deve retornar não encontrado (`404`).
- Payloads contendo quebras de linha, aspas ou caracteres especiais nunca devem quebrar o formato de linha única dos logs JSON (pois payloads não entram nos logs) e devem permanecer íntegros quando recuperados em `GET /requests/:id`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST atribuir um identificador único e não vazio (`requestId`) a cada solicitação recebida em `/chat` e devolvê-lo no cabeçalho de resposta `X-Request-Id`.
- **FR-002**: Em toda resposta de sucesso (`200`) de `/chat`, o corpo da resposta MUST incluir o campo `requestId` com exatamente o mesmo valor enviado no cabeçalho `X-Request-Id`, preservando inalterados os campos existentes (`conversationId`, `answer`, `metrics` e `trace` opcional controlado por `includeTrace`).
- **FR-003**: Para todo atendimento concluído com sucesso em `/chat`, o sistema MUST persistir um registro da requisição contendo ao menos `requestId`, `conversationId`, instante de registro e o conjunto completo de métricas do turno (`llmCalls`, latência, `historyMessages`, `promptTokens`, `modelUsed` e `contextBreakdown`).
- **FR-004**: Para todo atendimento concluído com sucesso em `/chat`, o sistema MUST persistir todos os eventos de trace do turno associados ao `requestId` — independentemente do valor de `includeTrace` na chamada — preservando para cada evento sua posição sequencial (`sequence`), o nó de origem (`node`), o tipo do evento (`type`) e seu payload estruturado específico.
- **FR-005**: A persistência do registro da requisição e de todos os seus eventos de trace MUST ocorrer de forma transacional/atômica no mesmo armazenamento local configurado para o produto (`OPSPILOT_DB`, com padrão `./data/opspilot.db` e suporte a armazenamento isolado em memória para testes), sobrevivendo a reinicializações quando persistido em arquivo.
- **FR-006**: Solicitações de `/chat` que falharem por entrada inválida, conversa inexistente, estratégia desconhecida, indisponibilidade de dependência, tempo esgotado ou erro inesperado MUST NOT persistir registros incompletos de requisição ou trace parcial como atendimentos concluídos.
- **FR-007**: Para cada evento de trace de um atendimento concluído, o componente dedicado de logging de observabilidade MUST emitir exatamente uma linha contendo um objeto JSON válido (sem formatação multilinha) restrito exclusivamente a metadados do evento (incluindo `requestId`, `sequence`, `node`, `type` e carimbo de tempo).
- **FR-008**: As linhas JSON emitidas pelo logging de observabilidade MUST NOT incluir payloads de domínio ou conteúdos sensíveis, tais como mensagens do usuário, respostas finais, pensamentos, críticas, passos de plano, argumentos ou resultados de ferramentas, justificativas textuais livres, resumos de conversa ou segredos.
- **FR-009**: O sistema MUST disponibilizar a operação `GET /requests/:id`, retornando com status `200` o registro persistido da requisição correspondente (`requestId`, `conversationId`, instante de registro e `metrics` no contrato público do chat) acompanhado da coleção `trace` com todos os eventos reconstruídos e ordenados de forma estritamente crescente por `sequence`.
- **FR-010**: Quando `GET /requests/:id` for chamado com um identificador que não exista no armazenamento de requisições concluídas, o sistema MUST responder com status `404` e corpo de erro estruturado e sanitizado, sem expor detalhes internos do armazenamento.
- **FR-011**: Testes automatizados determinísticos e isolados MUST cobrir a presença e igualdade de `requestId` no corpo e em `X-Request-Id` no `/chat`, a persistência atômica de métricas e eventos de trace com payloads, a emissão de 1 linha JSON por evento contendo apenas metadados e a consulta ordenada e tratamento de `404` em `GET /requests/:id`, sem chamadas reais a provedores externos.

### Key Entities *(include if feature involves data)*

- **Registro de Requisição (`request`)**: representação persistida de um turno de chat concluído, identificada unicamente por `requestId`, vinculada a `conversationId`, com carimbo temporal e métricas consolidadas do atendimento (`llmCalls`, latência, `historyMessages`, `promptTokens`, `modelUsed` e `contextBreakdown`).
- **Evento Persistido de Trace (`trace_event`)**: registro individual de uma etapa executada durante uma requisição, vinculado a um `requestId`, contendo ordem sequencial (`sequence`), nó emissor (`node`), categoria do evento (`type`) e payload estruturado com os dados completos daquela etapa.
- **Linha de Log de Observabilidade**: registro textual de linha única em formato JSON emitido por evento de trace, contendo exclusivamente metadados operacionais de correlação e classificação, sem dados de payload.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos atendimentos de chat concluídos com sucesso nos testes, a resposta apresenta o mesmo identificador único de requisição tanto no corpo quanto no cabeçalho de resposta correspondente, sem regressão nos campos existentes do chat.
- **SC-002**: Em 100% dos atendimentos concluídos — inclusive quando o solicitante não pede o trace na resposta imediata do chat — a consulta posterior pelo identificador da requisição retorna as métricas completas do turno e todos os eventos do trace em ordem sequencial estritamente crescente (`1..N`), com seus nós e payloads íntegros.
- **SC-003**: Em 100% dos testes de reinicialização sobre armazenamento persistente, os registros de requisições e seus respectivos traces permanecem integralmente recuperáveis e inalterados após reiniciar o serviço.
- **SC-004**: Em 100% dos atendimentos auditados nos testes de observabilidade, um turno com `N` eventos de trace produz exatamente `N` linhas JSON válidas de linha única, com zero ocorrência de textos de mensagens, respostas, pensamentos, planos, argumentos ou resultados de ferramentas nas linhas emitidas.
- **SC-005**: Em 100% das consultas a identificadores de requisição inexistentes ou correspondentes a turnos que não concluíram com sucesso, o sistema informa explicitamente que o registro não foi encontrado, sem retornar traces parciais nem expor detalhes internos.
- **SC-006**: 100% da suíte automatizada desta funcionalidade executa localmente em armazenamento isolado, de forma determinística e sem conexões com serviços externos.

## Assumptions

- O `requestId` é gerado pelo próprio servidor como um identificador opaco único por requisição recebida em `/chat` (seguindo o mesmo padrão de identificadores opacos já adotado para `conversationId`), evitando colisões de chave ou sobrescrita por clientes externos.
- Como nomes de cabeçalhos HTTP são insensíveis a maiúsculas e minúsculas pelo padrão do protocolo, a emissão de `X-Request-Id` atende integralmente consumidores que leiam `X-Request-id` ou `x-request-id`.
- As métricas devolvidas em `GET /requests/:id` seguem a mesma representação pública exposta em `/chat` (incluindo `latencySeconds`, `llmCalls`, `historyMessages`, `promptTokens`, `modelUsed` e `contextBreakdown`), mantendo consistência direta entre a resposta imediata do chat e a auditoria posterior da requisição.
- Os eventos reconstruídos no campo `trace` de `GET /requests/:id` preservam exatamente a mesma estrutura pública dos eventos devolvidos por `/chat` quando `includeTrace: true` (`sequence`, `node`, `type` e os atributos específicos de cada tipo de evento).
- Apenas atendimentos síncronos concluídos de `/chat` geram registro persistido em `/requests/:id` e emissão dos eventos consolidados do turno; tarefas assíncronas em segundo plano executadas após o envio da resposta (como reflexão de aprendizado de memória) permanecem fora do trace persistido da requisição.
- Esta funcionalidade cobre gravação automática durante `/chat` e leitura individual por identificador em `GET /requests/:id`; listagem paginada, busca filtrada, expurgo ou exclusão de requisições ficam fora do escopo.
