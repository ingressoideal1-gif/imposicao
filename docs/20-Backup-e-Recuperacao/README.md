# Backup e recuperação

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Confirmar o que pode ser restaurado

Confira a raiz exata do clone, as worktrees, os arquivos ignorados e os caminhos que colidem com a nova base. Compare o inventário com o que precisa recuperar. Um backup de outro clone pode omitir o trabalho local mesmo quando os dois usam o mesmo remoto.

Confira o hash do pacote cifrado. Ensaie a restauração em outra pasta e verifique o histórico, os arquivos alterados e os itens externos. Registre se a chave é portátil ou depende da conta Windows. Banco, Storage e runtime têm coberturas distintas.

O [backup automático da sincronização](../ENTREGA_SEGURA.md#sincronia-da-pasta-principal) cobre a `main` anterior e a edição local admitida de `formats_db.json`. A recuperação depende da mesma conta Windows. Mantenha o backup completo da estação em separado.

## Onde conferir

- [BACKUP_RESTAURACAO.md](../BACKUP_RESTAURACAO.md)
- [retencao-agent-releases.md](../retencao-agent-releases.md)
- [sincronizar_git.py](../../ferramentas/sincronizar_git.py)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| — | Vigente | [Backup, restauração e recuperação](../BACKUP_RESTAURACAO.md) |
| — | Referência | [Limpeza automática de bundles NewProd](../limpeza-mei-newprod.md) |
| — | Referência | [Retenção dos instaladores NewProd](../retencao-agent-releases.md) |
| — | Referência | [Cópia continua para Google Drive — preparação](../sincronizacao-google-drive.md) |
