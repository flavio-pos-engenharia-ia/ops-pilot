# Contrato da arena CLI — Reflection

## Seleção

As estratégias refletidas são selecionadas explicitamente com `--strategies`:

```sh
npm run arena -- --strategies reflect:react "Quantos alertas críticos estão disparando"
npm run arena -- --strategies reflect:plan-and-execute "Investigue os alertas ativos"
```

`reflect:react` decora ReAct; `reflect:plan-and-execute` decora Plan-and-Execute. As seleções originais `react` e `plan-and-execute` continuam disponíveis. O padrão da arena permanece inalterado e não inclui automaticamente as estratégias refletidas.

## Saída

Cada versão refletida é identificada pelo nome selecionado e usa o formato comum da arena. O trace apresenta as tentativas base e eventos `critique` em ordem; as métricas incluem chamadas de LLM e latência agregadas de todo o fluxo.
