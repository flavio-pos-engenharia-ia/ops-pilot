# Feature Specification: API de Chat

**Feature Branch**: `not-created`

**Created**: 2026-11-29

**Status**: Draft

**Input**: User description: `POST /chat recebe message, strategy?, reflect? e includeTrace? validados com Zod; default react e trace oculto por padrão. 200 retorna answer e métricas com chamadas à LLM e latência em segundos; trace é incluído quando solicitado. 400 body inválido; 422 estratégia desconhecida; timeout 180s -> 504.`

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar o agente pelo chat (Priority: P1)

Como cliente do OpsPilot, quero receber por padrão a resposta final e métricas concisas, e solicitar o trace quando precisar de diagnóstico, para consultar o chat sem ruído e ainda investigar sua execução.

**Why this priority**: Uma interface de chat acessível por HTTP permite que outros clientes usem as estratégias existentes sem depender da arena de linha de comando.

**Independent Test**: Enviar uma solicitação válida a um servidor de teste configurado com uma estratégia fake determinística; confirmar que a resposta padrão contém apenas resposta e métricas em segundos e que `includeTrace: true` inclui o trace, sem acesso à rede ou a um provedor de modelos.

**Acceptance Scenarios**:

1. **Given** uma mensagem válida sem estratégia ou opção de trace, **When** o cliente envia a solicitação, **Then** o sistema executa `react` e responde com `answer` e métricas de chamadas à LLM e latência em segundos, sem `trace`.
2. **Given** uma mensagem válida com `includeTrace: true`, **When** o cliente envia a solicitação, **Then** o sistema inclui o trace de diagnóstico junto à resposta e às métricas.
3. **Given** uma estratégia conhecida e reflexão solicitada, **When** o cliente envia a solicitação, **Then** o sistema executa a estratégia com reflexão e mantém o mesmo formato conciso de resposta, incluindo trace somente se solicitado.

### User Story 2 - Receber erros de solicitação claros (Priority: P1)

Como cliente do OpsPilot, quero receber um erro apropriado quando a solicitação for inválida ou indicar uma estratégia indisponível, para corrigir o pedido sem confundir falhas de entrada com respostas do agente.

**Why this priority**: A distinção entre entrada inválida e estratégia desconhecida torna o contrato previsível para clientes.

**Independent Test**: Enviar corpos malformados e nomes de estratégia não registrados ao servidor de teste e verificar os respectivos códigos e detalhes de erro, sem chamadas de rede.

**Acceptance Scenarios**:

1. **Given** um corpo ausente ou inválido, **When** o cliente envia a solicitação, **Then** o sistema responde `400` e inclui os problemas de validação.
2. **Given** um corpo válido que seleciona uma estratégia não registrada, **When** o cliente envia a solicitação, **Then** o sistema responde `422` indicando que a estratégia não é conhecida.

### User Story 3 - Receber resposta limitada por tempo (Priority: P2)

Como cliente do OpsPilot, quero que uma solicitação demorada termine com uma indicação explícita de timeout, para que eu possa decidir se devo tentar novamente.

**Why this priority**: Um limite de duração evita que clientes aguardem indefinidamente por uma execução do agente.

**Independent Test**: Usar uma estratégia controlada que não conclui antes do limite e verificar que a solicitação termina com `504` ao atingir o prazo definido, sem depender de serviços externos.

**Acceptance Scenarios**:

1. **Given** uma execução que não termina no prazo de 180 segundos, **When** esse prazo é atingido, **Then** o sistema responde `504` em vez de uma resposta de sucesso.
2. **Given** uma execução que termina antes do prazo, **When** o resultado está disponível, **Then** o sistema retorna o resultado de sucesso sem aguardar o limite.

### Edge Cases

