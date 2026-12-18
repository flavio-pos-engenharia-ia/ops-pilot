# Feature Specification: Métricas de Uso de Contexto

**Feature Branch**: `not-created`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "Instrumente a medição de contexto: src/context/tokens.ts com estimateTokens (chars/4) e o usage real do LangChain; métricas do /chat com prompTokens real e contextBreakdown estimado por fontes; conversa-longa.sh imprime o promptTokens por turno. Com testes."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar o uso real de tokens (Priority: P1)

Como pessoa que acompanha o OpsPilot, quero ver quantos tokens de entrada foram realmente consumidos em cada turno do chat, para entender o custo e o crescimento do contexto sem confundir medições reais com estimativas.

**Why this priority**: A contagem real por turno é a medição central solicitada e permite identificar o impacto das estratégias de raciocínio que fazem várias chamadas ao modelo.

**Independent Test**: Simular uma resposta do modelo com uso de tokens conhecido e confirmar que a métrica do turno apresenta a soma reportada para as chamadas desse turno. Simular também uma resposta sem esse dado e confirmar que o valor não é inventado por estimativa.

**Acceptance Scenarios**:

1. **Given** uma execução de chat cujas chamadas ao modelo informam o uso real de tokens de entrada, **When** o turno termina, **Then** as métricas do chat apresentam a soma desses tokens como `promptTokens`.
2. **Given** uma execução de chat que faz mais de uma chamada ao modelo, **When** o turno termina, **Then** `promptTokens` inclui o uso reportado por todas as chamadas desse turno.
3. **Given** que o uso real de tokens não foi informado pelo modelo, **When** o turno termina, **Then** `promptTokens` indica indisponibilidade e não substitui o valor por uma estimativa.

---

### User Story 2 - Entender as fontes do contexto (Priority: P2)

Como pessoa que investiga o tamanho do contexto, quero ver estimativas separadas por fonte, para identificar quais partes contribuem mais para a entrada enviada ao modelo.

**Why this priority**: A contagem real mostra o total consumido, enquanto a separação estimada ajuda a localizar os componentes que podem explicar esse total.

**Independent Test**: Fornecer conteúdo conhecido para instruções, memórias, histórico e mensagem atual; confirmar que cada fonte aparece separada e que suas estimativas seguem a mesma regra aproximada.

**Acceptance Scenarios**:

1. **Given** um turno com instruções, memórias, histórico e mensagem atual, **When** as métricas são produzidas, **Then** `contextBreakdown` informa uma estimativa para cada fonte presente.
2. **Given** uma fonte vazia ou ausente, **When** as métricas são produzidas, **Then** sua estimativa é zero e nenhuma fonte é atribuída incorretamente a outra.
3. **Given** que as estimativas diferem do uso informado pelo modelo, **When** o usuário consulta as métricas, **Then** os campos continuam identificando claramente qual valor é estimado e qual é real.

---

### User Story 3 - Acompanhar uma conversa longa (Priority: P2)

Como pessoa que executa uma conversa longa de verificação, quero que o roteiro mostre `promptTokens` após cada turno, para observar como o uso real varia conforme a conversa avança.

**Why this priority**: A sequência por turno torna visível a evolução do contexto, complementando as métricas disponíveis para uma única chamada de chat.

**Independent Test**: Executar o roteiro com respostas simuladas contendo contagens de uso conhecidas em turnos sucessivos e confirmar que cada linha apresenta a contagem correspondente àquele turno.

**Acceptance Scenarios**:

1. **Given** uma conversa com vários turnos, **When** o roteiro recebe a resposta de cada turno, **Then** imprime o `promptTokens` daquele turno sem reutilizar o valor anterior.
2. **Given** um turno cuja resposta não informa uso real, **When** o roteiro imprime o resultado, **Then** mostra explicitamente que a contagem está indisponível.

### Edge Cases

