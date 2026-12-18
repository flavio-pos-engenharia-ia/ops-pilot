# Contrato: Reflexão de Aprendizado

## Gatilho

Após uma resposta bem-sucedida do chat e o registro da resposta do assistente no histórico, o sistema inicia a reflexão em segundo plano. Ela avalia somente a mensagem mais recente recebida do usuário identificado. Não é iniciada quando a estratégia falha ou quando a execução chamou `forget_preference`.

## Entrada

- Texto: a mensagem atual do usuário, sem histórico de conversa ou resposta do assistente.
- Escopo de persistência: `userId` validado pelo limite HTTP; não é enviado como campo controlado pelo modelo.

## Saída estruturada

```json
{
  "hasLearning": true,
  "fact": "Prefere resumos de incidentes concisos."
}
```

- A saída contém `hasLearning` booleano e `fact` string.
- `hasLearning: true` requer `fact` não vazio, com no máximo um fato durável e explícito.
- `hasLearning: false` não causa escrita; o campo `fact` deve ser tratado como irrelevante e descartado.
- Uma saída inválida, incerta, pontual ou sensível não causa escrita.

## Efeito

- Para um fato aprovado, solicita `MemoryStore.remember(userId, fact)`.
- A implementação de memória existente permanece responsável por embedding, deduplicação e persistência.
- A reflexão e a gravação não bloqueiam nem modificam a resposta do chat.
- Falhas são tratadas explicitamente e registradas sem conteúdo da mensagem, do fato ou identificador de usuário.

## Limites

- No máximo uma reflexão por resposta concluída elegível e no máximo um fato por mensagem.
- Não há endpoint HTTP novo para a reflexão.
- O pedido de esquecimento não pode causar regravação da lembrança removida.
