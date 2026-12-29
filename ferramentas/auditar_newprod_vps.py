"""Confere o produto do MSI e os arquivos do painel sem instalar o pacote."""
import os
from pathlib import Path
import subprocess

from conferir_pacote_agente import abrir_executavel, conferir_exe, conferir_msi


def propriedade(db, nome):
    import pythoncom
    consulta = db.OpenView("SELECT `Value` FROM `Property` WHERE `Property`='" + nome + "'")
    consulta.Execute(None)
    registro = consulta.Fetch()._oleobj_
    valor = registro.Invoke(registro.GetIDsOfNames('StringData'), 0, pythoncom.DISPATCH_PROPERTYGET, True, 1)
    consulta.Close()
    return valor


def auditar(versao):
    import win32com.client
    msi = Path(f'dist/NewProdPiloto_Oficial_v{versao}.msi').resolve(strict=True)
    exe = Path('dist/NewProd.exe')
    conferir_exe(exe)
    conferir_exe(Path('dist/PreservarNewProd.exe'), migrador=True)
    conferir_msi(msi)
    instalador = win32com.client.Dispatch('WindowsInstaller.Installer')
    db = instalador.OpenDatabase(str(msi), 0)
    if (propriedade(db, 'ProductVersion') != versao or propriedade(db, 'ProductName') != 'NewProd'
            or propriedade(db, 'UpgradeCode').strip('{}').upper() != 'A7F3C2D1-8B4E-4F6A-9C2D-1E5F7A8B3C4D'):
        raise ValueError('Identidade do MSI divergente')
    pacote = abrir_executavel(exe)
    nomes = {n.replace('\\', '/'): n for n in pacote.toc if n.replace('\\', '/').startswith('frontend/')}
    fontes = subprocess.check_output(['git', 'ls-files', '-z', '--', 'frontend']).decode().split('\0')[:-1]
    if not fontes or set(fontes) != nomes.keys():
        raise ValueError('Lista de arquivos do painel divergente')
    for nome in fontes:
        if pacote.extract(nomes[nome]) != Path(nome).read_bytes():
            raise ValueError('Arquivo do painel divergente ' + nome)
    print('Arquivos do painel conferidos', len(fontes))


if __name__ == '__main__':
    auditar(os.environ['VERSAO'])
