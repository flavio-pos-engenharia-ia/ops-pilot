# Quickstart: Refletor de Aprendizado Durável

## Pré-requisitos

- Node.js 24 e dependências instaladas pelo projeto.
- Testes determinísticos usam modelos e stores fake; não exigem credenciais OpenRouter nem acesso externo.
- Não use segredos reais nos cenários de teste.

## Validar a feature

Execute os testes focados:

```sh
node --import tsx --test \
  src/memory/learning-reflector.test.ts \
  src/agents/memory-tools.test.ts \
  src/agents/react.test.ts \
  src/agents/plan-and-execute.test.ts \
  src/agents/reflection.test.ts \
  src/services/chat-service.test.ts \
  src/services/chat-service.persistence.test.ts \
  src/http/server.test.ts
```

Em seguida execute os gates do projeto:

```sh
npm run typecheck
npm test
```

## Cenários esperados

1. Uma mensagem com preferência durável produz uma decisão estruturada válida e agenda `remember` somente para o `userId` correto, usando apenas a mensagem atual.
2. O teste mantém a reflexão pendente e confirma que a resposta do chat já foi retornada; depois resolve a reflexão e verifica a gravação.
3. Pedidos pontuais, mensagens sem fato claro, pedidos de esquecimento e casos com credenciais ou conteúdo sensível não geram uma nova lembrança.
4. Uma falha da reflexão ou de `remember` não altera a resposta concluída e fica observável sem registrar conteúdo sensível.
5. O contexto mostra cada fato recuperado junto ao seu `memoryId`; a ferramenta retorna `false` para IDs não visíveis e propaga falhas de persistência.
6. O agente esquece somente o `memoryId` apresentado no contexto do usuário atual; a identidade é vinculada no servidor e não pode ser fornecida pelo modelo.
7. React e Plan-and-Execute recebem a ferramenta vinculada à requisição; `withReflection` a mantém nas tentativas e execuções sem contexto preservam suas ferramentas originais.
8. Uma chamada de `forget_preference` impede que a mesma mensagem volte a gravar a preferência; uma recuperação posterior não inclui a lembrança removida.

Os contratos de saída e de ferramenta estão em [contracts/learning-reflector.md](./contracts/learning-reflector.md) e [contracts/forget-preference.md](./contracts/forget-preference.md). O modelo de dados persistente continua sendo o de [data-model.md](./data-model.md).
