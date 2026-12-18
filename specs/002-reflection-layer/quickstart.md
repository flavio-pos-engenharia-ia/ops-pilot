# Quickstart: Camada Reflection

## Pré-requisitos

- Node.js 24 e dependências do projeto instaladas.
- Para execução real da arena, configuração OpenRouter disponível pelo carregamento nativo de ambiente já usado pelo comando `npm run arena`.
- Testes determinísticos não exigem credenciais, rede ou banco.

## Validar

Execute os testes e o typecheck:

```sh
npm test
npm run typecheck
```

Os testes de Reflection devem verificar aprovação, reprovação com feedback no contexto, término no limite, eventos `critique` em sequência, agregação de chamadas e latência total com doubles, sem acessar a rede.

## Executar na arena

Selecione uma estratégia refletida explicitamente:

```sh
npm run arena -- --strategies reflect:react "Quantos alertas críticos estão disparando"
npm run arena -- --strategies reflect:plan-and-execute "Investigue os alertas ativos"
```

A resposta, trace e métricas devem seguir o formato comum da arena. O trace inclui as avaliações críticas; as métricas incluem todas as execuções base e chamadas do crítico. Consulte [contrato Reflection](./contracts/reflection.md) e [contrato da arena](./contracts/arena-cli.md).