- `message` está ausente, não é texto, está vazio ou contém somente espaços.
- `strategy` está ausente e, portanto, deve selecionar `react`; quando fornecida, não corresponde a nenhuma estratégia registrada.
- `reflect` está ausente ou não é booleano.
- `includeTrace` está ausente (trace oculto) ou não é booleano.
- Uma estratégia com reflexão ultrapassa o limite durante qualquer etapa da execução.
- O corpo não pode ser interpretado como uma solicitação válida; a falha deve ser tratada como erro de entrada, não como sucesso do agente.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST disponibilizar a operação `POST /chat` para receber solicitações de chat.
- **FR-002**: O corpo da solicitação MUST aceitar `message` obrigatório e os campos opcionais `strategy`, `reflect` e `includeTrace`; `message` MUST ser texto não vazio após a remoção de espaços nas extremidades, `strategy`, quando informada, MUST ser texto, e `reflect` e `includeTrace`, quando informados, MUST ser booleanos.
- **FR-003**: Quando `strategy` não for informada, o sistema MUST selecionar `react`. Quando `reflect` não for informado, o sistema MUST executar a estratégia sem reflexão.
- **FR-004**: O sistema MUST validar o corpo da solicitação antes de executar qualquer estratégia. Para um corpo inválido, MUST retornar `400` com um campo `issues` contendo os problemas de validação.
- **FR-005**: O sistema MUST selecionar estratégias somente a partir do conjunto de nomes registrados. Um nome não registrado MUST resultar em `422` e não iniciar execução.
- **FR-006**: Quando `reflect` for verdadeiro, o sistema MUST aplicar reflexão à estratégia selecionada; quando falso, MUST executar a estratégia selecionada sem reflexão.
- **FR-007**: Uma execução concluída com sucesso MUST retornar `200` com a resposta final e as métricas `llmCalls` e `latencySeconds`; MUST omitir `trace` por padrão e incluí-lo somente quando `includeTrace` for `true`.
- **FR-008**: O sistema MUST limitar a duração total de cada solicitação a 180 segundos e retornar `504` quando a execução não terminar dentro desse prazo.
- **FR-009**: O comportamento da operação MUST ser verificável por teste de integração usando uma estratégia fake determinística e sem chamadas de rede.
- **FR-010**: A solicitação enviada à LLM MUST orientar uma resposta concisa, sem informações desnecessárias, e instruir que uma falha de consulta externa seja informada brevemente.

### Key Entities *(include if feature involves data)*

- **Solicitação de chat**: mensagem do cliente, estratégia opcional e indicação opcional de reflexão.
- **Estratégia registrada**: estratégia selecionável pelo seu nome conhecido, com a opção de execução refletida.
- **Resultado de chat**: resposta final e métricas de execução; trace de diagnóstico opcional.
- **Problemas de validação**: detalhes que identificam os campos ou valores inválidos de uma solicitação rejeitada.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das solicitações válidas concluídas antes do limite retornam `200` com resposta final e métricas de chamadas à LLM e latência em segundos; trace não aparece quando não solicitado.
- **SC-002**: 100% dos corpos inválidos cobertos pelos testes de aceitação retornam `400` com problemas de validação; 100% dos nomes de estratégia não registrados cobertos retornam `422`.
- **SC-003**: 100% das execuções que excedem o limite de 180 segundos retornam `504`, e nenhuma solicitação continua aguardando indefinidamente.
- **SC-004**: O caminho de sucesso, a validação, a estratégia desconhecida, a reflexão e o timeout podem ser verificados em testes determinísticos sem acesso à rede.
- **SC-005**: `includeTrace: true` inclui o trace em 100% das respostas válidas solicitadas para diagnóstico, sem alterar a execução da estratégia.

## Assumptions

- Os nomes selecionáveis correspondem às estratégias disponíveis no registro do OpsPilot; estratégia omitida usa `react`.
- `reflect` é falso por padrão e, quando verdadeiro, envolve a estratégia selecionada com o comportamento de reflexão já definido pelo projeto.
- O limite de 180 segundos se aplica à solicitação inteira, incluindo chamadas feitas durante reflexão.
- Erros de validação usam o detalhamento produzido pelo validador de entrada; outros erros HTTP mantêm uma resposta de erro explícita, sem formato de sucesso.
- A autenticação, se necessária para consumidores, é tratada fora do escopo desta operação.
