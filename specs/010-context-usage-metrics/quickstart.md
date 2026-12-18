# Quickstart: Validação de Métricas de Uso de Contexto

## Pré-requisitos

- Node.js 24 e dependências do projeto instaladas.
- Credenciais/modelo configurados conforme `.env.example`; não imprima nem compartilhe o conteúdo de `.env`.
- Para os testes automatizados, não é necessário acesso ao provedor.

## Validação automatizada

```sh
npm test
npm run typecheck
```

Os testes devem cobrir:

- Estimativa de texto vazio, texto com comprimento divisível por quatro e comprimento restante.
- Uso real somado em múltiplas chamadas, ausência parcial de uso e ausência total.
- Estimativas distintas de instruções, memórias, histórico e mensagem do usuário, incluindo fontes vazias.
- Contrato HTTP serializando `promptTokens` numérico ou `null` e `contextBreakdown`.
- Ferramenta de conversa longa imprimindo a contagem própria de cada turno, usando um servidor HTTP local simulado.

## Validação manual com o serviço

1. Inicie o serviço:

   ```sh
   npm run dev
   ```

2. Em outro terminal, execute cinco turnos:

   ```sh
   ./conversa-longa.sh 5
   ```

   Para apontar para outra instância, defina `OPSPILOT_BASE_URL`, por exemplo:

   ```sh
   OPSPILOT_BASE_URL=http://localhost:3000 ./conversa-longa.sh 5
   ```

3. Confirme que cada linha identifica o turno e apresenta o `promptTokens` dessa resposta. Se algum uso real estiver ausente, o roteiro deve imprimir `indisponível`, sem reutilizar o último valor nem exibir uma estimativa como valor real.

## Resultado esperado

- `/chat` mantém as métricas existentes e inclui `promptTokens` e `contextBreakdown`.
- `promptTokens` corresponde ao uso real agregado ou é `null` se qualquer chamada contribuinte não reportar uso.
- O detalhamento apresenta quatro fontes independentes e valores estimados.
- O roteiro conserva o mesmo `conversationId` em todos os turnos e informa cada contagem separadamente.
