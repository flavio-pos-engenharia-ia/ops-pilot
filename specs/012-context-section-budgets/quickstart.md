# Validação: Orçamento por Seção de Contexto

Este guia valida a política de corte sem chamadas a modelos ou serviços externos. As integrações usam estratégias fake e armazenamento isolado.

## Pré-requisitos

- Node.js 24.
- Dependências do projeto instaladas com `npm install`.
- Não é necessário configurar nem ler `.env`; os testes fornecem ambiente controlado.

## Cenários de validação

1. Executar os testes unitários do builder:

   ```sh
   node --import tsx --test src/context/context-builder.test.ts
   ```

   **Esperado**: defaults e overrides válidos são aceitos; valores inválidos falham; orçamento zero omite histórico ou memórias; instruções, mensagem atual e resumo permanecem intactos mesmo se o resumo exceder seu orçamento; histórico descarta primeiro mensagens antigas e memórias descartam primeiro scores baixos; as seções aparecem na ordem system, summary, history, memories e mensagem atual.

2. Executar os testes de integração da montagem do chat:

   ```sh
   node --import tsx --test src/services/chat-service.test.ts
   ```

   **Esperado**: a pergunta passada para estratégias diferentes contém o mesmo contexto limitado; o resumo e as mensagens persistidas permanecem sem cortes; `contextBreakdown` estima o conteúdo efetivamente enviado.

3. Executar o typecheck:

   ```sh
   npm run typecheck
   ```

   **Esperado**: nenhuma falha de tipos.

4. Executar a suíte completa:

   ```sh
   npm test
   ```

   **Esperado**: testes existentes e novos passam sem acesso a provedores externos.
