# Data Model: Métricas de Uso de Contexto

Os dados abaixo são efêmeros e existem apenas durante uma execução de chat. Não há alteração de schema nem gravação em banco.

## Uso reportado por chamada

Representa os metadados de entrada fornecidos pelo resultado de uma chamada LangChain.

| Campo | Tipo | Regra |
|-------|------|-------|
| `inputTokens` | inteiro não negativo ou ausente | Derivado de `usage_metadata.input_tokens`; ausência ou valor inválido marca a chamada como sem uso real. |

## Agregação de uso do turno

Agrega apenas as chamadas síncronas que contribuíram para gerar ou revisar a resposta do chat.

| Campo | Tipo | Regra |
|-------|------|-------|
| `calls` | inteiro não negativo | Quantidade de chamadas ao modelo que contribuíram para a resposta. |
| `reportedCalls` | inteiro não negativo | Chamadas com `inputTokens` válido. |
| `promptTokens` | inteiro não negativo ou `null` | Soma de `inputTokens` se `reportedCalls === calls`; caso contrário, `null`. |

Revisões síncronas contam como chamadas contribuintes. Aprendizado em segundo plano após a resposta não conta. Uma resposta cujo total não possa ser completado não retorna um subtotal.

## Detalhamento estimado do contexto

Objeto sempre presente nas métricas da resposta.

| Campo | Tipo | Fonte | Regra |
|-------|------|-------|-------|
| `instructions` | inteiro não negativo | Orientação fixa de resposta concisa | Estimativa do fragmento formatado dessa fonte. |
| `memories` | inteiro não negativo | Memórias recuperadas e seu cabeçalho | Zero se nenhuma memória for incluída. |
| `history` | inteiro não negativo | Mensagens anteriores e seu cabeçalho | Zero se não houver histórico incluído. |
| `userMessage` | inteiro não negativo | Solicitação atual do usuário | Estimativa do fragmento formatado dessa fonte. |

Cada campo aplica `ceil(caracteres / 4)`. Os valores são estimativas independentes, não uma divisão exata do uso real.

## Métricas expostas pelo chat

`metrics` conserva os campos existentes e inclui:

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `llmCalls` | inteiro não negativo | Quantidade de chamadas já reportada pela estratégia. |
| `latencySeconds` | número | Latência já exposta pelo controller. |
| `historyMessages` | inteiro não negativo | Mensagens prévias incluídas no histórico. |
| `promptTokens` | inteiro não negativo ou `null` | Uso real agregado, ou indisponível. |
| `contextBreakdown` | objeto | Estimativas não negativas pelas quatro fontes. |

## Turno do roteiro de conversa longa

Um turno corresponde a uma requisição/resposta `/chat`. O roteiro mantém o `conversationId` retornado entre turnos para que o histórico cresça, e imprime a métrica daquela resposta; nunca reutiliza a métrica de uma resposta anterior.
