# Feature Specification: Resiliência de Modelo

**Feature Branch**: `[014-model-resilience]`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "Resiliência de modelo:
- .env: OPENROUTER_MODEL_FALLBACK
- fábrica model.ts: withRetry no primário; withFallbacks([reserva])
- Trace: evento "fallback"; metrics.modelUsed.
- Caso nada funcione, 503"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manter o atendimento com nova tentativa e modelo reserva (Priority: P1)

Como pessoa que utiliza o OpsPilot para operações, quero que falhas transitórias do modelo principal sejam absorvidas por novas tentativas automáticas e que, caso a falha persista, um modelo reserva assuma o processamento, para continuar recebendo respostas sem interrupção desnecessária do atendimento.

**Why this priority**: Garantir a continuidade do atendimento diante de instabilidades do modelo principal é o valor central da resiliência de modelo.

**Independent Test**: Simular falhas controladas no modelo primário — primeiro com recuperação em nova tentativa e depois com esgotamento das tentativas seguido de resposta pelo modelo reserva — e confirmar que a conversa entrega a resposta final sem depender de provedores externos reais.

**Acceptance Scenarios**:

1. **Given** os modelos primário (`OPENROUTER_MODEL`) e reserva (`OPENROUTER_MODEL_FALLBACK`) configurados, **When** o modelo primário responde com sucesso na primeira tentativa, **Then** a solicitação é concluída usando apenas o modelo primário, sem acionar o modelo reserva.
2. **Given** uma falha transitória inicial no modelo primário, **When** uma nova tentativa automática no próprio modelo primário obtém sucesso dentro do limite de tentativas, **Then** a solicitação é concluída pelo modelo primário sem acionar o modelo reserva.
3. **Given** que o modelo primário falha em todas as tentativas permitidas, **When** o modelo reserva responde com sucesso, **Then** o processamento prossegue automaticamente pelo modelo reserva e entrega a resposta final ao usuário.
4. **Given** uma configuração de ambiente em que `OPENROUTER_MODEL_FALLBACK` está ausente ou em branco, **When** a configuração de modelos é validada, **Then** o sistema rejeita a configuração com erro explícito em vez de operar silenciosamente sem modelo reserva.

---

### User Story 2 - Auditar o acionamento do reserva e o modelo utilizado (Priority: P2)

Como pessoa que acompanha a operação, o custo e a qualidade do OpsPilot, quero consultar nas métricas qual modelo atendeu a solicitação (`metrics.modelUsed`) e visualizar no trace cada acionamento do modelo reserva (evento `fallback`), para detectar rapidamente degradações do modelo principal.

**Why this priority**: Sem visibilidade em métricas e no trace, uma degradação recorrente do modelo primário ficaria mascarada pelo sucesso do modelo reserva.

**Independent Test**: Executar solicitações simuladas com sucesso direto no primário, recuperação por nova tentativa no primário e transição para o modelo reserva, verificando o valor de `metrics.modelUsed` e a presença ou ausência do evento `fallback` no trace.

**Acceptance Scenarios**:

1. **Given** uma solicitação atendida exclusivamente pelo modelo primário (na tentativa inicial ou após nova tentativa), **When** a resposta é retornada, **Then** `metrics.modelUsed` informa o modelo primário e nenhum evento `fallback` é registrado no trace.
2. **Given** uma solicitação em que o modelo primário esgota suas tentativas e o modelo reserva conclui a chamada, **When** a resposta é retornada com o trace solicitado, **Then** `metrics.modelUsed` informa o modelo reserva e o trace contém um evento `fallback` associado ao nó em que a troca ocorreu.
3. **Given** um turno com múltiplas chamadas síncronas ao modelo em que ao menos uma delas recorre ao modelo reserva, **When** o turno termina, **Then** `metrics.modelUsed` informa o modelo reserva e o trace registra um evento `fallback` para cada transição realizada para o modelo reserva.
4. **Given** uma solicitação em que ocorre fallback para o modelo reserva, mas sem solicitação explícita de trace, **When** a resposta é entregue, **Then** o campo `trace` continua omitido por padrão e `metrics.modelUsed` informa o modelo reserva.

---

### User Story 3 - Sinalizar indisponibilidade quando nenhum modelo responder (Priority: P2)

Como pessoa ou sistema que consome o chat do OpsPilot, quero receber uma resposta explícita de indisponibilidade temporária (`503`) quando tanto o modelo primário quanto o modelo reserva falharem, para diferenciar indisponibilidade externa de defeitos internos e tratar novas tentativas com segurança.

