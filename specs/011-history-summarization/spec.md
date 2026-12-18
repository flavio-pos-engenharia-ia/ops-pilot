# Feature Specification: Sumarização Progressiva do Histórico

**Feature Branch**: `not-created`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "Sumarização de histórico(pruning): tabela conversation_summaries; o que sai das 8 mensagens recentes vira resumo de \"150 tokens preservando decisões, fatos e pendencias, MESCLADO ao resumo anterior e persistido - refeito asó quando 8 novas saem da janela, nunca a cada request. Resumo entra no contexto; evento \"summarize. Com testes fake"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Preservar contexto antigo em conversas longas (Priority: P1)

Como pessoa que conversa com o OpsPilot, quero que mensagens antigas deixem de ocupar a janela de histórico sem perder decisões, fatos e pendências importantes, para que o agente possa continuar uma conversa longa com seu contexto essencial.

**Why this priority**: A sumarização progressiva reduz o histórico detalhado usado em cada solicitação e preserva informações relevantes para a continuidade.

**Independent Test**: Usar um sumarizador fake em uma conversa com mensagens conhecidas, ultrapassar a janela de oito mensagens e verificar o resumo persistido, sua inclusão no contexto e o registro do evento `summarize`.

**Acceptance Scenarios**:

1. **Given** uma conversa cujo histórico ainda não deslocou oito mensagens para fora da janela recente, **When** uma nova solicitação é processada, **Then** o resumo existente permanece inalterado e nenhum novo resumo é criado.
2. **Given** que oito novas mensagens deixaram a janela de oito mensagens recentes, **When** o limite do lote é atingido, **Then** o sistema resume essas mensagens junto ao resumo anterior, preservando decisões, fatos e pendências importantes.
3. **Given** uma conversa com resumo persistido, **When** uma solicitação posterior é enviada, **Then** o resumo é incluído no contexto junto às mensagens recentes.
4. **Given** que uma sumarização é concluída e persistida, **When** a operação é observada, **Then** um evento `summarize` registra a atualização do resumo.

---

### User Story 2 - Retomar o resumo sem sumarização redundante (Priority: P2)

Como pessoa que retoma uma conversa após novas solicitações ou reinicialização, quero que o resumo e o progresso do lote sejam recuperados, para que o sistema não repita a sumarização a cada solicitação nem perca mensagens ainda aguardando o próximo lote.

**Why this priority**: Persistir o resumo e o ponto de progresso mantém a cadência previsível entre solicitações e reinicializações.

**Independent Test**: Persistir um resumo usando um sumarizador fake, recriar o serviço e continuar a conversa; verificar que o resumo é reutilizado e uma nova sumarização só ocorre depois que mais oito mensagens saem da janela.

**Acceptance Scenarios**:

1. **Given** um resumo persistido e menos de oito novas mensagens fora da janela, **When** a conversa é retomada, **Then** o resumo anterior é reutilizado sem uma nova chamada de sumarização.
2. **Given** que oito novas mensagens saíram da janela desde a última sumarização, **When** a conversa é retomada e processada, **Then** o sistema mescla o novo lote ao resumo anterior e persiste uma única atualização.
3. **Given** que a sumarização falha, **When** o sistema tenta processar o lote, **Then** a falha é explícita, o resumo anterior permanece intacto e as mensagens pendentes não são marcadas como resumidas.

## Edge Cases

