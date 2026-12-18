# Contract: `check_provider_status`

## Propósito e uso

Consulta a página pública do GitHub ou Cloudflare quando houver suspeita de um problema
externo, dúvida entre falha local e do provedor ou uma dependência indisponível. A tool é
observacional: não altera incidentes nem determina por si só a causa de uma falha local.

## Entrada

| Campo | Tipo | Padrão | Descrição |
|---|---|---|---|
| `provider` | enum `github` \| `cloudflare` | `github` | Provedor cuja página pública será consultada. |

## Fontes

| Provedor | URL pública |
|---|---|
| `github` | `https://www.githubstatus.com/api/v2/status.json` |
| `cloudflare` | `https://www.cloudflarestatus.com/api/v2/status.json` |

As fontes não requerem chave de acesso.

## Resposta

- **Sucesso**: uma única linha contendo o indicador e a descrição do status.
- **Falha terminal**: string legível como resultado da tool, sem propagar exceção de rede,
  timeout, status HTTP não aceito, JSON inválido ou schema inválido.

O payload externo aceito segue `{ status: { indicator: string, description: string } }`.
Somente `indicator` e `description` são expostos ao agente; outros campos da página não fazem
parte do resultado desta tool.

## Resiliência

- Cada tentativa tem timeout de cinco segundos.
- Timeout, falha de rede e HTTP 5xx permitem uma única nova tentativa; total máximo: duas
  tentativas.
- HTTP malsucedido que não seja 5xx e resposta que não passe a validação não são repetidos.
- Se a tentativa final falhar, a resposta é uma mensagem legível em vez de uma exceção.

## Testes do contrato

Os testes injetam uma função fake compatível com `fetch` e não acessam a rede. Devem verificar
provedor padrão e explícito, resposta compacta, timeout, resposta inválida, retry limitado para
rede/5xx e retorno legível nas falhas finais.
