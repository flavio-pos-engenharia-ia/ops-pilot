# Modelo de Dados: Orçamento por Seção de Contexto

O orçamento é aplicado apenas à representação enviada ao agente nesta solicitação. Não cria dados persistidos e não altera as mensagens originais, o resumo salvo ou as memórias armazenadas.

## Orçamento de contexto

Configuração imutável resolvida uma vez para a montagem de contexto.

| Campo | Tipo | Origem | Regra |
|---|---|---|---|
| `summary` | inteiro não negativo | `CONTEXT_BUDGET_SUMMARY`; default `200` | Orçamento informativo; a seção do resumo nunca é cortada nem omitida por excedê-lo. |
| `window` | inteiro não negativo | `CONTEXT_BUDGET_WINDOW`; default `1200` | Limite da seção renderizada do histórico recente. |
| `memories` | inteiro não negativo | `CONTEXT_BUDGET_MEMORIES`; default `300` | Limite da seção renderizada de memórias. |

Valores definidos precisam ser inteiros decimais não negativos. Chave ausente usa o default; chave presente mas vazia, não numérica, fracionária, negativa ou fora do intervalo seguro é inválida e deve causar erro explícito. Um orçamento zero é válido; para janela e memórias, omite a seção, enquanto o resumo permanece integral.

## Entrada do contexto

Dados já recuperados pelo serviço para uma única solicitação.

| Campo | Tipo | Regra |
|---|---|---|
| `instructions` | texto | Orientação fixa atual do chat; sempre preservada integralmente e fora dos orçamentos opcionais. Mensagens de sistema próprias das estratégias também permanecem inalteradas. |
| `summary` | texto ou nulo | Resumo da conversa; não persistido nem alterado pelo corte de prompt. |
| `history` | lista ordenada de mensagens | Mensagens históricas já carregadas pela janela atual de até oito itens, em ordem cronológica. O pedido atual não faz parte dessa lista. |
| `memories` | lista ordenada de `MemoryMatch` | Memórias recuperadas, cada uma com identificador, fato e score; a ordem inicial é a retornada pela recuperação. |
| `userMessage` | texto | Solicitação atual do usuário; sempre preservada integralmente e fora dos orçamentos opcionais. |

## Seção renderizada

Cada seção opcional contém seu rótulo e conteúdo formatado; rótulo e conteúdo contam para o próprio orçamento usando `estimateTokens` nas seções de janela e memórias. Seções vazias ou sem espaço para sua representação são omitidas, exceto o resumo, que nunca é omitido por orçamento. Os separadores entre seções não transferem orçamento entre elas.

| Seção | Conteúdo | Redução |
|---|---|---|
| Resumo | Rótulo e texto do resumo | Preserva o texto integral, mesmo se a estimativa exceder o orçamento; não altera o resumo persistido. |
| Janela | Rótulo e mensagens históricas com papel e conteúdo | Remove primeiro a mensagem mais antiga e preserva a ordem cronológica das restantes. |
| Memórias | Rótulo e fatos recuperados | Remove primeiro o menor score; em empate, usa a ordem de entrada para desempate e mantém a ordem relativa dos itens restantes. |

## Contexto construído

Resultado efêmero consumido pela estratégia selecionada.

| Campo | Tipo | Regra |
|---|---|---|
| `question` | texto | Concatenação ordenada: instruções, resumo integral, histórico mantido, memórias mantidas e solicitação atual. Instruções, resumo e solicitação permanecem integrais. |
| `contextBreakdown.instructions` | número | Estimativa das instruções preservadas. |
| `contextBreakdown.memories` | número | Estimativa das memórias efetivamente incluídas; zero se omitidas. |
| `contextBreakdown.history` | número | Estimativa do resumo e histórico efetivamente incluídos, preservando o campo público agregado já existente. |
| `contextBreakdown.userMessage` | número | Estimativa da solicitação atual integral. |

## Ciclo de vida

1. Resolver e validar os três orçamentos.
2. Renderizar as seções opcionais com os rótulos e formatos atuais.
3. Preservar integralmente o resumo; ajustar a janela e as memórias de forma isolada e determinística até cada seção caber.
4. Compor a pergunta com instruções e mensagem atual intactas.
5. Entregar a mesma pergunta à estratégia selecionada, sem mutar entrada ou armazenamento.
