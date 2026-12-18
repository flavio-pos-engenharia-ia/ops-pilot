# Quickstart: Validar Status de Provedores Externos

## Pré-requisitos

- Node.js 24 LTS.
- Dependências instaladas com base no lockfile do projeto.
- Nenhuma chave, variável `.env`, serviço externo ou acesso à rede é necessário para os testes.

## Validar o contrato da tool

Execute os testes focados com fake fetch:

```sh
node --import tsx --test src/agents/tools.test.ts
```

Resultados esperados:

- Provedor omitido consulta o fixture do GitHub; `cloudflare` consulta o fixture do Cloudflare.
- Sucesso retorna indicador e descrição em uma linha.
- Timeout, falha de rede, HTTP 5xx e payload inválido não propagam exceções da consulta.
- Falhas transitórias recebem no máximo uma nova tentativa; outras falhas não são repetidas.
- Os testes não fazem chamadas às páginas públicas.

## Validar tipos e suíte

```sh
npm run typecheck
npm test
```

Ambos devem passar antes de qualquer commit. Consulte
[`provider-status-tool.md`](./contracts/provider-status-tool.md) para os casos e resultados do
contrato e [`data-model.md`](./data-model.md) para os dados transitórios.
