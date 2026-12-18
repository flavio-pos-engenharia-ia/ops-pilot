# Modelo de dados: Núcleo de raciocínio do OpsPilot

## Persistência e adapters

- MySQL via Sequelize permanece como armazenamento definitivo do projeto.
- Nesta etapa, `JsonIncidentStore` é o store usado pelo runtime temporário e persiste em `data/opspilot.json`.
- `createSeededMemoryStore` cria um store isolado para testes a partir do mesmo arquivo JSON, sem sincronização ou I/O de rede durante as operações.
- `SequelizeIncidentStore` e o seed MySQL protegido são mantidos para a integração definitiva.
- Models persistentes não contêm regras de negócio. Services aplicam validação e transições e são chamados pelas tools.
- O seed identifica seus próprios fixtures por chaves estáveis, executa em transação e não apaga registros não relacionados.

## Entidades persistentes

### Service

Representa um serviço monitorado.

| Campo | Tipo/Regra |
| --- | --- |
| `id` | Identificador inteiro gerado pelo banco |
| `slug` | Texto não vazio, único e estável para referências de tools/seed |
| `name` | Nome de exibição não vazio |

Relações: um serviço possui vários alertas e incidentes.

### Alert

Representa um alerta de produção de um serviço.

| Campo | Tipo/Regra |
| --- | --- |
| `id` | Identificador inteiro gerado pelo banco |
| `serviceId` | Chave estrangeira para `Service` |
| `seedKey` | Chave estável e única para os seis fixtures do seed |
| `status` | `firing` ou `resolved` |
| `severity` | Texto não vazio; conjunto de valores não foi restringido pelo requisito |
| `title` | Texto não vazio que descreve o alerta |

O seed cria seis alertas variados, três `firing` e três `resolved`. `list_alerts` filtra pelo status solicitado.

### Incident

Representa uma ocorrência aberta por uma tool.

| Campo | Tipo/Regra |
| --- | --- |
| `id` | Identificador inteiro gerado pelo banco |
| `serviceId` | Chave estrangeira para `Service` existente |
| `title` | Texto não vazio |
| `severity` | Texto não vazio |
| `status` | `open` ou `resolved` |
| `createdAt` | Data/hora de criação |
| `resolvedAt` | Data/hora da resolução ou nulo |

Transição: `open` → `resolved`. Tentativas de operar sobre um ID inexistente geram erro de domínio.

## Contratos em memória

### IncidentStore

O contrato de persistência usado pelo service expõe operações para:

- listar alertas por status;
- consultar serviço por slug;
- abrir incidente;
- resolver incidente por ID.

`JsonIncidentStore` executa essas operações nesta etapa e serializa mutações no arquivo para evitar atualizações concorrentes perdidas. `MemoryIncidentStore` implementa o mesmo contrato para testes determinísticos. `SequelizeIncidentStore` mantém a implementação do contrato para o banco definitivo.

### TraceEvent

União discriminada por `type`: `thought`, `action`, `observation`, `plan`, `critique` ou `answer`. Cada evento recebe sequência crescente. `action` inclui nome da ferramenta e argumentos; `observation` contém o resultado correspondente.

### StrategyResult e métricas

- `answer`: resposta final validada como texto.
- `trace`: eventos ordenados da execução.
- `metrics.llmCalls`: quantidade de chamadas a modelos iniciadas.
- `metrics.latencyMs`: duração total em milissegundos, medida por relógio monotônico.

Esses dados são retornados à arena e não persistidos no JSON nem no MySQL nesta feature.

## Estado da arena

Estratégias selecionadas são executadas sequencialmente na ordem informada e usam o mesmo `JsonIncidentStore`. Incidentes abertos ou resolvidos por uma estratégia continuam em `data/opspilot.json` e podem afetar as seguintes; testes usam instâncias independentes de `MemoryIncidentStore`.
