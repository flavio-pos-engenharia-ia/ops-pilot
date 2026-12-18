# Research: Refletor de Aprendizado Durável

**Date**: 2026-12-11  
**Feature**: [spec.md](./spec.md)

## 1. Saída estruturada para classificar aprendizado

**Decision**: Reutilizar `ChatOpenAI.withStructuredOutput` com um schema Zod contendo `hasLearning` e `fact`. Validar novamente o resultado antes de qualquer escrita. `hasLearning: false` não grava; `hasLearning: true` só grava com um fato não vazio e que passe pelas verificações de segurança.

**Rationale**: O projeto já usa esse padrão com schemas Zod em `src/agents/reflection.ts` e `src/agents/plan-and-execute.ts`. `src/agents/model.ts` configura o modelo para o provedor OpenRouter, e as dependências instaladas tipam a chamada de saída estruturada. A reutilização evita uma dependência ou parser JSON paralelo.

**Alternatives considered**:
- Interpretar JSON livre da resposta do modelo: rejeitado por adicionar parsing e validação duplicados.
- Usar uma segunda API ou modelo: rejeitado por ampliar integrações e configuração sem necessidade demonstrada.

## 2. Persistência de fatos aprendidos

**Decision**: Chamar `MemoryStore.remember(userId, fact)` somente após uma saída válida e elegível. Reutilizar `SqliteMemoryStore`, que já calcula embeddings, aplica deduplicação e delimita cada operação por usuário.

**Rationale**: O contrato atual em `src/memory/memory-store.ts` já oferece `remember`, `recall` e `forget`; a implementação SQLite em `src/store/sqlite-memory-store.ts` já persiste fatos e restringe leitura e remoção pelo `userId`. A feature não precisa de uma nova tabela ou de armazenar o resultado de reflexão separadamente.

**Alternatives considered**:
- Criar tabela para candidatos ou estado de reflexão: rejeitado porque o candidato é transitório e o fato persistido já é representado por `memories`.
- Gravar o histórico completo ou uma resposta do assistente como lembrança: rejeitado porque a especificação limita a origem à mensagem mais recente do usuário.

## 3. Trabalho assíncrono após o chat

**Decision**: Depois que a estratégia produz a resposta e o histórico registra a mensagem do assistente, iniciar a reflexão e o `remember` sem aguardar sua conclusão. Anexar um tratamento explícito de rejeição e registrar apenas um nome/tipo de erro, sem conteúdo da mensagem, do fato ou do usuário.

**Rationale**: `ChatService.execute` já concentra o ciclo de chat e retorna a resposta depois de persistir o histórico. O serviço de aprendizado pode ser injetado para manter a lógica testável e não misturar falhas secundárias com o resultado principal. O projeto usa `console.error` para falhas de borda e não possui logger compartilhado.

**Alternatives considered**:
- Aguardar o modelo e a gravação antes de retornar: rejeitado porque viola o requisito de não atrasar a resposta.
- Ignorar a rejeição da Promise: rejeitado por risco de falha silenciosa ou rejeição não tratada.
- Adicionar fila persistente: rejeitado nesta entrega; não é necessário para cumprir a independência da resposta e acrescentaria infraestrutura.

## 4. Ferramenta de esquecimento e identidade

**Decision**: Construir a ferramenta `forget_preference` para cada execução de chat, fechando sobre o `userId` já validado. A ferramenta recebe somente o ID de uma lembrança recuperada e visível no contexto do agente; nunca recebe um `userId` escolhido pelo modelo. Ela chama `MemoryStore.forget` e converte `false` em um resultado genérico de não encontrado.

**Rationale**: `createStrategyRegistry` cria estratégias e suas ferramentas uma vez, enquanto `userId` pertence a cada chamada de `ChatService`. Uma ferramenta estática com `userId` como argumento permitiria ao modelo escolher o escopo. O contexto opcional de ferramentas por execução permite fornecer a ferramenta tanto a React quanto a Plan-and-Execute, mantendo as ferramentas fixas da arena.

**Alternatives considered**:
- Receber `userId` no schema da ferramenta: rejeitado por permitir que o modelo altere o escopo de propriedade.
- Expor uma nova rota HTTP: rejeitado porque o usuário pediu uma ação conversacional e as operações de memória já são internas.
- Fazer a ferramenta inferir um ID a partir de texto livre: rejeitado por tornar ambígua a escolha do alvo; o agente recebe IDs e fatos recuperados e deve pedir esclarecimento quando não houver um único alvo claro.

## 5. Proteção contra regravação de pedidos de esquecimento

**Decision**: Instruir o classificador estruturado a não tratar pedidos de esquecimento como fatos; se a execução chamar `forget_preference`, não iniciar reflexão automática para essa mensagem.

**Rationale**: O texto de um pedido de remoção pode repetir literalmente a preferência removida. A saída `hasLearning: false` cobre pedidos que não acionam a ferramenta; a detecção da chamada da ferramenta oferece uma barreira determinística quando uma lembrança foi removida.

**Alternatives considered**:
- Confiar somente na deduplicação: rejeitado porque uma lembrança removida já não estaria presente para deduplicação.
- Armazenar uma lista permanente de supressão: rejeitado por adicionar estado e retenção fora do escopo.

## 6. Tratamento de conteúdo sensível

**Decision**: Usar instruções explícitas no classificador para excluir segredos, credenciais, dados pessoais sensíveis e conteúdo incerto; aplicar uma triagem local conservadora para padrões reconhecíveis de credenciais antes de persistir e descartar candidatos suspeitos. Nunca registrar texto bruto em logs.

**Rationale**: A especificação exige que esses conteúdos não sejam armazenados. A validação de estrutura não prova que o conteúdo é seguro; por isso, a decisão do modelo não é a única barreira. O modelo já é usado para responder ao chat; a reflexão reutiliza o provedor existente, sem enviar o conteúdo a um novo serviço.

**Alternatives considered**:
- Aceitar qualquer fato produzido quando `hasLearning` for `true`: rejeitado por não oferecer controle de segurança independente.
- Alegar detecção perfeita de qualquer segredo em linguagem natural: rejeitado porque não existe uma regra determinística geral para todos os segredos; a política deve falhar de forma conservadora quando houver sinal de risco.

**Risco conhecido**: A classificação semântica de durabilidade e sensibilidade não é uma garantia matemática para texto arbitrário. A implementação deve preferir não gravar quando houver dúvida, cobrir padrões de credenciais comuns com testes e evitar afirmar que um detector local reconhece toda categoria possível de segredo.
