# Data Model: Memória Semântica por Usuário

## Memory

Representa um fato lembrado por um usuário.

| Campo | Tipo | Restrições |
|---|---|---|
| `id` | integer | Chave primária, autoincremental |
| `user_id` | string | Obrigatório; define o proprietário da lembrança |
| `fact` | string | Obrigatório; texto não vazio após trim |
| `embedding` | BLOB | Obrigatório; 384 valores Float32 normalizados, serializados em little-endian |
| `created_at` | string | Obrigatório; data/hora ISO 8601 atribuída pelo sistema |

Relacionamentos e índices:

- Cada lembrança pertence a exatamente um `user_id`.
- Não há chave estrangeira para uma tabela `users`: esta feature não cria nem gerencia contas de usuário.
- Um índice por `user_id` restringe as consultas e comparações de deduplicação às lembranças do proprietário.
- Todas as operações de leitura e exclusão incluem `user_id`; não se retorna informação sobre lembranças de outros usuários.

## Embedding

- Um embedding representa um texto de fato ou consulta na mesma dimensão vetorial.
- O pipeline usa mean pooling e normalização L2; o vetor precisa ter 384 valores finitos e tamanho binário compatível com 384 Float32.
- O armazenamento usa 1536 bytes por vetor (384 × 4 bytes); a conversão de/para BLOB explicita little-endian.
- O produto escalar entre vetores normalizados é a pontuação usada para ordenação e limiares.
- O modelo trunca entradas com mais de 256 subwords por padrão; esse limite e o suporte documentado em inglês são riscos conhecidos da escolha do modelo.

## Contrato de operações de memória

O contrato interno `MemoryStore` em `src/memory/memory-store.ts` expõe:

- `remember(userId, fact)`: cria uma lembrança se nenhum fato do mesmo usuário tiver produto escalar `> 0.92`; indica se uma nova linha foi criada.
- `recall(userId, query)`: retorna até três lembranças com produto escalar `>= 0.3`, em ordem decrescente; empates seguem `created_at` e depois `id`, ascendentes.
- `forget(userId, memoryId)`: remove somente a lembrança cujo ID e `user_id` correspondem; retorna `false` tanto para ID inexistente quanto para ID de outro usuário.

As operações geram embedding a partir do texto recebido. Falhas de embedding ou persistência são erros explícitos; não equivalem a resultado vazio nem sucesso.

## Chat request e contexto

- `userId` é obrigatório em `POST /chat`; seu valor delimita recall e não é obtido de uma conta administrada por esta feature.
- Antes da execução da estratégia, o serviço consulta até três lembranças com a mensagem atual. Os fatos são acrescentados ao prompt sem IDs, embeddings ou fatos de outros usuários.
- Se não houver correspondências, o prompt mantém seu comportamento atual, sem uma seção de memória.
- Uma falha de recall interrompe a solicitação com erro HTTP explícito; a estratégia não é chamada.
- O chat apenas lê lembranças. Não infere nem grava fatos automaticamente; registro e esquecimento são operações internas do módulo.

## Persistência e concorrência

- A tabela `memories` é criada idempotentemente no mesmo arquivo SQLite configurado por `OPSPILOT_DB`.
- A deduplicação verifica o usuário e insere dentro de uma transação de escrita, para que chamadas concorrentes não criem cópias por disputa entre consulta e inserção.
- Esquecer uma lembrança remove a linha e seu BLOB; a ação é permanente nesta feature.
- Lembranças não expiram automaticamente e permanecem disponíveis após reinicializações.
