# Feature Specification: Camada Reflection

**Feature Branch**: `002-reflection-layer`

**Created**: 2026-11-29

**Status**: Draft

**Input**: User description: "Camada Reflection: withReflection(strategy, opts) decora qualquer ReasoningStrategy: executa a base; um crítico (mesmo modelo, saída estruturada { approved, feedback }) avalia a resposta contra as observações do trace; se reprovar, regenera com o feedback no contexto; para em approved ou maxReflections (default 2). Evento "crítico" no trace; métricas somam as chamadas extras. Arena: reflect:react e reflect:plan-and-execute."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Revisar respostas com reflexão (Priority: P1)

Como pessoa de plantão, quero que uma estratégia verifique a resposta proposta contra as observações das ferramentas e tente melhorá-la quando necessário, para reduzir respostas incorretas ou sem suporte nos dados disponíveis.

**Why this priority**: A revisão fundamentada nas observações melhora a confiabilidade das respostas sem substituir as estratégias existentes.

**Independent Test**: Usar uma estratégia e um crítico controlados para verificar aprovação, rejeição, regeneração com feedback e término pelo limite, sem rede.

**Acceptance Scenarios**:

1. **Given** uma estratégia que retorna uma resposta apoiada pelas observações, **When** o crítico aprova, **Then** a resposta é retornada sem nova execução da estratégia.
2. **Given** uma resposta reprovada pelo crítico, **When** ainda há reflexões permitidas, **Then** a estratégia é executada novamente com o feedback do crítico junto ao pedido original.
3. **Given** uma nova resposta após a reprovação, **When** o crítico aprova, **Then** a execução encerra e retorna essa resposta.
4. **Given** respostas reprovadas em todos os ciclos permitidos, **When** o limite é atingido, **Then** a última reprovação ainda provoca uma regeneração e essa resposta final é retornada sem avaliação adicional.

---

### User Story 2 - Comparar estratégias com reflexão na arena (Priority: P2)

Como pessoa de plantão ou desenvolvedora, quero selecionar versões refletidas das estratégias existentes na arena, para comparar suas respostas, traces e custos de execução com as versões originais.

**Why this priority**: A seleção explícita permite experimentar a revisão sem alterar o comportamento padrão das estratégias existentes.

**Independent Test**: Executar a arena com estratégias controladas e selecionar cada nome refletido, verificando que os resultados preservam resposta, trace e métricas.

**Acceptance Scenarios**:

1. **Given** uma estratégia ReAct disponível, **When** a arena seleciona `reflect:react`, **Then** executa a estratégia com reflexão e apresenta seu resultado.
2. **Given** uma estratégia Plan-and-Execute disponível, **When** a arena seleciona `reflect:plan-and-execute`, **Then** executa a estratégia com reflexão e apresenta seu resultado.
3. **Given** estratégias refletidas e originais selecionadas, **When** a arena as executa, **Then** cada resultado identifica sua estratégia e mantém separadas as respectivas métricas e traces.

### Edge Cases

- O limite de reflexões é zero: a estratégia base executa uma vez e não há avaliação adicional.
- O crítico reprova todas as respostas até o limite: a última resposta permanece disponível e a execução não excede o limite.
- Uma resposta não contém observações no trace: o crítico ainda avalia a resposta, considerando que não há observações para sustentá-la.
- O crítico ou uma execução da estratégia base falha: o erro é propagado explicitamente, sem retornar sucesso parcial.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST permitir envolver qualquer estratégia existente com `withReflection(strategy, opts)`, preservando o contrato de entrada e saída da estratégia.
- **FR-002**: A estratégia refletida MUST executar a estratégia base antes da primeira avaliação.
- **FR-003**: O crítico MUST usar o mesmo modelo configurado para as estratégias existentes e produzir uma saída estruturada com `approved` booleano e `feedback` textual.
- **FR-004**: O crítico MUST avaliar a resposta base usando as observações presentes no trace da execução correspondente.
- **FR-005**: Quando o crítico aprovar, a estratégia refletida MUST encerrar e retornar a resposta avaliada sem outra execução base.
- **FR-006**: Quando o crítico reprovar e houver reflexões disponíveis, o sistema MUST executar novamente a estratégia base com o pedido original e o feedback do crítico como contexto.
- **FR-007**: A estratégia refletida MUST encerrar após uma aprovação ou após `maxReflections` ciclos de avaliação e regeneração reprovados; cada reprovação, inclusive no último ciclo permitido, MUST provocar uma regeneração. O padrão de `maxReflections` MUST ser 2.
- **FR-008**: O trace retornado MUST preservar a ordem dos eventos das execuções base e registrar cada avaliação do crítico como evento `critique`, incluindo seu resultado e feedback.
- **FR-009**: As métricas retornadas MUST somar as chamadas de LLM de todas as execuções base e as chamadas adicionais do crítico; a latência MUST incluir toda a execução refletida.
- **FR-010**: A arena MUST disponibilizar os nomes `reflect:react` e `reflect:plan-and-execute` para executar as estratégias existentes com reflexão, sem remover suas opções originais.
- **FR-011**: Erros do crítico ou da estratégia base MUST ser propagados explicitamente, sem produzir resultado de sucesso alternativo.
- **FR-012**: Os fluxos de aprovação, reprovação, limite, traces e métricas MUST poder ser verificados deterministicamente sem chamadas de rede.

### Key Entities *(include if feature involves data)*

- **Avaliação crítica**: decisão de aprovação e feedback gerados ao comparar uma resposta com as observações disponíveis.
- **Tentativa refletida**: execução da estratégia base associada ao pedido, à resposta e ao trace usado na avaliação.
- **Resultado refletido**: resposta final, trace cronológico das tentativas e avaliações, e métricas agregadas.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Uma avaliação aprovada encerra o fluxo sem nova execução base; cada avaliação reprovada provoca exatamente uma nova execução base, inclusive no último ciclo permitido.
- **SC-002**: Sem configuração explícita, o fluxo realiza no máximo duas reflexões; com limite configurado, nunca excede esse limite.
- **SC-003**: Em todos os resultados refletidos, as chamadas de LLM correspondem à soma das chamadas da estratégia base e do crítico em cada ciclo executado.
- **SC-004**: Cada estratégia refletida disponível na arena pode ser selecionada individualmente e retorna resposta, trace e métricas.
- **SC-005**: Os testes determinísticos cobrem aprovação, reprovação com feedback, limite atingido e agregação de métricas sem acesso à rede.

## Assumptions

- `maxReflections` é um inteiro não negativo e conta ciclos de avaliação e regeneração após a execução inicial; zero desativa reflexão.
- A resposta final, se não houver aprovação antes do limite, é a última resposta produzida pela estratégia base.
- A regeneração provocada pela última reprovação permitida é retornada sem uma avaliação crítica adicional, pois o limite já foi alcançado.
- Cada avaliação do crítico que é iniciada conta como uma chamada de LLM.
- Os eventos de todas as tentativas e avaliações são mantidos em ordem cronológica no trace agregado.
- `critique` é o tipo de evento tipado existente para representar a avaliação crítica no trace.
- As estratégias refletidas são selecionáveis explicitamente; as estratégias originais e seu comportamento permanecem inalterados.