- Uma estratégia de raciocínio pode chamar o modelo várias vezes; o total real do turno deve incluir todas as chamadas que reportem uso.
- Algumas respostas do modelo podem não informar o uso real; a estimativa por caracteres não pode ser apresentada como se fosse uma medição real.
- Memórias ou histórico podem estar vazios; as fontes correspondentes devem continuar distinguíveis e contribuir com zero.
- Conteúdo em idiomas ou formatos diferentes continua sujeito à regra estimada de caracteres; essa estimativa não deve ser descrita como uma contagem exata de tokens.
- A soma do uso real pode divergir da soma do contexto estimado, inclusive porque o turno pode incluir chamadas repetidas ou instruções internas que não fazem parte das fontes estimadas.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST estimar tokens de um texto dividindo sua quantidade de caracteres por quatro e arredondando para cima; um texto vazio MUST resultar em zero.
- **FR-002**: As métricas de uma resposta de chat MUST expor `promptTokens` com o uso real de tokens de entrada reportado para as chamadas ao modelo que contribuíram para gerar ou revisar a resposta naquele turno.
- **FR-003**: Quando houver várias chamadas ao modelo no mesmo turno, `promptTokens` MUST agregar os valores reais reportados para todas elas.
- **FR-004**: Se qualquer chamada ao modelo que contribuiu para gerar ou revisar a resposta não informar o uso real, `promptTokens` MUST indicar indisponibilidade e MUST NOT usar a estimativa por caracteres como substituto.
- **FR-005**: As métricas de chat MUST expor `contextBreakdown` com estimativas separadas para instruções, memórias recuperadas, histórico da conversa e mensagem atual do usuário.
- **FR-006**: Cada item de `contextBreakdown` MUST usar a mesma regra de estimativa por caracteres; fontes ausentes MUST contribuir com zero.
- **FR-007**: O sistema MUST manter identificáveis como estimados os valores de `contextBreakdown` e como reais os valores disponíveis em `promptTokens`; não deve afirmar que os dois totais são equivalentes.
- **FR-008**: O roteiro `conversa-longa.sh` MUST imprimir `promptTokens` para cada turno, identificando indisponibilidade quando o valor real não for fornecido.
- **FR-009**: Testes automatizados MUST cobrir a estimativa, o uso real agregado, a ausência de uso real, a separação por fonte e a saída do roteiro por turno, sem depender de chamadas reais a serviços externos.

### Key Entities *(include if feature involves data)*

- **Uso real do turno**: total de tokens de entrada reportado pelas chamadas ao modelo feitas durante uma execução de chat; pode estar indisponível.
- **Detalhamento estimado do contexto**: estimativas do conteúdo enviado por fonte, separando instruções, memórias, histórico e mensagem atual.
- **Turno de conversa longa**: interação individual do roteiro, associada à resposta e às métricas próprias daquele turno.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em todos os testes com uso real informado, `promptTokens` corresponde exatamente à soma dos tokens de entrada reportados para as chamadas do turno.
- **SC-002**: Em todos os testes sem uso real informado, `promptTokens` aparece como indisponível e nunca recebe o valor estimado por caracteres.
- **SC-003**: Para cada texto de teste, a estimativa corresponde ao arredondamento para cima de um quarto de sua quantidade de caracteres; textos vazios resultam em zero.
- **SC-004**: Em 100% dos testes com conteúdo fornecido às fontes, `contextBreakdown` mantém instruções, memórias, histórico e mensagem atual em campos distintos.
- **SC-005**: Em uma conversa de teste com vários turnos, cada turno impresso pelo roteiro mostra sua própria contagem real ou a indicação explícita de indisponibilidade.

## Assumptions

- `promptTokens` representa a soma das contagens reais de entrada fornecidas pelo LangChain para todas as chamadas ao modelo de um turno, inclusive estratégias que executem mais de uma chamada.
- O total inclui chamadas síncronas de geração e revisão que contribuem para a resposta; tarefas assíncronas de aprendizado que não alteram a resposta ficam fora dessa métrica.
- Para uma estimativa inteira, a divisão de caracteres por quatro é arredondada para cima; a string vazia resulta em zero.
- `contextBreakdown` estima as quatro fontes montadas para o contexto de entrada do turno. Por ser aproximado e não necessariamente incluir conteúdo interno de chamadas subsequentes, seus valores não precisam somar o uso real agregado.
- Se qualquer chamada contribuinte não reportar uso real, a API representa `promptTokens` como nulo; o roteiro apresenta esse estado explicitamente.
- O roteiro de conversa longa deve funcionar usando respostas da API e não depende de acesso direto ao provedor do modelo.
- Os testes usam valores de uso controlados e não fazem requisições externas.
