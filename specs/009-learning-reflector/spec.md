# Feature Specification: Refletor de Aprendizado Durável

**Feature Branch**: `not-created`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Adicionar aprendizado automático de fatos duráveis após cada resposta, sem registrar pedidos pontuais ou segredos, e permitir esquecer preferências."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Aprender fatos duráveis automaticamente (Priority: P1)

Como usuário do OpsPilot, quero que o sistema retenha fatos duráveis que compartilho, sem eu precisar pedir para lembrá-los, para que respostas futuras possam considerar esse contexto.

**Why this priority**: O aprendizado automático é o benefício principal: reduz a necessidade de repetir preferências e informações estáveis em conversas futuras.

**Independent Test**: Enviar uma mensagem identificada com uma preferência explícita e durável; confirmar que a resposta chega sem esperar pelo aprendizado e que uma conversa posterior do mesmo usuário consegue usar o fato. Repetir com pedidos pontuais e segredos e confirmar que nada é salvo.

**Acceptance Scenarios**:

1. **Given** uma mensagem de usuário com um fato durável, explícito e útil em interações futuras, **When** o OpsPilot conclui a resposta, **Then** avalia somente a mensagem mais recente do usuário e, se apropriado, registra no máximo um fato para aquele usuário.
2. **Given** uma preferência durável explicitada pelo usuário, **When** uma conversa posterior do mesmo usuário precisa desse contexto, **Then** o fato pode ser recuperado e considerado na resposta.
3. **Given** uma solicitação pontual ou um detalhe temporário de uma tarefa, **When** o sistema avalia a mensagem para aprendizado, **Then** não o registra como fato durável.
4. **Given** uma mensagem contendo segredo, credencial ou informação pessoal sensível, **When** o sistema avalia a mensagem, **Then** não registra nenhum desses dados.
5. **Given** uma mensagem sem fato durável claro ou cuja classificação seja incerta, **When** o sistema avalia a mensagem, **Then** não cria uma lembrança.
6. **Given** uma falha no processamento ou registro do aprendizado, **When** a resposta do chat já foi concluída, **Then** a resposta permanece válida e a falha fica observável para diagnóstico.

---

### User Story 2 - Esquecer uma preferência (Priority: P2)

Como usuário do OpsPilot, quero pedir que uma preferência seja esquecida, para controlar o que o sistema mantém sobre mim.

**Why this priority**: O controle de remoção é necessário para que o usuário possa corrigir ou revogar uma lembrança automática.

**Independent Test**: Pedir que uma preferência própria seja esquecida e confirmar que ela não aparece em recuperações posteriores; verificar também que nenhuma lembrança de outro usuário é removida ou revelada.

**Acceptance Scenarios**:

1. **Given** uma preferência lembrada pelo usuário, **When** ele pede para esquecê-la de forma identificável, **Then** o agente remove somente a lembrança correspondente daquele usuário e confirma o resultado.
2. **Given** um pedido de esquecimento que possa corresponder a mais de uma preferência, **When** o agente não consegue determinar o alvo com segurança, **Then** solicita esclarecimento sem remover lembranças.
3. **Given** um pedido de esquecimento sem correspondência, **When** o agente tenta localizá-la, **Then** informa que não encontrou uma preferência correspondente e mantém as demais lembranças intactas.
4. **Given** a mensagem mais recente solicita esquecer uma preferência, **When** a resposta é concluída e ocorre a avaliação de aprendizado, **Then** o pedido e a preferência que ele menciona não são reaprendidos a partir dessa mensagem.

### Edge Cases

