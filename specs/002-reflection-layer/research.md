# Research: Camada Reflection

## Decisões

### Reutilizar a fábrica do modelo existente

- **Decision**: O crítico usa `createModel()` e a mesma configuração OpenRouter/temperatura já usada pelas estratégias. A factory de modelo é injetável no decorator para testes.
- **Rationale**: Mantém uma única origem de configuração, não cria dependência nem cliente alternativo e permite verificar o fluxo sem rede.
- **Alternatives considered**: Criar configuração ou modelo separado para o crítico; rejeitado por duplicar configuração e contrariar o requisito de usar o mesmo modelo.

### Validar crítica como saída estruturada

- **Decision**: O crítico retorna `{ approved: boolean, feedback: string }`, validado com Zod; usar o suporte existente de saída estruturada do modelo LangChain.
- **Rationale**: O projeto já usa `withStructuredOutput` com schemas Zod no planner e replanner de Plan-and-Execute.
- **Alternatives considered**: Interpretar texto livre ou JSON manualmente; rejeitado por não garantir a forma nem os tipos do resultado.

### Adaptar o feedback sem mudar as estratégias base

- **Decision**: Em uma reprovação com reflexões restantes, invocar novamente a estratégia base com a solicitação original acrescida do feedback, mantendo o mesmo `maxIterations`.
- **Rationale**: A interface existente recebe uma solicitação textual e limite; o decorator pode passar contexto adicional sem alterar ReAct, Plan-and-Execute, tools ou seus prompts.
- **Alternatives considered**: Acrescentar um novo campo ao contrato de entrada ou alterar cada prompt/estratégia; rejeitado por aumentar o escopo e acoplar Reflection às implementações internas.

### Agregar traces e métricas no decorator

- **Decision**: Manter eventos de cada execução base e de cada avaliação em ordem cronológica; adicionar `critique` para cada resultado do avaliador e resequenciar a lista agregada. Somar `llmCalls` das estratégias e contar uma chamada por avaliação iniciada. Medir a latência total do decorator.
- **Rationale**: Preserva o formato existente de `TraceEvent` e `StrategyResult`, tornando visíveis as tentativas e o custo completo.
- **Alternatives considered**: Retornar apenas o último trace/contadores da estratégia base; rejeitado por ocultar tentativas e chamadas extras solicitadas.

### Expor Reflection como seleção explícita na arena

- **Decision**: Registrar as duas estratégias decoradas com os nomes `reflect:react` e `reflect:plan-and-execute`; não alterar as seleções padrão originais.
- **Rationale**: Atende às aliases requeridas e preserva o comportamento da arena para usuários atuais.
- **Alternatives considered**: Substituir as estratégias existentes ou tornar Reflection padrão; rejeitado por alterar comportamento fora do escopo.

## Resolução de incertezas

Não há dependências novas nem decisões técnicas pendentes. `maxReflections` conta ciclos de avaliação e regeneração depois da execução inicial; seu padrão é dois e zero desativa avaliações. Cada reprovação provoca regeneração, inclusive no último ciclo permitido; essa resposta é retornada sem avaliação adicional quando o limite termina.
