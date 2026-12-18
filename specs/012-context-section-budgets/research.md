# Pesquisa: Orçamento por Seção de Contexto

## Decisões

### Compor e limitar no ponto comum do fluxo de chat

- **Decision**: Extrair a montagem atualmente feita por `composeQuestion` em `ChatService` para um builder puro em `src/context/`. O serviço chama esse builder uma vez antes de executar a estratégia escolhida; as seções são montadas na ordem instruções, resumo, histórico, memórias e mensagem atual.
- **Rationale**: Todas as estratégias selecionadas pelo chat recebem o mesmo `StrategyInput.question`; wrappers como `withReflection` reaproveitam essa entrada. Um ponto comum evita políticas duplicadas ou divergentes e a ordem segue o contrato pedido. A arena não monta histórico, resumo ou memórias e não passa por `ChatService`.
- **Alternatives considered**: Aplicar cortes em cada estratégia duplicaria a política e poderia tratar de modo diferente chamadas de planejamento, execução ou reflexão. Alterar o runner da arena expandiria o escopo sem contexto seccional para limitar.

### Reutilizar a estimativa de tokens existente

- **Decision**: Medir cada seção renderizada com `estimateTokens`, que calcula o teto de um quarto do comprimento em caracteres, incluindo o rótulo e a formatação que pertencem àquela seção.
- **Rationale**: Essa função já é o padrão para `contextBreakdown` em `src/context/tokens.ts` e evita divergência entre orçamento e métricas existentes. Contar a seção formatada impede que seus rótulos fiquem fora do limite.
- **Alternatives considered**: Usar tokenização do provedor adicionaria custo e dependência de modelo no caminho do chat. Criar uma segunda estimativa produziria métricas e limites incompatíveis.

### Aplicar cortes determinísticos e independentes

- **Decision**: Aplicar `cut: "never"` ao resumo e preservá-lo integralmente mesmo quando exceder seu orçamento informativo; remover do histórico as mensagens mais antigas até o texto renderizado caber; remover memórias em ordem crescente de score até a seção caber, mantendo a ordem original entre as memórias restantes. O sistema omite uma seção opcional vazia ou cujo limite não comporta o rótulo, exceto o resumo, que não é omitido pelo orçamento.
- **Rationale**: Segue a clarificação do usuário sobre `cut: "never"` para o resumo, preserva os itens mais recentes do histórico e as memórias mais relevantes e mantém determinística cada política por seção. A ordem das seções e o texto integral das instruções e da solicitação atual permanecem estáveis.
- **Alternatives considered**: Reduzir um orçamento com espaço sobrando em outra seção violaria o isolamento entre limites. Cortar mensagens ou memórias no meio de seu conteúdo perderia unidade e contexto.

### Validar configuração na fronteira e mantê-la injetável

- **Decision**: Interpretar as variáveis `CONTEXT_BUDGET_SUMMARY`, `CONTEXT_BUDGET_WINDOW` e `CONTEXT_BUDGET_MEMORIES` como inteiros não negativos, com defaults 200, 1200 e 300. O builder aceita ambiente/configuração explícita nos testes e usa `process.env` no caminho padrão; uma chave definida com valor inválido gera erro Zod claro.
- **Rationale**: Segue o padrão existente de funções que recebem um `environment` opcional e a exigência constitucional de validar variáveis externas com Zod. Injeção explícita evita alterar o ambiente global entre testes.
- **Alternatives considered**: Ler `process.env` durante cada corte dificulta determinismo e repetiria validação. Tratar valor inválido como ausência esconderia erro de configuração e poderia criar cortes inesperados.

### Manter armazenamento, recuperação e contratos existentes

- **Decision**: Não alterar `ConversationStore`, sumarização persistida, recuperação de memórias nem esquema da API. Aplicar reduções apenas à cópia usada para montar a pergunta e manter as métricas existentes calculadas a partir do contexto final.
- **Rationale**: O limite controla o conteúdo enviado ao agente; não é uma política de retenção nem de consulta. O banco já oferece resumo, janela de oito mensagens e `MemoryMatch.score`.
- **Alternatives considered**: Reduzir resumo persistido ou limitar a consulta no store mudaria dados reutilizados em outras solicitações e confundiria o orçamento de prompt com retenção/recuperação.

## Fontes locais verificadas

- `src/context/tokens.ts`: estimador compartilhado `estimateTokens`.
- `src/services/chat-service.ts`: composição atual da pergunta, janela de oito mensagens, resumo, memórias e `contextBreakdown`.
- `src/agents/types.ts`: contrato comum `StrategyInput` consumido pelas estratégias.
- `src/agents/reflection.ts` e `src/agents/plan-and-execute.ts`: wrappers e subchamadas reutilizam a pergunta fornecida.
- `src/memory/memory-store.ts` e `src/store/sqlite-memory-store.ts`: score em `MemoryMatch` e recuperação ordenada por score decrescente com desempate determinístico.
- `src/agents/model.ts`: padrão de receber `NodeJS.ProcessEnv` como argumento e validar variáveis com Zod.