- Conversas com oito mensagens ou menos não precisam de resumo e continuam usando seu histórico disponível.
- O resumo deve manter-se dentro do limite de 150 tokens e priorizar decisões, fatos e pendências quando o conteúdo exceder o espaço disponível.
- Um resumo ausente é tratado como ponto de partida vazio; o primeiro lote é resumido sem resumo anterior.
- Se a geração falhar, uma atualização incompleta não substitui nem corrompe o resumo previamente persistido.
- Mensagens que saíram da janela após a última atualização permanecem pendentes até completar o próximo lote de oito; não provocam uma chamada de sumarização por solicitação.
- Conversas distintas mantêm resumos e progresso independentes.
- Repetir ou retomar uma solicitação não pode aplicar o mesmo lote de mensagens mais de uma vez ao resumo persistido.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST manter em `conversation_summaries` um resumo persistente e um ponto de progresso independentes para cada conversa.
- **FR-002**: O contexto de cada resposta MUST incluir o resumo persistido, quando existente, as oito mensagens anteriores mais recentes e a mensagem atual do usuário.
- **FR-003**: O sistema MUST considerar para sumarização somente mensagens que já saíram da janela recente e ainda não foram incluídas em um resumo persistido.
- **FR-004**: O sistema MUST atualizar o resumo apenas quando oito novas mensagens tiverem saído da janela desde a atualização anterior; mensagens excedentes aguardam até completar o próximo lote de oito.
- **FR-005**: Cada atualização MUST combinar o resumo anterior, se houver, com o lote novo, preservando decisões, fatos e pendências relevantes, e MUST limitar o resultado a 150 tokens.
- **FR-006**: O resumo atualizado e seu ponto de progresso MUST ser persistidos como uma única atualização coerente, sem perder o resumo anterior nem marcar mensagens como processadas quando a sumarização falhar.
- **FR-007**: Após uma atualização bem-sucedida, o sistema MUST emitir um evento `summarize` associado à conversa e à atualização realizada.
- **FR-008**: Testes automatizados MUST verificar a cadência em lotes, a mesclagem, persistência, retomada, inclusão do resumo no contexto, evento e falhas usando um sumarizador fake, sem chamadas a serviços externos.
- **FR-009**: Mensagens originais MUST continuar disponíveis no histórico persistido; a sumarização altera sua representação no contexto, não apaga o registro original.
- **FR-010**: O uso real e a quantidade de chamadas do turno MUST incluir uma chamada síncrona de sumarização que seja executada para compor o contexto da resposta; se ela não reportar uso válido, `promptTokens` MUST indicar indisponibilidade.
- **FR-011**: A estimativa de contexto para `history` MUST incluir o resumo persistido quando ele for enviado ao agente; a contagem de mensagens MUST continuar contando somente mensagens originais.

### Key Entities *(include if data involved)*

- **Resumo da conversa**: registro persistido por conversa em `conversation_summaries`, limitado a 150 tokens e atualizado em lotes; inclui decisões, fatos e pendências importantes.
- **Progresso de sumarização**: posição ou conjunto de mensagens que identifica quais mensagens fora da janela já foram incorporadas ao resumo.
- **Evento de sumarização**: registro associado à conversa quando uma nova versão do resumo é concluída e persistida.
- **Mensagem de conversa**: mensagem original, preservada em ordem e associada à conversa, que pode estar dentro da janela recente ou aguardando sumarização após sair dela.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em testes com menos de oito novas mensagens fora da janela, são realizadas zero atualizações de resumo; ao completar cada lote de oito, ocorre exatamente uma atualização.
- **SC-002**: Todo resumo persistido tem no máximo 150 tokens segundo a regra de medição definida para o projeto e conserva os fatos, decisões e pendências apresentados nos casos de teste.
- **SC-003**: Após reiniciar o serviço, 100% dos testes recuperam o resumo e o progresso corretos sem reprocessar lotes já incorporados.
- **SC-004**: Em todos os testes de geração ou persistência com falha, o resumo anterior permanece intacto e as mensagens do lote continuam elegíveis para nova tentativa.
- **SC-005**: Cada atualização bem-sucedida emite exatamente um evento `summarize`, e uma solicitação sem atualização não emite esse evento.
- **SC-006**: Todos os testes de comportamento de sumarização são reproduzíveis e executados sem chamadas a provedores externos.
- **SC-007**: Em todos os testes de atualização, o uso e a quantidade de chamadas da sumarização são incluídos nas métricas do turno, e o texto de resumo é estimado na fonte `history`, sem alterar a contagem de mensagens originais.

## Assumptions

- A janela contém até oito mensagens históricas anteriores à solicitação atual; a mensagem atual é fornecida separadamente e passa a fazer parte do histórico das solicitações seguintes.
- O lote para cada atualização contém exatamente as oito mensagens mais antigas ainda não resumidas que já saíram da janela. Mensagens adicionais aguardam os próximos lotes.
- O limite de 150 tokens é tratado como limite superior, não como tamanho obrigatório do resumo. Para tornar a medida repetível, será usada a regra aproximada de tokens já adotada pelo projeto; ela não representa uma contagem exata do provedor.
- O resumo anterior é substituído somente depois que a nova versão mesclada é gerada e persistida com sucesso.
- As mensagens originais permanecem armazenadas para histórico e auditoria, embora o contexto use o resumo em vez de reintroduzir mensagens antigas já resumidas.
- O sumarizador real pode usar o modelo configurado pela aplicação; os testes injetam uma implementação fake determinística.
- O evento `summarize` é parte dos eventos observáveis da conversa e não altera as mensagens enviadas pelo usuário ou produzidas como resposta.