- Se não houver um usuário identificado para a conversa, nenhum fato pode ser aprendido ou esquecido.
- Se uma mensagem contiver vários fatos candidatos, o sistema registra no máximo um; se não conseguir escolher um fato durável e claro, não registra nenhum.
- Uma mensagem que mistura um fato durável com um segredo não pode fazer com que o segredo seja armazenado; dados sensíveis são excluídos mesmo quando aparecem junto a outros fatos.
- Um pedido de esquecimento não pode expor se outro usuário possui uma preferência semelhante.
- Uma falha ou demora no aprendizado em segundo plano não pode atrasar, invalidar ou alterar a resposta já concluída.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Após cada resposta concluída do chat para um usuário identificado, o sistema MUST avaliar a mensagem mais recente desse usuário como possível fonte de aprendizado.
- **FR-002**: O aprendizado MUST basear-se somente no conteúdo explícito da mensagem mais recente do usuário; não deve extrair fatos de mensagens anteriores ou de conteúdo produzido pelo assistente.
- **FR-003**: O sistema MUST registrar no máximo um fato por mensagem avaliada, e somente quando ele for durável, claramente expresso e útil em interações futuras.
- **FR-004**: O sistema MUST NOT registrar pedidos pontuais, detalhes transitórios de tarefas, segredos, credenciais ou informações pessoais sensíveis. Se não puder determinar com segurança que um fato é apropriado para retenção, MUST não registrá-lo.
- **FR-005**: Cada fato aprendido MUST pertencer exclusivamente ao usuário da conversa e só pode ser recuperado no contexto desse mesmo usuário.
- **FR-006**: O aprendizado MUST ocorrer sem bloquear a resposta do chat. Falhas no aprendizado não podem invalidar nem alterar a resposta já concluída e devem ficar observáveis para diagnóstico.
- **FR-007**: Quando a mensagem não contiver um fato apropriado para retenção, o sistema MUST deixar a memória inalterada.
- **FR-008**: O usuário MUST poder pedir, em linguagem natural, que uma preferência própria seja esquecida; o agente deve remover somente a lembrança correspondente ao usuário da conversa.
- **FR-009**: Se o alvo do pedido de esquecimento for ambíguo ou não existir, o sistema MUST pedir esclarecimento ou informar que não encontrou correspondência, sem remover outra lembrança nem revelar informações de outro usuário.
- **FR-010**: Uma mensagem que solicita o esquecimento de um fato MUST NOT causar a gravação desse fato pela avaliação de aprendizado da mesma resposta.
- **FR-011**: Após uma preferência ser esquecida, respostas posteriores do mesmo usuário MUST NOT receber essa preferência como contexto recuperado.

### Key Entities *(include if feature involves data)*

- **Candidato de aprendizado**: fato potencial extraído da mensagem mais recente do usuário; pode ser descartado se for pontual, sensível, ambíguo ou não durável.
- **Fato lembrado**: informação durável associada a um único usuário, disponível para uso em interações futuras até ser esquecida.
- **Pedido de esquecimento**: solicitação do usuário para remover uma preferência própria, identificada de forma suficiente para evitar remoções acidentais.
- **Usuário**: titular que delimita o aprendizado, a recuperação e o esquecimento de fatos.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em todos os casos de validação com pedidos pontuais, segredos, credenciais ou informações pessoais sensíveis, zero desses conteúdos é registrado como lembrança.
- **SC-002**: Pelo menos 90% dos casos de uma avaliação revisada contendo preferências explícitas e duráveis ficam disponíveis para o mesmo usuário em uma interação posterior.
- **SC-003**: Em todos os cenários testados com aprendizado lento ou indisponível, o usuário recebe a mesma resposta sem aguardar a conclusão do aprendizado.
- **SC-004**: Em 100% dos testes de esquecimento, somente a lembrança correspondente ao usuário solicitante é removida, e ela não volta a aparecer em respostas posteriores.
- **SC-005**: Em 100% dos casos sem candidato de aprendizado válido, a memória do usuário permanece inalterada.

## Assumptions

- O chat já identifica o usuário e dispõe de memória persistente isolada por usuário; esta funcionalidade reutiliza esse contexto.
- Somente informações explicitamente declaradas pelo usuário são candidatas; inferências sobre a pessoa não são aprendidas.
- Cada mensagem avaliada produz zero ou um fato; mensagens com múltiplos fatos não geram várias gravações automáticas.
- Fatos aprendidos permanecem disponíveis conforme as regras existentes de memória até que o usuário peça para esquecê-los.
- O esquecimento é solicitado por conversa; não inclui uma tela de gerenciamento, exportação ou edição em lote das lembranças.
- Se o usuário pedir para esquecer uma preferência de forma inequívoca, o agente pode removê-la sem uma confirmação adicional; pedidos ambíguos exigem esclarecimento.
