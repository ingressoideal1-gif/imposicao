# Arquivos de arte após mudanças de modelos

> **Implementado em 11/12/2026** · [Guia do módulo](09-Ponte-Corel-TraceDraw/README.md) · [Índice](README.md)
> O [encerramento da entrega](09-Ponte-Corel-TraceDraw/entrega-2026-12-11.md) registra a ativação geral. As etapas de implantação abaixo descrevem a sequência original. Confira os limites do aceite antes de retomar.

Implementação local para o painel, o banco, as funções de armazenamento e a candidata 1.10.40 da Ponte Imposition.

## Uso na Lista de Arte

O primeiro documento reúne os modelos convencionais do produto presentes na primeira abertura para edição. Em um pedido com arte anterior, a Ponte e o banco usam os IDs do histórico para reconhecer esse conjunto. Cada modelo acrescentado abre em arquivo individual. O mesmo nome comercial pode aparecer em mais de um cartão. O ID identifica o destino da arte.

| Ação do operador | Resultado no pedido habilitado |
|---|---|
| Abrir o cartão no CorelDRAW ou no TraceDraw | O editor recebe o documento e as faces do modelo escolhido. A mensagem no cartão identifica o arquivo individual ou os modelos do arquivo conjunto. |
| Colar uma frente ou um verso | A pendência acompanha o modelo e a face. Abrir no editor confirma as origens que ele incorporou. O cartão de outro documento pode continuar o trabalho. |
| Retirar modelos do pedido | As páginas retiradas saem da publicação. O arquivo e os recibos anteriores preservam o histórico. |
| Atualizar | A Ponte confere a identidade das páginas, as fontes, o estado dos modelos e as revisões. O banco confirma o lote inteiro. A lista recarrega as artes depois dos recibos. |
| Recuperar uma resposta perdida | **Conferir envio anterior** consulta a operação que o cartão enviou. A conferência também está disponível se o modelo for aprovado ou impresso depois do envio. |
| Recuperar um documento com página protegida divergente | **Criar cópia pelos PDFs vigentes** preserva o rascunho anterior e abre outra cópia para revisão. O editor precisa estar com as edições salvas. A próxima atualização volta a conferir a página protegida. |
| Conferir um modelo protegido | O download usa a revisão que produziu as URLs vigentes daquele modelo. Uma revisão posterior de um irmão pode estar em outro CDR. |
| Trabalhar só com cor e numeração | Em um modelo convencional, conferir a prévia e usar **Marcar Pronto** mantém o fluxo de arte composta. A prévia com numeração não substitui um PDF original exigido pelo modo do modelo. |

## Comprovação no pedido 25363

Na consulta de 11/12/2026 havia nove modelos ativos. O último CDR confirmado continha 14 IDs. Oito continuavam ativos, seis haviam saído e o CHOPP **1012918** era o único acréscimo. A consulta de leitura extraída da nova rotina de adoção encontrou os mesmos 14 IDs históricos, zero mapas inválidos e confirmou a ausência de 1012918 no histórico.

A reprodução local do banco confirmou a associação do novo CHOPP a `modelo-1012918`. Depois de publicar esse modelo, as oito linhas antigas e as revisões correspondentes permaneceram iguais. O teste do painel mostra uma colagem pendente no outro CHOPP, a publicação isolada do novo e a recusa de um lote que tenta incluir um ID de outro documento.

## Fontes e reprodução

- [Migração transacional e controles do piloto](../sql/tracedraw_documentos_arte_20261211.sql)
- [Serviço de armazenamento e recibos](../supabase/functions/ponte-drive/index.ts) e [download para conferência](../supabase/functions/painel/corel_conferencia.ts)
- [Controles dos cartões](../frontend/tracedraw-integracao.js) e [transporte de sessão](../frontend/tracedraw-runtime.js)
- [Alterações da Ponte 1.10.39 para 1.10.40](../ferramentas/ponte-1.10.40/ponte-1.10.40.patch) e [SHA-256 de cada fonte](../ferramentas/ponte-1.10.40/fontes.json)
- [Teste do pedido no banco](../tests/tracedraw_documentos_arte_harness.cjs), [teste dos cartões](../tests/tracedraw_composicao_cartoes_harness.cjs) e [testes de recuperação no Drive](../supabase/functions/ponte-drive/document_scope_test.mjs)

A base do painel é o commit `f3b963d7d065`. A fonte do serviço `ponte-drive` foi conferida com a versão 33 instalada antes das alterações. O delta da Ponte se aplica à fonte 1.10.39 em `.tmp/ponte-corrigir-fila-cdr-20261207` do checkout operacional. A fonte de trabalho usada nos testes fica na pasta irmã `implementacao-documentos-ponte-20261211`. O manifesto do delta usa SHA-256 de texto UTF-8 com finais de linha LF. A validação reaplica o delta em cópia descartável e compara, arquivo por arquivo, com a candidata.

## Publicação e aceite na estação

> **Roteiro histórico do piloto.** Não reaplique a migração ou a ativação com base nesta lista.

1. Aplicar a migração em janela autorizada. A tabela `imposition_tracedraw_ativacao` começa vazia. Um pedido inativo continua com o documento legado. Consultar o resolvedor com `p_reservar=false` permite examinar o vínculo efetivo.
2. Publicar `ponte-drive` e `painel`, empacotar a candidata e distribuir o frontend e a Ponte. Conferir a capacidade `documentos-arte-v2` no serviço central e no `/health` da estação. A versão candidata no código ainda exige empacotamento, instalação e conferência na estação.
3. Habilitar **somente 25363** na tabela de ativação para o primeiro aceite. A chave `0` habilita a regra global, e uma regra específica do pedido prevalece. A pausa impede tanto a adoção de novos grupos quanto a abertura de novos avulsos em grupos adotados. Os documentos já reservados continuam disponíveis, inclusive antes do primeiro backup.
4. Conferir que o cartão 1012918 abre um documento individual com frente e verso nos dois editores. Em uma edição autorizada, salvar, atualizar e reabrir. Comparar os recibos e as oito revisões anteriores. Após o backup confirmado, recuperar o arquivo em uma segunda estação.

## Verificação local

Na fonte final da Ponte passaram **194 testes**, sem casos pulados. O ensaio de conversão usou o executável do TraceDraw da estação sobre arquivos sintéticos em perfil temporário. A automação do CorelDRAW foi simulada. A suíte emitiu um aviso de depreciação do cliente de testes.

Os testes do painel cobrem os dois CHOPPs, colagens em faces distintas, conferência de envio após aprovação, recusa de IDs externos ao lote e a compatibilidade fora do piloto. Em PGlite, a publicação aceita só a revisão-base de cada membro e reverte todo o lote se uma parte falhar. Seis testes Deno passaram para a seleção do modelo, a revisão histórica e a integridade do CDR baixado. Os testes das rotas de backup também cobrem a retomada de envio e a autorização vinculada ao arquivo.

A verificação de sintaxe do frontend passou. Na suíte de arte de impressão, um teste de cache continua exigindo a mesma versão em todas as tags JavaScript. O commit-base já contém 38 versões distintas em `index.html` e 26 em `producao.html`.

Na data da preparação, o aceite, a aplicação do SQL, a distribuição e a ativação do piloto ainda dependiam de liberação. O encerramento acima registra o resultado posterior.
