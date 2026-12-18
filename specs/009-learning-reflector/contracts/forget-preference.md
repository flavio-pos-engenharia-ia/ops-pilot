# Contrato: `forget_preference`

## Disponibilidade

A ferramenta fica disponível somente durante uma execução de chat associada a um usuário identificado. O agente deve usá-la apenas em resposta a um pedido explícito para esquecer uma preferência.

## Entrada

```json
{
  "memoryId": 42
}
```

- `memoryId`: inteiro positivo de uma lembrança mostrada no contexto de memória relevante.
- `userId` não é argumento da ferramenta; fica vinculado ao contexto validado da requisição.
- O agente não deve inventar IDs. Se não houver um único alvo claro, deve pedir esclarecimento sem chamar a ferramenta.

## Resultado

Sucesso:

```json
{
  "forgotten": true
}
```

Sem correspondência no escopo atual:

```json
{
  "forgotten": false
}
```

O resultado `false` não revela se o ID pertence a outro usuário. Erros de persistência são propagados como falha, não convertidos em sucesso.

## Garantias

- A remoção é restrita ao `userId` vinculado e ao `memoryId` fornecido.
- A ferramenta não lista nem expõe lembranças de outros usuários.
- Uma chamada da ferramenta impede que a mesma mensagem seja processada como novo aprendizado automático.
- Pedidos ambíguos ou sem correspondência não removem uma lembrança diferente.
