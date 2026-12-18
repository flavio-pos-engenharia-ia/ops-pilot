# Contrato das ferramentas

Todas as entradas são validadas com Zod. Nesta etapa, as operações runtime usam services apoiados por `JsonIncidentStore` e `data/opspilot.json`; os testes usam `MemoryIncidentStore` inicializado do mesmo JSON. MySQL via Sequelize continua como persistência definitiva e seu adapter permanece disponível.

| Ferramenta | Entrada | Resultado |
| --- | --- | --- |
| `list_alerts` | `status`: `firing`, `resolved` ou `all` (padrão `firing`) | Lista de alertas com seus serviços |
| `open_incident` | `title`, `service` (slug existente), `severity` | Incidente criado em estado `open` |
| `resolve_incident` | `id`: identificador inteiro válido | Incidente atualizado para `resolved` |

Entradas vazias, status inválido, serviço desconhecido e IDs inexistentes resultam em erros explícitos. `all` lista alertas de ambos os status; o status persistido de cada alerta continua sendo `firing` ou `resolved`. A lista seed contém cinco serviços e seis alertas variados, com três alertas de cada status.