**Why this priority**: Quando todas as opções configuradas de modelo falham, o consumidor precisa de retorno previsível, seguro e sem vazamento de detalhes sensíveis.

**Independent Test**: Simular falha em todas as tentativas do modelo primário e também no modelo reserva durante uma solicitação de chat e confirmar que o atendimento retorna status `503` com erro estruturado e sanitizado.

**Acceptance Scenarios**:

1. **Given** que o modelo primário falha em todas as suas tentativas e o modelo reserva também falha, **When** o chat processa a solicitação, **Then** a operação encerra com status `503` e mensagem estruturada de indisponibilidade temporária.
2. **Given** que as falhas do modelo primário e do modelo reserva contenham mensagens internas ou credenciais na origem, **When** a resposta `503` é entregue, **Then** nenhum segredo, pilha de execução ou detalhe bruto do provedor é exposto ao solicitante.

### Edge Cases

- Se o modelo primário falhar na primeira chamada mas se recuperar em nova tentativa automática, o modelo reserva não deve ser chamado, nenhum evento `fallback` deve ser emitido e `metrics.modelUsed` deve indicar o modelo primário.
- Se ambos os modelos (primário após novas tentativas e reserva) falharem em qualquer etapa síncrona do atendimento (sumarização de contexto, encaminhamento automático, estratégia ou revisão), a solicitação deve terminar com status `503` e nenhuma resposta parcial do assistente deve ser gravada no histórico da conversa.
- Em turnos com várias etapas que consultam o modelo, uma etapa pode suceder no primário e outra recorrer ao reserva; cada acionamento efetivo do reserva deve produzir seu próprio evento `fallback` identificado pelo respectivo `node`, e `metrics.modelUsed` deve indicar o modelo reserva.
- Se `OPENROUTER_MODEL_FALLBACK` estiver ausente ou contiver apenas espaços em branco, a validação inicial da configuração deve falhar explicitamente, sem substituição silenciosa.
- Se o prazo global da solicitação de chat expirar antes da conclusão das tentativas, deve prevalecer a resposta existente de tempo esgotado (`504`); falhas internas não originadas por indisponibilidade dos modelos devem preservar seu tratamento atual (`500`).
- Caso uma tarefa assíncrona em segundo plano (executada após o envio da resposta ao usuário) esgote o modelo primário e o modelo reserva, a falha deve ser registrada de forma sanitizada sem alterar a resposta já entregue nem interromper o serviço.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST exigir e validar a configuração do modelo reserva por meio da variável de ambiente `OPENROUTER_MODEL_FALLBACK` como texto não vazio após remoção de espaços nas extremidades, documentando essa variável no modelo de configuração do projeto sem versionar ou expor segredos.
- **FR-002**: Toda operação de modelo configurada pelo produto MUST consultar inicialmente o modelo primário (`OPENROUTER_MODEL`) e realizar novas tentativas automáticas e limitadas no próprio modelo primário diante de falhas antes de recorrer ao modelo reserva.
- **FR-003**: O sistema MUST acionar automaticamente o modelo reserva (`OPENROUTER_MODEL_FALLBACK`) somente quando todas as tentativas configuradas para o modelo primário falharem naquela chamada.
- **FR-004**: Quando o modelo primário responder com sucesso — na chamada inicial ou em qualquer nova tentativa permitida — o sistema MUST NOT acionar o modelo reserva nem emitir evento `fallback`.
- **FR-005**: Sempre que uma chamada síncrona do turno recorrer ao modelo reserva após falha das tentativas do modelo primário, o trace MUST incluir um evento do tipo `fallback` contendo o campo `node` da etapa de origem e identificando a transição para o modelo reserva, sem expor credenciais ou diagnósticos internos brutos.
- **FR-006**: A exibição do `trace` na resposta do chat MUST permanecer opcional (`includeTrace: true`), mantendo numeração sequencial crescente e identificação de `node` em todos os eventos emitidos, inclusive `fallback`.
- **FR-007**: O objeto `metrics` retornado pelo chat MUST incluir o campo `modelUsed`, preenchido com o identificador do modelo primário quando todas as chamadas síncronas do turno forem atendidas pelo primário, ou com o identificador do modelo reserva quando ao menos uma chamada síncrona do turno recorrer ao modelo reserva.
- **FR-008**: Quando tanto o modelo primário (após esgotar suas tentativas) quanto o modelo reserva falharem durante uma etapa síncrona do atendimento de chat, o sistema MUST responder com status `503` e corpo de erro estruturado e sanitizado de indisponibilidade temporária, sem persistir resposta do assistente para o turno falho.
- **FR-009**: Os comportamentos e códigos de erro existentes para entrada inválida (`400`), conversa não encontrada (`404`), estratégia desconhecida (`422`), tempo limite esgotado (`504`) e erro interno inesperado não decorrente de indisponibilidade de modelo (`500`) MUST permanecer inalterados.
- **FR-010**: Testes automatizados determinísticos MUST cobrir validação de `OPENROUTER_MODEL_FALLBACK`, recuperação por nova tentativa no modelo primário, acionamento do modelo reserva, registro do evento `fallback` no trace, valor de `metrics.modelUsed` e retorno `503` na falha conjunta dos modelos, sem chamadas reais a provedores externos.

