# Contrato da arena CLI

## Invocação

```sh
npm run arena -- --strategies react,plan-and-execute --max-iterations 8 "Liste os alertas em firing"
```

- A solicitação é um único argumento posicional.
- `--strategies` aceita uma ou mais estratégias, separadas por vírgula: `react` e `plan-and-execute`. O padrão é ambas.
- `--max-iterations` aceita inteiro positivo; o padrão é `8`. Plan-and-Execute nunca executa mais de oito passos, mesmo que o limite informado seja maior.
- Estratégias rodam sequencialmente na ordem selecionada (padrão: `react`, depois `plan-and-execute`) sobre o mesmo `data/opspilot.json`. Incidentes abertos ou resolvidos persistem e são visíveis às seguintes; a arena não reseta nem isola o estado entre execuções.
- Argumentos inválidos ou nomes de estratégia desconhecidos produzem mensagem de erro no `stderr` e código de saída não zero.

## Saída

Para cada estratégia, apresentar nome, resposta, trace formatado e métricas (`llmCalls`, `latencyMs`). A formatação é determinística para a mesma sequência de eventos.
