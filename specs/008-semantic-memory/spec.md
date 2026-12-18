# Feature Specification: Memória Semântica por Usuário

**Feature Branch**: `not-created`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Memória semântica: MemoryStore por userId - rember(dedup > 0.92), recall top-3 por produto escalar (min 0.3), forget; tabela memories, embedding all-MiniLM-L6-v2 local BLOB;
/chat ganha userId e injeta o recall no prompr; teste: recall acha fato sem palavra em comum.
user: @huggingface/transformers com pooling: mean + normaliza:true e lazy singleton
src/memory/embeddings.ts e src/memory/memory-store.ts
As colunas de memories (id, user_id, fact, embedding, created_at)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registrar e recuperar fatos relevantes (Priority: P1)

Como usuário do OpsPilot, quero que fatos que compartilho sejam lembrados e recuperados por significado, para que o agente possa usar informações relevantes mesmo quando minha pergunta usa palavras diferentes.

**Why this priority**: Recuperar conhecimento por significado, em vez de depender de palavras idênticas, é o benefício central da memória semântica.

**Independent Test**: Registrar um fato sobre a localização da operação e consultá-lo com uma pergunta sobre onde fica a região de produção, sem reutilizar as palavras do fato; confirmar que o fato aparece entre os resultados.

**Acceptance Scenarios**:

1. **Given** um usuário e um fato ainda não registrado, **When** o usuário solicita que o sistema o lembre, **Then** o fato fica disponível para consultas posteriores daquele usuário.
2. **Given** um fato lembrado, **When** o usuário faz uma consulta semanticamente relacionada, mas sem palavras em comum com o fato, **Then** o fato pode ser recuperado se sua similaridade atingir o mínimo de 0,3.
3. **Given** mais de três fatos relevantes para uma consulta, **When** o usuário solicita uma lembrança, **Then** o sistema retorna no máximo os três fatos mais similares, ordenados do mais similar ao menos similar.
4. **Given** fatos de usuários diferentes, **When** um usuário solicita uma lembrança, **Then** os resultados incluem somente fatos pertencentes a esse usuário.

### User Story 2 - Evitar duplicatas e esquecer fatos (Priority: P2)

Como usuário do OpsPilot, quero evitar registrar repetidamente o mesmo fato e poder esquecê-lo, para manter minhas lembranças úteis e sob meu controle.

**Why this priority**: Deduplicação mantém a memória concisa, e a capacidade de esquecer permite corrigir ou remover informações armazenadas.

**Independent Test**: Registrar duas formulações com similaridade superior a 0,92 e verificar que não criam lembranças duplicadas; em seguida, esquecer a lembrança e confirmar que ela não é mais recuperada.

**Acceptance Scenarios**:

1. **Given** que já existe uma lembrança de um usuário, **When** ele registra um fato com similaridade superior a 0,92, **Then** o sistema não cria uma segunda lembrança duplicada.
2. **Given** uma lembrança pertencente ao usuário, **When** o usuário solicita que ela seja esquecida, **Then** ela deixa de estar disponível para consultas.
3. **Given** uma lembrança pertencente a outro usuário, **When** um usuário tenta esquecê-la, **Then** a lembrança permanece intacta e não é revelada.

### User Story 3 - Usar lembranças durante o chat (Priority: P1)

Como usuário do OpsPilot, quero que o chat considere minhas lembranças relevantes, para receber respostas contextualizadas sem repetir informações já compartilhadas.

**Why this priority**: A memória só agrega valor ao atendimento quando o contexto recuperado influencia as respostas do agente sem misturar informações de usuários diferentes.

**Independent Test**: Registrar um fato para um usuário, enviar uma mensagem de chat semanticamente relacionada e verificar que a resposta considera o fato; repetir com outro usuário e confirmar que o fato não é incluído.

**Acceptance Scenarios**:

1. **Given** uma solicitação de chat com identificador de usuário e lembranças relevantes, **When** o agente prepara a resposta, **Then** o contexto recuperado desse usuário é incluído na solicitação do agente.
2. **Given** uma solicitação de chat sem lembranças que atinjam o mínimo de similaridade, **When** o agente prepara a resposta, **Then** nenhum fato irrelevante é incluído como memória recuperada.
3. **Given** lembranças pertencentes a outro usuário, **When** o agente prepara uma resposta, **Then** nenhuma delas é incluída no contexto do chat.

### Edge Cases

