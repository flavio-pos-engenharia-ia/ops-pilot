# Research: Métricas de Uso de Contexto

## Decisões

### 1. Usar metadados nativos do LangChain para a contagem real

**Decision**: Ler `AIMessage.usage_metadata.input_tokens` nos resultados de cada chamada ao modelo contribuinte. Para operações com saída estruturada, preservar o resultado bruto da chamada junto ao valor parseado para que seus metadados também entrem na agregação. Não calcular `promptTokens` a partir do comprimento do texto.

**Rationale**: A documentação oficial de `ChatOpenAI` mostra `usage_metadata` no `AIMessage`, com `input_tokens`, `output_tokens` e `total_tokens`. A mesma resposta também contém `response_metadata.tokenUsage.promptTokens`, mas `usage_metadata` é o contrato padronizado do LangChain e evita acoplamento com nomes de campos do provedor. A configuração existente usa `ChatOpenAI` com a URL compatível do OpenRouter.

**Evidence**:
- [LangChain JS: ChatOpenAI integration](https://docs.langchain.com/oss/javascript/integrations/chat/openai) — exemplo de `invoke` e forma de `AIMessage.usage_metadata`; documenta também configurações de compatibilidade de streaming para proxies.
- [OpenRouter: Usage Accounting](https://openrouter.ai/docs/cookbook/administration/usage-accounting) — descreve `usage.prompt_tokens` nas respostas e disponibilidade automática de uso na integração documentada.
- Dependências locais declaradas em `package.json`: `@langchain/core` 1.5.x, `@langchain/openai` 1.8.x e `@langchain/langgraph` 1.7.x.

**Alternatives considered**:
- Estimar `promptTokens` a partir de caracteres: rejeitada porque o requisito distingue uso real de estimativa.
- Ler diretamente `response_metadata.tokenUsage.promptTokens`: rejeitada como fonte primária por ser menos portável que `usage_metadata`.
- Adicionar tokenizer ou pacote de observabilidade: rejeitado por não ser necessário para a estimativa solicitada e por ampliar dependências.

### 2. Agregar por chamada e falhar de forma explícita se houver uso ausente

**Decision**: Cada estratégia acumula o `input_tokens` real das chamadas que contribuem para gerar ou revisar a resposta. Só publica um total numérico se todas essas chamadas tiverem um inteiro não negativo; se qualquer uma não tiver, retorna `null`. A revisão síncrona faz parte do total. A reflexão de aprendizado em segundo plano fica excluída porque não altera a resposta entregue.

**Rationale**: Um subtotal de apenas algumas chamadas aparentaria ser o total real do turno e poderia induzir a uma leitura incorreta. `null` diferencia indisponibilidade de zero e de estimativa. O projeto já agrega `llmCalls` e `latencyMs` em `StrategyMetrics` e combina os resultados da estratégia e reflexão em `src/agents/reflection.ts`.

**Alternatives considered**:
- Somar somente chamadas com uso disponível: rejeitada porque produz um total parcial apresentado como completo.
- Usar estimativa para completar o total: rejeitada porque mistura grandezas incompatíveis e viola FR-004.

### 3. Estimar por fonte com helper puro

**Decision**: `estimateTokens(text)` retorna `Math.ceil(text.length / 4)`, com resultado zero para string vazia. O serviço estima separadamente os fragmentos formatados de instruções, memórias, histórico e mensagem atual. Fontes ausentes recebem zero.

**Rationale**: Implementa diretamente a heurística solicitada, é determinístico e não precisa de tokenizer ou I/O. Os fragmentos devem refletir o texto efetivamente composto para cada fonte, sem afirmar que o subtotal estimado reconcilia com o uso real.

**Alternatives considered**:
- Dividir o prompt completo e tentar atribuir o total a cada fonte: rejeitada porque perde a separação por origem.
- Exigir que a soma das estimativas coincida com o uso real: rejeitada por causa da aproximação e de chamadas repetidas/revisões.

### 4. CLI validada, com script shell como entrada

**Decision**: Implementar a interação HTTP e validação Zod em `src/conversa-longa.ts`; manter `conversa-longa.sh` como entrada shell pequena que executa o utilitário com Node/tsx. A ferramenta mantém o mesmo `conversationId` entre turnos e imprime a contagem ou a indisponibilidade depois de cada resposta.

**Rationale**: Segue o padrão TypeScript/ESM do projeto e a regra constitucional de validar entradas externas na CLI. O script-shell solicitado continua sendo o comando visível e não depende de um parser JSON externo.

**Alternatives considered**:
- Fazer parsing de JSON e validação apenas em shell: rejeitada por duplicar lógica e não seguir a validação Zod nas fronteiras.
- Fazer chamadas diretas ao provedor: rejeitada porque a ferramenta deve testar o contrato real de `/chat`.

## Contexto existente

- `src/services/chat-service.ts` compõe instruções, memórias, histórico e mensagem atual numa pergunta única e acrescenta `historyMessages` às métricas.
- `src/controllers/chat-controller.ts` seleciona os campos de métricas publicados pelo endpoint.
- `src/agents/react.ts`, `src/agents/plan-and-execute.ts` e `src/agents/reflection.ts` executam chamadas do modelo em diferentes caminhos; a última também envolve geração síncrona de crítica.
- Não existe `conversa-longa.sh` no repositório, portanto o ponto de entrada será novo.

## Perguntas em aberto

Nenhuma. A disponibilidade parcial de uso real é tratada como total indisponível, e os metadados omitidos não são substituídos por estimativas.
