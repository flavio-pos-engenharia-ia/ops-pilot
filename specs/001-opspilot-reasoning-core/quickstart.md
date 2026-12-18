# Quickstart: Núcleo de raciocínio do OpsPilot

## Pré-requisitos

- Node.js 24 e dependências do projeto instaladas.
- Modelo OpenRouter configurado e compatível com chamadas de ferramentas.

## Configuração

Defina `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` no ambiente, usando `.env.example` como referência. `npm run arena` carrega `.env` com o recurso nativo do Node.js e usa `data/opspilot.json`; não é necessário configurar MySQL para esta etapa. Não imprima nem inspecione o conteúdo de `.env`.

## Validar o seed

Valide e prepare o banco JSON local:

```sh
npm run seed
```

Resultado esperado: cinco serviços e seis alertas, distribuídos em três `firing` e três `resolved`. Reexecutar o comando preserva incidentes já registrados.

O seed MySQL continua disponível em `npm run seed:mysql`, exige `NODE_ENV=development` e uma `DATABASE_URL` de desenvolvimento. Não execute esse comando sem o banco configurado.

## Comparar estratégias

```sh
npm run arena -- --strategies react,plan-and-execute --max-iterations 8 "Liste os alertas em firing"
```

Resultado esperado: cada estratégia recebe a mesma solicitação e exibe resposta, eventos de trace, `llmCalls` e `latencyMs`. Plan-and-Execute executa no máximo oito passos. Estratégias são sequenciais e compartilham o mesmo arquivo JSON; mutações da primeira execução persistem e podem afetar as seguintes.

## Verificações locais

```sh
npm test
npm run typecheck
```

Os testes do adapter em memória, das tools, da formatação de trace, da configuração do modelo, das estratégias e do controller devem ser determinísticos e usar dependências controladas, sem depender de rede nem de MySQL.
