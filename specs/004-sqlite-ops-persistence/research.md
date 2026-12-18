# Research: Persistência Real de Operações

## Decisões

### 1. Usar `node:sqlite` com `DatabaseSync`

**Decision**: Usar o módulo nativo `node:sqlite` para o banco local, sem instalar um driver
SQLite de terceiros. O construtor recebe o caminho configurado ou `:memory:` nos testes e a
store fecha explicitamente statements e conexão no ciclo de vida apropriado.

**Rationale**: O runtime Node.js 24.21.0 do projeto carrega `DatabaseSync` e abre `:memory:`.
As APIs de `DatabaseSync` são síncronas e o volume inicial é pequeno, então cada chamada da
store deve executar apenas operações SQL curtas. A documentação da série Node 24 classifica
`node:sqlite` como Stability 1.2 (Release candidate), desde v24.15.0; essa evolução da API é
um risco conhecido e a versão Node 24 continua sendo o alvo explícito do projeto.

**Alternatives considered**:
- Driver SQLite externo: rejeitado porque a plataforma já fornece o módulo e não há requisito
  de API assíncrona.
- MySQL/Sequelize: rejeitado pela constituição atual e pelo requisito de SQLite local.
- JSON como store de runtime: rejeitado porque não oferece a persistência transacional pedida.

