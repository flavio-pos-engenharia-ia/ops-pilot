# Data Model: Refletor de Aprendizado Durável

## Entidades

### LearningDecision (transitória)

Representa a decisão estruturada sobre a mensagem mais recente do usuário. Não é persistida.

| Campo | Tipo | Regras |
|---|---|---|
| `hasLearning` | boolean | `true` somente quando há um fato durável, explícito, útil e seguro para retenção. |
| `fact` | string | Quando `hasLearning` é `true`, deve ser não vazio após trim e conter no máximo um fato. Quando `false`, não é persistido. |

**Origem**: apenas a mensagem atual do usuário; não incluir histórico ou resposta do assistente.  
**Transições**: avaliar → rejeitar sem escrita, ou validar → solicitar `remember(userId, fact)`.

### Memory (persistente existente)

Representa o fato lembrado, reutilizando a entidade definida em [008-semantic-memory/data-model.md](../008-semantic-memory/data-model.md).

| Campo | Tipo | Regras relevantes para esta feature |
|---|---|---|
| `id` | inteiro positivo | Identifica a lembrança e pode ser usado pelo agente para solicitar esquecimento quando aparece no contexto recuperado. |
| `user_id` | string não vazia | Sempre deriva do `userId` validado da requisição; nunca é escolhido pelo modelo. |
| `fact` | string não vazia | Recebe o único fato aceito pela decisão; não deve conter segredo, credencial ou dado pessoal sensível. |
| `embedding` | BLOB | Gerado pelo mecanismo de memória existente; sem mudança de formato. |
| `created_at` | data/hora | Criado pelo mecanismo de memória existente; sem mudança de formato. |

### ForgetPreferenceCall (transitória)

Representa uma chamada conversacional de esquecimento. Não é persistida.

| Campo | Tipo | Regras |
|---|---|---|
| `memoryId` | inteiro positivo | Deve identificar uma lembrança apresentada no contexto relevante ao agente. |
| `userId` | string | Escopo capturado da requisição pelo serviço; não faz parte dos argumentos controlados pelo modelo. |
| `forgotten` | boolean | `true` quando a lembrança do usuário atual foi removida; `false` para ID ausente ou sem correspondência no escopo. |

## Relacionamentos e limites

- Um usuário pode possuir várias lembranças; cada lembrança tem exatamente um proprietário.
- Uma decisão aceita pode originar zero ou uma chamada de `remember` para o usuário da requisição.
- Uma chamada de esquecimento pode remover somente a lembrança cujo `id` e `user_id` correspondem à requisição.
- Nenhuma nova tabela ou coluna é necessária. Falhas e decisões negativas não geram registros de aprendizado.

## Regras de validação e segurança

- Validar a resposta estruturada antes de usar `fact`; ausência, formato inválido ou fato vazio resulta em nenhuma gravação.
- Aplicar a política conservadora de conteúdo sensível descrita em [research.md](./research.md) antes de chamar `remember`.
- Não persistir pedidos pontuais, dados temporários, segredos, credenciais ou dados pessoais sensíveis.
- Não incluir `userId` no schema de entrada da ferramenta `forget_preference`.
- Não registrar o texto original da mensagem nem o fato candidato em logs.
