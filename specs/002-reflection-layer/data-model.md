# Data Model: Camada Reflection

Reflection não adiciona dados persistidos. Os elementos a seguir existem apenas durante uma execução do decorator e no resultado retornado à arena.

## ReflectionOptions

Opções passadas ao decorator.

| Campo | Tipo | Regra |
| --- | --- | --- |
| `maxReflections` | inteiro não negativo | Número máximo de ciclos de avaliação/regeneração; padrão `2`; `0` executa apenas a estratégia base |
| `modelFactory` | factory do modelo de chat | Opcional; runtime usa `createModel`, testes podem injetar modelo controlado |

`modelFactory` é um ponto de injeção para manter o crítico determinístico nos testes. Não altera o modelo selecionado nem sua configuração em runtime.

## CritiqueResult

Resultado estruturado de cada avaliação, validado com Zod.

| Campo | Tipo | Significado |
| --- | --- | --- |
| `approved` | booleano | Indica se a resposta está apoiada pelas observações disponíveis |
| `feedback` | string | Orientação para a próxima execução quando a resposta é reprovada |

O crítico recebe a solicitação original, a resposta atual e as observações (`observation.result`) do trace da execução atual.

## Tentativa refletida

Uma tentativa contém o resultado de uma execução da estratégia base e, quando `maxReflections > 0`, a avaliação correspondente. Cada reprovação acrescenta o feedback à solicitação original e provoca uma nova execução, inclusive a reprovação do último ciclo permitido; o resultado dessa última execução é retornado sem avaliação adicional. O campo `maxIterations` é preservado em todas as execuções base.

Estados e transições:

```text
Executar estratégia base
  ├── maxReflections = 0 ──> Retornar resultado base
  └── Avaliar resposta
        ├── approved ──> Retornar resposta avaliada
        └── rejected ──> Executar base com feedback
                           ├── limite atingido ──> Retornar resultado regenerado
                           └── há reflexões restantes ──> Avaliar novo resultado
```

Erros da estratégia base, do modelo ou da validação estruturada encerram a execução por rejeição explícita, sem resultado parcial com aparência de sucesso.

## Resultado refletido

Mantém a forma existente de `StrategyResult`:

- `answer`: resposta aprovada ou, ao atingir o limite, resposta da última tentativa.
- `trace`: eventos base e `critique` intercalados cronologicamente, com `sequence` crescente; eventos de tentativas anteriores permanecem no histórico.
- `metrics.llmCalls`: soma das chamadas reportadas por cada execução base mais uma chamada por avaliação crítica iniciada.
- `metrics.latencyMs`: duração total do decorator, incluindo execuções base e avaliações.
