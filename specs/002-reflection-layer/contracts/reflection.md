# Contrato da camada Reflection

## Decorator

`withReflection(strategy, opts)` recebe uma estratégia que implementa o contrato comum `ReasoningStrategy` e retorna uma estratégia decorada, com nome `reflect:<nome-base>`. O resultado mantém o formato existente de estratégia: `answer`, `trace` e `metrics`.

`opts.maxReflections` é inteiro não negativo e tem padrão `2`. Cada reflexão corresponde a um ciclo de avaliação do crítico após uma execução base; uma reprovação sempre provoca uma regeneração, inclusive no último ciclo permitido. `0` desativa a avaliação e retorna o resultado base.

## Avaliação

O crítico usa o modelo comum configurado para OpenRouter e saída estruturada equivalente a:

```text
{
  approved: boolean,
  feedback: string
}
```

A avaliação recebe solicitação, resposta e observações do trace base. Com `approved: true`, encerra sem nova tentativa. Com reprovação, a estratégia base é executada novamente com a solicitação original e o feedback no contexto. Se essa reprovação encerra o limite, retorna-se a resposta regenerada sem outra avaliação.

Erros de modelo, estratégia ou validação são propagados explicitamente.

## Trace e métricas

- O trace conserva, em ordem cronológica, os eventos das tentativas base e registra cada avaliação como `critique`, incluindo aprovação/reprovação e feedback.
- Os eventos são resequenciados para manter a sequência crescente, sem mudar os tipos nem os campos existentes.
- `llmCalls` soma as chamadas de todos os resultados base e uma chamada para cada avaliação crítica iniciada.
- `latencyMs` mede toda a execução decorada.

As estratégias base mantêm seus limites e comportamento atuais; cada nova execução recebe o mesmo `maxIterations` que a entrada original.