**Sources**:
- [Node.js v24.22.1 SQLite API](https://nodejs.org/download/release/v24.22.1/docs/api/sqlite.html)
- [Node.js SQLite API history and stability](https://nodejs.org/download/release/v24.22.1/docs/api/sqlite.html#sqlite)

### 2. Statements preparados e ciclo de conexão explícito

**Decision**: Preparar statements uma vez na store e executar operações com `.run()`, `.get()`
ou `.all()` e parâmetros vinculados. Nenhum valor de domínio entra em SQL por interpolação.
Fechar statements e `DatabaseSync` ao fechar a store.

**Rationale**: A API oficial expõe `database.prepare(sql)` e `StatementSync` com execução
síncrona. A documentação demonstra reuso do statement com parâmetros e fechamento explícito.
Isso atende ao requisito de prepared statements e evita que conteúdo externo altere a estrutura
das queries.

**Alternatives considered**:
- Montar SQL com concatenação: rejeitado pelo requisito de segurança.
- Recriar statements em cada chamada: rejeitado para manter o preparo no ciclo de vida da
  store e reduzir trabalho repetido.

**Sources**:
- [Node.js v24.22.1: `DatabaseSync#prepare`](https://nodejs.org/download/release/v24.22.1/docs/api/sqlite.html#databaseprepare)
- [Node.js v24.22.1: `StatementSync`](https://nodejs.org/download/release/v24.22.1/docs/api/sqlite.html#class-statementsync)

### 3. CHECKs explícitos mais NOT NULL

**Decision**: Restringir os campos fechados com `CHECK` para tier, severidade e status.
Acrescentar `NOT NULL` em cada um desses campos obrigatórios. Manter apenas
`incidents.resolved_at` e `incidents.summary` anuláveis.

**Rationale**: No SQLite, uma expressão `CHECK` que avalia como `NULL` não viola a restrição;
por isso, `CHECK (value IN (...))` sozinho não torna o campo obrigatório. `NOT NULL` precisa
ser declarado em separado. Testes devem validar tanto valores inválidos quanto valores nulos
nos campos obrigatórios, diretamente na store/banco.

**Alternatives considered**:
- Validar somente no Zod: rejeitado porque outros callers poderiam gravar diretamente e
  quebrar a integridade.
- Aceitar NULL em campos enumerados: rejeitado porque o domínio exige valores obrigatórios.

**Sources**:
- [SQLite CREATE TABLE: CHECK constraints](https://sqlite.org/lang_createtable.html#check_constraints)
- [SQLite CREATE TABLE: NOT NULL constraints](https://sqlite.org/lang_createtable.html#notnull_constraints)

### 4. Integridade referencial e runbooks

**Decision**: Ativar as foreign keys do SQLite e associar alertas/incidentes a serviços.
Usar slug como chave do runbook sem FK para `services`.

**Rationale**: A opção `enableForeignKeyConstraints` de `DatabaseSync` é recomendada e tem
default `true`. O requisito mantém exatamente cinco serviços, mas também requer runbook de
`auth`, que não é um dos serviços no fixture atual. Uma FK para `services` impediria esse
runbook, então a chave do runbook permanece autônoma até existir um serviço `auth` no domínio.

**Alternatives considered**:
- Inserir um sexto serviço `auth`: rejeitado porque a contagem exigida é cinco.
- Associar `auth` artificialmente a `api-gateway`: rejeitado por ocultar a identidade do
  runbook e criar relação de domínio não fornecida.

**Sources**:
- [Node.js v24.22.1: `DatabaseSync` options](https://nodejs.org/download/release/v24.22.1/docs/api/sqlite.html#new-databasesyncpath-options)
- [SQLite Foreign Key Support](https://sqlite.org/foreignkeys.html)

### 5. DDL idempotente e seed sem sobrescrita

**Decision**: Criar as tabelas com `CREATE TABLE IF NOT EXISTS`. Seedar registros com
statements preparados e chaves naturais únicas; ignorar somente conflitos dessas chaves.

**Rationale**: Recriar o runtime não deve falhar nem redefinir estado operacional. Restringir
o tratamento de conflito à chave única mantém erros de `CHECK`, `NOT NULL` e FK visíveis,
em vez de ocultar qualquer erro de inserção.

**Alternatives considered**:
- Limpar as tabelas e inserir tudo de novo: rejeitado porque apagaria incidentes operacionais.
- `INSERT OR IGNORE` sem alvo específico: rejeitado porque poderia mascarar violações de
  outras constraints.

**Sources**:
- [SQLite CREATE TABLE: `IF NOT EXISTS`](https://sqlite.org/lang_createtable.html)
- [SQLite UPSERT](https://sqlite.org/lang_upsert.html)

## Decisões de integração com o repositório

- O código existente não tem `OpsStore`; há um `IncidentStore` restrito a alertas e incidentes.
  O design adiciona um contrato `OpsStore` para as quatro entidades e atualiza consumidores.
- O runtime principal ainda usa `JsonIncidentStore`; `createMysqlRuntimeOpsTools` existe, mas
  não é usado pela composição principal. O runtime deve ser substituído por SQLite e o caminho
  MySQL/Sequelize removido se não houver outros consumidores.
- `data/opspilot.json` é lido pelo fixture em memória, mas o requisito ignora `data/`. Seu
  conteúdo precisa ser movido para `src/fixtures/` antes de ignorar o diretório inteiro.
- Os testes atuais usam dados de severidade de incidente como texto livre. A normalização dos
  aliases informados acontece antes da gravação; o banco guarda somente `sev1`–`sev4`.
- Não há runbooks no código atual. O seed inicial precisa fornecer registros mock identificados
  como fixture; não tratar texto de exemplo como procedimento aprovado de produção.
- O projeto atual usa `DATABASE_URL` somente no backend MySQL. A composição SQLite valida
  `OPSPILOT_DB` com Zod e atualiza `.env.example`; nenhuma variável de ambiente é lida de `.env`
  durante esta pesquisa.

## Riscos e pressupostos

- `DatabaseSync` bloqueia o event loop enquanto a query roda. O escopo é um processo local,
  poucos registros e statements curtos; se volume ou concorrência crescerem, reavaliar o driver.
- A documentação Node 24 identifica `node:sqlite` como release candidate. Manter testes em
  Node 24 no CI local e reavaliar esse status ao atualizar o runtime.
- Nenhum requisito de importação de dados reais do MySQL foi fornecido. O plano cobre o mock
  existente e a persistência futura, não migração de histórico de produção.
- Os valores válidos de tier e severidade são conhecidos; a classificação individual dos
  serviços no fixture não foi especificada. Fixtures devem usar tiers válidos sem tratar essa
  amostra como classificação operacional definitiva.