### Key Entities

- **Configuração de modelos resilientes**: conjunto de parâmetros operacionais composto pelo identificador do modelo primário (`OPENROUTER_MODEL`), pelo identificador do modelo reserva (`OPENROUTER_MODEL_FALLBACK`) e pela política limitada de novas tentativas no primário.
- **Evento de trace `fallback`**: registro diagnóstico emitido quando uma chamada síncrona esgota o modelo primário e passa ao modelo reserva, associado à sequência do trace e ao nó de processamento (`node`) em que ocorreu a troca.
- **Métrica `modelUsed`**: atributo presente em `metrics` na resposta do chat que indica qual modelo sustentou o atendimento do turno (primário em operação normal; reserva quando houve fallback no turno).
- **Indisponibilidade de modelo**: condição operacional em que nem o modelo primário (após novas tentativas) nem o modelo reserva conseguem concluir uma etapa síncrona do atendimento, resultando em resposta de indisponibilidade temporária (`503`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos cenários de teste com falha transitória recuperável dentro do limite de tentativas do modelo primário, o atendimento conclui com sucesso sem acionar o modelo reserva, sem emitir evento `fallback` e reportando o modelo primário em `metrics.modelUsed`.
- **SC-002**: Em 100% dos cenários de teste em que o modelo primário esgota suas tentativas e o modelo reserva responde com sucesso, o atendimento entrega resposta válida, reporta o modelo reserva em `metrics.modelUsed` e registra o evento `fallback` com `node` válido quando o trace é solicitado.
- **SC-003**: Em 100% dos cenários de teste em que o modelo primário e o modelo reserva falham, a solicitação é encerrada com resposta explícita de indisponibilidade temporária, zero exposição de credenciais ou mensagens internas do provedor e zero respostas parciais do assistente salvas no histórico.
- **SC-004**: Em 100% dos cenários de teste com configuração do modelo reserva ausente ou em branco, a validação rejeita a configuração imediatamente com erro explícito.
- **SC-005**: 100% da suíte automatizada de resiliência de modelo executa localmente de forma determinística, sem realizar conexões externas a provedores de modelos.

## Assumptions

- `OPENROUTER_MODEL_FALLBACK` é obrigatória na configuração padrão de modelos do produto (assim como `OPENROUTER_MODEL` e a credencial de acesso) e compartilha o mesmo provedor e credencial já utilizados pelo modelo primário.
- O número exato de tentativas no modelo primário antes do fallback (limitado para absorver falhas transitórias sem comprometer o prazo máximo da solicitação) e os campos complementares exatos do evento `fallback` pertencem ao detalhamento da fase de planejamento.
- Em turnos que realizam múltiplas chamadas síncronas ao modelo (como encaminhamento automático, passos de estratégia, reflexão ou sumarização), `metrics.modelUsed` mantém consistência direta com o trace: informa o modelo primário quando não ocorre fallback no turno e informa o modelo reserva sempre que ao menos uma chamada síncrona do turno recorre ao modelo reserva.
- Quando uma solicitação usa override explícito de estratégia (sem chamada ao modelo roteador) e a estratégia é atendida pelo primário, `metrics.modelUsed` informa o modelo primário; para testes isolados que injetam dublês de estratégia sem passar pela configuração real de ambiente, o planejamento definirá um valor padrão consistente para preservar o contrato de `metrics.modelUsed`.
- Tarefas assíncronas em segundo plano executadas após o retorno da resposta (como aprendizado de preferências) beneficiam-se da mesma política de tentativa e reserva, mas não alteram `metrics.modelUsed`, o `trace` nem o status da resposta já enviada ao cliente.
