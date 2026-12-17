# DER — Banco de Dados Saúde em Linhas

## 1. Visão geral

Este documento descreve o modelo relacional informado para o banco de dados do Saúde em Linhas. O esquema contém cinco tabelas: `emocao`, `metricas_diarias`, `metricas_sal`, `recursos_apoio`, `registros` e `visitantes_dia`.

> **Atenção:** foram fornecidas chaves primárias, mas nenhuma chave estrangeira ou referência entre tabelas. Assim, o DER representa as entidades sem conectores de relacionamento. Isso não prova que não exista associação lógica na aplicação; significa apenas que ela não está declarada no esquema apresentado.

## 2. Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    REGISTROS {
        int id_relato PK
        text conteudo "NOT NULL"
        varchar_100 analise
        int nivel_urgencia
        date criado_em "NOT NULL"
        varchar_20 versao_politica
        char_64 token_exclusao_hash
    }

    EMOCAO {
        int id_emocao PK
        varchar_100 nome_emocao "NOT NULL"
        varchar_20 categoria
        varchar_10 nivel_risco
    }

    RECURSOS_APOIO {
        int id PK
        varchar_150 titulo
        varchar_100 categoria
        text gatilho
        text conteudo
        text musica_url
        text video_url
        varchar_120 openai_file_id
        vector_1536 embedding
        text origem
        text fonte
        text licenca
    }

    METRICAS_DIARIAS {
        date dia PK
        varchar_40 evento PK
        int total "NOT NULL"
    }

    METRICAS_SAL {
        date dia PK
        char_64 sal "NOT NULL"
    }

    VISITANTES_DIA {
        date dia PK
        char_64 hash PK
    }

    REGISTROS ||..o{ RECURSOS_APOIO : "consulta semântica RAG (1536d)"
    REGISTROS ||..o{ EMOCAO : "classifica / upsert (sem FK)"
    REGISTROS ||..o{ METRICAS_DIARIAS : "incrementa eventos diários"
    METRICAS_SAL ||..o{ VISITANTES_DIA : "sal HMAC-SHA256 do dia"
    VISITANTES_DIA ||..o{ METRICAS_DIARIAS : "conta visitante_unico"
```

## 3. Entidades e atributos

### `emocao`

| Chave | Atributo | Tipo | Nulidade |
|---|---|---|---|
| PK | `id_emocao` | `integer` | NOT NULL |
| — | `nome_emocao` | `varchar(100)` | NOT NULL |
| — | `categoria` | `varchar(20)` | NULL |
| — | `nivel_risco` | `varchar(10)` | NULL |

**Chave primária:** `id_emocao`.

### `metricas_diarias`

| Chave | Atributo | Tipo | Nulidade |
|---|---|---|---|
| PK | `dia` | `date` | NOT NULL |
| PK | `evento` | `varchar(40)` | NOT NULL |
| — | `total` | `integer` | NOT NULL |

**Chave primária:** `dia`, `evento`.

### `metricas_sal`

| Chave | Atributo | Tipo | Nulidade |
|---|---|---|---|
| PK | `dia` | `date` | NOT NULL |
| — | `sal` | `char(64)` | NOT NULL |

**Chave primária:** `dia`.

### `recursos_apoio`

| Chave | Atributo | Tipo | Nulidade |
|---|---|---|---|
| PK | `id` | `integer` | NOT NULL |
| — | `titulo` | `varchar(150)` | NULL |
| — | `categoria` | `varchar(100)` | NULL |
| — | `gatilho` | `text` | NULL |
| — | `conteudo` | `text` | NULL |
| — | `musica_url` | `text` | NULL |
| — | `video_url` | `text` | NULL |
| — | `openai_file_id` | `varchar(120)` | NULL |
| — | `embedding` | `vector(1536)` | NULL |
| — | `origem` | `text` | NULL |
| — | `fonte` | `text` | NULL |
| — | `licenca` | `text` | NULL |

**Chave primária:** `id`.

### `registros`

| Chave | Atributo | Tipo | Nulidade |
|---|---|---|---|
| PK | `id_relato` | `integer` | NOT NULL |
| — | `conteudo` | `text` | NOT NULL |
| — | `analise` | `varchar(100)` | NULL |
| — | `nivel_urgencia` | `integer` | NULL |
| — | `criado_em` | `date` | NOT NULL |
| — | `versao_politica` | `varchar(20)` | NULL |
| — | `token_exclusao_hash` | `char(64)` | NULL |

**Chave primária:** `id_relato`.

### `visitantes_dia`

| Chave | Atributo | Tipo | Nulidade |
|---|---|---|---|
| PK | `dia` | `date` | NOT NULL |
| PK | `hash` | `char(64)` | NOT NULL |

**Chave primária:** `dia`, `hash`.

## 4. Relacionamentos

Nenhum relacionamento referencial foi especificado. Portanto:

- Não há colunas identificadas como FK na estrutura recebida.
- Não é possível afirmar cardinalidades (1:1, 1:N ou N:N) com segurança.
- Não foram criadas constraints `FOREIGN KEY` no SQL.
- Associações feitas pela aplicação, por consultas ou por convenção de nomes não foram inferidas.

Para completar o DER com relacionamentos reais, é necessário informar quais colunas referenciam quais chaves primárias e a cardinalidade esperada.

## 5. Observações técnicas

1. `metricas_diarias` possui chave primária composta por (`dia`, `evento`).
2. `visitantes_dia` possui chave primária composta por (`dia`, `hash`).
3. `metricas_sal` possui `dia` como chave primária.
4. `recursos_apoio.embedding` utiliza `vector(1536)`, tipo disponibilizado pela extensão PostgreSQL `pgvector`.
5. Os campos `id_emocao`, `id` e `id_relato` foram mantidos como `integer`, sem `SERIAL`, `IDENTITY` ou sequência, pois a geração automática não foi informada.
6. Os campos `character(64)` foram preservados como `char(64)`, sem conversão para `varchar`.

## 6. Arquivos desta entrega

- `DER_saude_em_linhas.png` — diagrama em imagem.
- `DER_saude_em_linhas.svg` — diagrama vetorial.
- `DER_saude_em_linhas.drawio` — diagrama editável no diagrams.net.
- `schema_saude_em_linhas.sql` — DDL PostgreSQL.
- `documentacao_DER_saude_em_linhas.docx` — documentação em Word.

## 7. Limites do modelo

Este material reproduz a estrutura informada, não uma auditoria do banco em execução. Antes de aplicar o SQL em produção, confira o schema atual, sequences/identity, índices, constraints, políticas de exclusão e versão instalada do PostgreSQL/pgvector.