- Uma consulta sem resultados acima da similaridade mínima retorna uma lista vazia e não inventa fatos.
- Quando vários fatos têm a mesma similaridade, a quantidade máxima continua sendo três; a ordem entre empates pode ser estável por criação mais antiga primeiro.
- Um fato já registrado com similaridade exatamente igual a 0,92 não é considerado duplicata, pois a regra de deduplicação se aplica a valores superiores a 0,92.
- Uma solicitação para esquecer um identificador inexistente ou que não pertence ao usuário não remove nem expõe fatos de outros usuários.
- Uma solicitação de chat sem identificador de usuário é inválida e não pode usar memória de qualquer usuário.
- Falhas ao produzir ou consultar representações semânticas devem ser comunicadas explicitamente; o sistema não deve apresentar uma operação de memória como bem-sucedida quando ela falhar.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST permitir registrar um fato associado a um único usuário e preservá-lo para consultas posteriores.
- **FR-002**: O sistema MUST identificar fatos semanticamente semelhantes usando representações normalizadas e produto escalar.
- **FR-003**: Ao registrar um fato cuja similaridade com uma lembrança existente do mesmo usuário seja superior a 0,92, o sistema MUST evitar criar uma lembrança duplicada. Similaridades iguais ou inferiores a 0,92 MUST continuar elegíveis para registro.
- **FR-004**: O sistema MUST recuperar somente lembranças do usuário solicitado cuja similaridade com a consulta seja igual ou superior a 0,3, em ordem decrescente de similaridade, retornando no máximo três.
- **FR-005**: O sistema MUST permitir que um usuário esqueça uma lembrança sua sem permitir que essa operação remova ou revele lembranças de outro usuário.
- **FR-006**: A solicitação de chat MUST exigir um identificador de usuário e usar as lembranças relevantes desse usuário como contexto para gerar a resposta.
- **FR-007**: A ausência de lembranças elegíveis MUST permitir que o chat prossiga sem contexto de memória.
- **FR-008**: O sistema MUST manter as lembranças isoladas por usuário em operações de registro, recuperação, deduplicação e esquecimento.
- **FR-009**: Fatos e suas representações semânticas MUST permanecer disponíveis após reinicializações da aplicação.
- **FR-010**: Falhas em operações de memória MUST ser comunicadas explicitamente e não podem produzir resultados que indiquem sucesso quando a operação não foi concluída.

### Key Entities *(include if feature involves data)*

- **Lembrança**: fato persistente pertencente a um usuário, com identificador, conteúdo, representação semântica e data de criação.
- **Usuário**: titular que delimita as operações de registro, recuperação, deduplicação e esquecimento de suas lembranças.
- **Consulta de memória**: texto associado a um usuário, usado para localizar e ordenar lembranças semanticamente relevantes.
- **Contexto de chat**: conjunto de até três lembranças relevantes do usuário, disponibilizado ao agente durante a resposta.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em todos os testes de isolamento, 100% dos fatos retornados, deduplicados ou esquecidos pertencem exclusivamente ao usuário da solicitação.
- **SC-002**: Em todos os testes de recuperação, são retornados somente fatos com similaridade de pelo menos 0,3, ordenados por similaridade, sem exceder três resultados.
- **SC-003**: Uma consulta semanticamente relacionada a um fato, mesmo sem palavras em comum, recupera esse fato quando sua similaridade alcança 0,3 ou mais.
- **SC-004**: Em todos os testes de deduplicação, fatos com similaridade acima de 0,92 não produzem uma nova lembrança, enquanto fatos com similaridade de 0,92 ou menos podem ser registrados.
- **SC-005**: Após esquecer uma lembrança, 100% das consultas subsequentes deixam de retorná-la.
- **SC-006**: Em todos os testes de chat, somente lembranças relevantes do usuário da solicitação são consideradas; sem lembranças elegíveis, o chat continua sem contexto de memória.
- **SC-007**: As lembranças registradas continuam disponíveis para o mesmo usuário após reinicialização da aplicação.

## Assumptions

- O identificador de usuário recebido pelo chat representa o usuário correto; autenticação e autorização de identidade ficam a cargo da camada que chama o chat.
- A operação de esquecimento identifica uma lembrança pelo seu identificador e só a remove quando pertence ao usuário solicitante.
- Ao detectar uma duplicata acima do limiar, o sistema mantém a lembrança existente e não cria uma segunda cópia.
- As lembranças são persistentes até que o usuário as esqueça; não há expiração automática nesta funcionalidade.
- O processamento das representações semânticas ocorre localmente, sem enviar fatos a serviços externos de geração de embeddings.
- A memória semântica não inclui edição de fatos, compartilhamento entre usuários ou recuperação de conversas antigas.
