# NewProd 1.4.36 · Limpeza de duplicatas antigas

[Índice](README.md) · [Gerenciamento das estações](registro-2026-10-07-gestao-estacoes.md)

## Procedimento na estação

1. Com a produção parada, abra o painel local do NewProd oficial instalado, na porta 9001. Entre com uma sessão administrativa com permissão de edição.
2. Em **Gerenciar estações → Disco e manutenção**, procure **Duplicatas antigas no TEMP desta estação**. Escolha **Fontes temporárias** ou **Bibliotecas de pacotes antigos**.
3. Confira o caminho absoluto, a quantidade, o tamanho lógico e a amostra de nomes. O tamanho total do TEMP informado na tela da frota inclui dados protegidos. A prévia considera apenas duplicatas elegíveis.
4. Se houver dúvida, descarte a prévia. Para executar, escolha **Excluir duplicatas verificadas** e confirme a exclusão permanente. Uma nova prévia substitui a anterior. Cada autorização vale uma única vez, pela mesma sessão, por cinco minutos.
5. Confira os números de removidos e preservados. Se o lote for parcial, repita a análise quando a estação estiver ociosa. A medida de espaço livre pode levar cinco minutos para mudar. Os totais por categoria ficam no histórico local. O resumo da manutenção omite caminhos e nomes.

A exclusão não passa pela Lixeira. O backup de configurações não contém esses temporários. Não há restauração automática. A cópia de referência é preservada e o aplicativo pode recriar temporários quando precisar. Para interromper o uso, deixe de confirmar lotes. Uma reversão de código em estações já atualizadas exige nova versão validada.

## Limites da seleção

O [módulo de limpeza](../newprod_legados.py) só aceita o TEMP padrão em
`%LOCALAPPDATA%\Temp`. A [API](../gestao_estacoes_api.py) exige acesso local e não aceita caminhos do painel. Não há comando de limpeza remota ou execução automática desta opção.

- A criação e a última gravação devem ter mais de 30 dias. O agente exige arquivo regular sem links, acesso exclusivo e conteúdo idêntico por SHA-256 a uma referência conhecida. Revalida identidade, tamanho, datas e conteúdo antes de excluir pelo mesmo identificador aberto no Windows.
- Fontes devem estar diretamente no TEMP e seguir o padrão de oito caracteres aleatórios usado pelo motor antigo. A referência deve estar em `fonts_cache` e ter assinatura de fonte reconhecida.
- Em pastas `_MEI` antigas sem marcador, o agente exige ícone e logotipo idênticos aos do pacote ativo e trava exclusiva na biblioteca do Python. Apenas DLL e PYD idênticas às distribuídas nos mesmos caminhos autorizados entram na seleção. A pasta, o runtime Python, pacotes ativos e os marcados para a manutenção normal ficam preservados.
- A operação não remove configurações, PDFs, spool, caches, pedidos preparados ou versões de recuperação. A manutenção de trabalhos próprios de 24 horas continua independente. Não há varredura para exclusão recursiva.
- Cada lote admite até 4.096 arquivos e 4 GiB. O agente verifica um limite de 30 segundos entre itens. A confirmação reserva a estação contra novas admissões do NewProd, exige fila Windows disponível e vazia e volta a consultá-la a cada cinco segundos durante o lote. Com fila ocupada ou indisponível, interrompe as próximas exclusões. Um lote parcial pode ter removido arquivos.

## Registro de 29/12/2026

Implementação para ensaio sobre a fonte oficial 1.4.35 (`b66f04d7`). Esta opção amplia a [política inicial](registro-2026-09-09-newprod-temporarios.md) somente para duplicatas validadas. Na VPS Linux, os testes direcionados de manutenção, impressões e acesso passaram nos três canais com trava Windows simulada. A suíte completa local encontrou limitações de Chrome, Windows PowerShell, GDI e DPAPI.

O [teste de arquivos](../tests/test_newprod_legados.py) usa diretórios sintéticos e, em Windows, as funções nativas de exclusão. A [simulação do painel](../tests/gestao_estacoes_harness.js) usa requisições interceptadas. A aprovação depende dos resultados do ensaio Windows. Compilação, publicação e uso em estação são etapas separadas. O aceite local deve conferir a prévia, o cancelamento, o bloqueio durante impressão e os números removidos em dados de teste.
