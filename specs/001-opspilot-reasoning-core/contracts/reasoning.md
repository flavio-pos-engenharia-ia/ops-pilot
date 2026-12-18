# Contrato de raciocínio

## Entrada

Uma estratégia recebe uma solicitação textual e `maxIterations`, inteiro positivo. A arena passa a mesma solicitação e o mesmo limite a cada estratégia selecionada.

`maxIterations` limita os ciclos de controle, não a contagem total de chamadas ao modelo: no ReAct, um ciclo é uma decisão do modelo; no Plan-and-Execute, é a execução de um passo seguida de replanejamento. A chamada inicial do planner é preparação e não consome um ciclo. Plan-and-Execute permite no máximo `min(maxIterations, 8)` ciclos de execução. `llmCalls` conta todas as chamadas iniciadas, incluindo planner, executor e replanner; por isso pode exceder `maxIterations`.

## Resultado

Cada estratégia expõe um nome estável e `run(input)`, que resolve para:

```text
{
  answer: string,
  trace: TraceEvent[],
  metrics: {
    llmCalls: number,
    latencyMs: number
  }
}
```

`llmCalls` conta cada chamada iniciada pelo modelo, incluindo planejamento e replanejamento; chamadas de ferramentas não contam. `latencyMs` mede a execução completa.

Se o limite for atingido antes de uma resposta natural do modelo, a estratégia retorna uma resposta explícita indicando o encerramento pelo limite e registra o evento `answer`; não encerra silenciosamente.

## Eventos de trace

O campo `type` discrimina os seguintes eventos:

| Tipo | Conteúdo |
| --- | --- |
| `thought` | Resumo operacional breve e voltado ao usuário; não incluir raciocínio interno bruto |
| `action` | Nome da ferramenta e argumentos enviados |
| `observation` | Resultado da ferramenta |
| `plan` | Passos planejados ou atualizados |
| `critique` | Resumo da revisão do plano |
| `answer` | Resposta final |

Eventos usam sequência crescente e refletem a ordem da execução. Somente os tipos aplicáveis a cada estratégia são emitidos.

## Estratégias

- **ReAct**: agente preconstruído com ferramentas; termina ao produzir resposta ou atingir `maxIterations`.
- **Plan-and-Execute**: o estado mantém `input`, `plan` como JSON de passos restantes, `done` como pares `[passo, resultado]` e `answer`. O executor usa tools para concluir somente o próximo passo e o adiciona a `done`. Após cada passo, o replanner escolhe `adjust`, `continue` ou `finish`. A execução termina quando recebe `finish` ou atinge `min(maxIterations, 8)` passos.
- Erros de modelo, ferramentas e domínio devem ser explícitos; a camada CLI os apresenta sem expor credenciais.
