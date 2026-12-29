"""Limpeza manual de duplicatas antigas. Nunca recebe caminhos do painel."""
from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import tempfile
import threading
import time

from newprod_mei import INCOMPLETO, MARCADOR
from newprod_temp import _sem_links

IDADE = 30 * 86400
VALIDADE = 300
MAX_ARQUIVOS = 4096
MAX_BYTES = 4 * 1024**3
MAX_SEGUNDOS = 30
_FONTE = re.compile(r'tmp[a-z0-9_]{8}\.ttf')
_PACOTE = re.compile(r'_MEI[a-zA-Z0-9]{4,16}')
_operacao = threading.Lock()
_previa = None


class _FimDoLote(Exception):
    pass


class Recusado(Exception):
    """Motivo seguro para exibir no painel local."""


def disponivel():
    from canais_newprod import OFICIAL
    return bool(OFICIAL and os.name == 'nt' and getattr(sys, 'frozen', False)
                and getattr(sys, '_MEIPASS', None) and os.environ.get('LOCALAPPDATA'))


def _pastas():
    from canais_newprod import pasta_local
    if not disponivel():
        raise Recusado('Disponível somente no NewProd oficial instalado.')
    local = Path(os.environ['LOCALAPPDATA'])
    temp = Path(tempfile.gettempdir())
    atual = Path(sys._MEIPASS)
    if (not local.is_absolute() or len(local.drive) != 2 or not _sem_links(local / 'Temp')
            or not _sem_links(temp) or not _sem_links(atual)
            or temp.resolve(strict=True) != (local / 'Temp').resolve(strict=True)):
        raise Recusado('A pasta temporária padrão do usuário não foi confirmada.')
    return temp.resolve(strict=True), pasta_local() / 'fonts_cache', atual.resolve(strict=True)


@contextmanager
def _exclusivo(path):
    """Windows: negar compartilhamento e manter o mesmo handle até a exclusão."""
    import ctypes
    from ctypes import wintypes as w
    import msvcrt

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    abrir = kernel.CreateFileW
    abrir.argtypes = (w.LPCWSTR, w.DWORD, w.DWORD, w.LPVOID, w.DWORD, w.DWORD, w.HANDLE)
    abrir.restype = w.HANDLE
    # GENERIC_READ | GENERIC_WRITE | DELETE, sem compartilhamento,
    # OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT. Nunca criar ou truncar.
    handle = abrir(str(path), 0xC0010000, 0, None, 3, 0x00200000, None)
    if handle == w.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except BaseException:
        kernel.CloseHandle(w.HANDLE(handle))
        raise
    with os.fdopen(fd, 'rb') as f:
        final = kernel.GetFinalPathNameByHandleW
        final.argtypes = (w.HANDLE, w.LPWSTR, w.DWORD, w.DWORD)
        final.restype = w.DWORD
        nome = ctypes.create_unicode_buffer(len(str(path)) * 2 + 8)
        n = final(handle, nome, len(nome), 0)
        if not 0 < n < len(nome) or Path(nome.value.removeprefix('\\\\?\\')) != path:
            raise OSError('Destino alterado')
        yield f


def _excluir(f):
    import ctypes
    from ctypes import wintypes as w
    import msvcrt

    definir = ctypes.WinDLL('kernel32', use_last_error=True).SetFileInformationByHandle
    definir.argtypes = (w.HANDLE, ctypes.c_int, w.LPVOID, w.DWORD)
    definir.restype = w.BOOL
    excluir = ctypes.c_ubyte(1)  # FILE_DISPOSITION_INFO.DeleteFile
    if not definir(msvcrt.get_osfhandle(f.fileno()), 4, ctypes.byref(excluir), 1):
        raise ctypes.WinError(ctypes.get_last_error())


def _regular(s):
    return (stat.S_ISREG(s.st_mode) and s.st_nlink == 1
            and not getattr(s, 'st_file_attributes', 0) & 0x400)


def _antigo(s, corte):
    return _regular(s) and max(s.st_mtime, getattr(s, 'st_birthtime', 0)) < corte


def _hash(f):
    return hashlib.file_digest(f, 'sha256').digest()


def _hash_referencia(path):
    if not _sem_links(path) or not _regular(path.lstat()):
        raise OSError('Referência inválida')
    with path.open('rb') as f:
        return _hash(f)


def _fontes(cache):
    """Indexar somente as fontes persistentes do NewProd. Nunca as modificar."""
    indice = {}
    if _sem_links(cache) and cache.is_dir():
        for p in cache.iterdir():
            if re.fullmatch(r'[0-9a-f]{64}\.fonte', p.name):
                s = p.lstat()
                if _regular(s) and 0 < s.st_size <= 32 * 1024**2:
                    with p.open('rb') as f:
                        if f.read(4) not in (b'\x00\x01\x00\x00', b'OTTO', b'true', b'ttcf', b'wOFF', b'wOF2'):
                            continue
                        f.seek(0)
                        indice.setdefault(s.st_size, set()).add(_hash(f))
    return indice


@dataclass(frozen=True)
class Arquivo:
    caminho: Path
    identidade: tuple
    tamanho: int
    digest: bytes


def _examinar(path, corte, referencias, restante, esperado=None):
    if not referencias or not _sem_links(path):
        return None
    antes = path.lstat()
    if antes.st_size not in referencias or not _antigo(antes, corte):
        return None
    with _exclusivo(path) as f:
        s = os.fstat(f.fileno())
        if not s.st_ino or not _antigo(s, corte) or s.st_size not in referencias:
            return None
        ident = (s.st_dev, s.st_ino, s.st_mtime_ns, getattr(s, 'st_birthtime_ns', None))
        item = Arquivo(path, ident, s.st_size, _hash(f))
        if item.digest not in referencias[s.st_size]:
            return None
        if item.tamanho > restante:
            raise _FimDoLote()
        if esperado is not None:
            if item != esperado:
                return None
            _excluir(f)
        return item


@contextmanager
def _pacote(pasta, atual, corte):
    """Reconhecer o NewProd antigo e manter o runtime ocioso sob trava exclusiva."""
    if (pasta == atual or not _PACOTE.fullmatch(pasta.name) or not _sem_links(pasta)
            or not pasta.is_dir()):
        raise OSError('Pacote protegido')
    for nome in (MARCADOR, INCOMPLETO):
        try:
            (pasta / nome).lstat()
        except FileNotFoundError:
            continue
        raise OSError('Pacote gerenciado')
    for nome in ('agent_icon.ico', 'Logo Ideal Dark.png'):
        antigo = pasta / nome
        if (not _antigo(antigo.lstat(), corte) or antigo.lstat().st_size != (atual / nome).stat().st_size
                or _hash_referencia(antigo) != _hash_referencia(atual / nome)):
            raise OSError('Origem desconhecida')
    runtimes = [p for p in pasta.iterdir() if re.fullmatch(r'python3\d{1,2}\.dll', p.name, re.I)]
    if len(runtimes) != 1 or not _sem_links(runtimes[0]):
        raise OSError('Runtime desconhecido')
    with _exclusivo(runtimes[0]) as f:
        if not _antigo(os.fstat(f.fileno()), corte):
            raise OSError('Runtime protegido')
        yield


def _binarios(atual):
    # Só componentes distribuídos pelo pacote atual, sem varredura recursiva.
    for sub in ('', 'pymupdf', 'numpy.libs', 'PIL', 'pywin32_system32'):
        pasta = atual / sub
        if not _sem_links(pasta) or not pasta.is_dir():
            continue
        for p in pasta.iterdir():
            if (p.suffix.lower() in {'.dll', '.pyd'} and not p.name.lower().startswith('python3')
                    and _regular(p.lstat())):
                yield p.relative_to(atual)


def _fila_livre(verificar):
    spool = verificar()
    return spool.get('disponivel') is True and spool.get('trabalhos') == []


def _lote(tipo, pastas, esperados=None, verificar_fila=None):
    from controle_producao import controle
    temp, cache, atual = pastas
    corte = time.time() - IDADE
    inicio = time.monotonic()
    proxima_fila = inicio + 5
    itens = []
    resumo = dict(arquivos=0, bytes=0, protegidos=0, parcial=False)
    fontes = _fontes(cache) if tipo == 'fontes' else {}
    binarios = dict.fromkeys(_binarios(atual)) if tipo == 'pacotes' else {}

    def limite():
        nonlocal proxima_fila
        if resumo['parcial']:
            return True
        if verificar_fila and time.monotonic() >= proxima_fila:
            if not _fila_livre(verificar_fila):
                resumo['parcial'] = True
                resumo['interrompido_fila'] = True
                return True
            proxima_fila = time.monotonic() + 5
        if esperados is None and controle.ocupado():
            raise Recusado('A análise foi interrompida porque a estação ficou ocupada.')
        if (time.monotonic() - inicio >= MAX_SEGUNDOS or len(itens) >= MAX_ARQUIVOS
                or resumo['bytes'] >= MAX_BYTES):
            resumo['parcial'] = True
            return True
        return False

    def conferir(p, referencias):
        try:
            item = _examinar(p, corte, referencias, MAX_BYTES - resumo['bytes'],
                             esperados[p] if esperados is not None else None)
        except _FimDoLote:
            resumo['parcial'] = True
            return
        except OSError:
            item = None
        if item is None:
            resumo['protegidos'] += 1
        else:
            itens.append(item)
            resumo['arquivos'] += 1
            resumo['bytes'] += item.tamanho

    if tipo == 'fontes':
        caminhos = esperados if esperados is not None else temp.iterdir()
        for p in caminhos:
            if limite():
                break
            if p.parent == temp and _FONTE.fullmatch(p.name):
                conferir(p, fontes)
    else:
        pastas_mei = (dict.fromkeys(temp / p.relative_to(temp).parts[0] for p in esperados)
                      if esperados is not None else temp.iterdir())
        for pasta in pastas_mei:
            if limite():
                break
            if not _PACOTE.fullmatch(pasta.name):
                continue
            try:
                with _pacote(pasta, atual, corte):
                    for rel in binarios:
                        if limite():
                            break
                        p = pasta / rel
                        if esperados is not None and p not in esperados:
                            continue
                        if not _sem_links(p) or not p.is_file():
                            continue
                        ref = atual / rel
                        if p.stat().st_size != ref.stat().st_size:
                            continue
                        if binarios[rel] is None:
                            binarios[rel] = {ref.stat().st_size: {_hash_referencia(ref)}}
                        conferir(p, binarios[rel])
            except OSError:
                resumo['protegidos'] += 1
    return itens, resumo


def prever(tipo, operador):
    global _previa
    from controle_producao import controle
    if controle.ocupado():
        raise Recusado('Aguarde o fim da produção antes de analisar os arquivos.')
    if tipo not in ('fontes', 'pacotes'):
        raise Recusado('Categoria inválida.')
    if not _operacao.acquire(blocking=False):
        raise Recusado('Manutenção em andamento.')
    try:
        _previa = None
        pastas = _pastas()
        itens, resumo = _lote(tipo, pastas)
        token = secrets.token_urlsafe(24) if itens else None
        if itens:
            _previa = (token, operador, time.monotonic() + VALIDADE, tipo, pastas,
                       {i.caminho: i for i in itens})
        return dict(resumo, tipo=tipo, previa=token, raiz=str(pastas[0]),
                    amostra=[str(i.caminho.relative_to(pastas[0])) for i in itens[:5]])
    finally:
        _operacao.release()


def executar(token, operador, verificar_fila):
    global _previa
    from controle_producao import controle
    if not _operacao.acquire(blocking=False):
        raise Recusado('Manutenção em andamento.')
    try:
        if not _previa or _previa[:2] != (token, operador):
            raise Recusado('Gere uma nova prévia nesta estação.')
        _, _, validade, tipo, pastas, esperados = _previa
        _previa = None
        if time.monotonic() >= validade or _pastas() != pastas:
            raise Recusado('Prévia vencida ou ambiente alterado.')
        if not controle.iniciar_atualizacao():
            raise Recusado('Estação ocupada. Aguarde o fim da produção.')
        try:
            if not _fila_livre(verificar_fila):
                raise Recusado('A fila de impressão precisa estar disponível e vazia.')
            _, resultado = _lote(tipo, pastas, esperados, verificar_fila)
            return dict(resultado, tipo=tipo, preservados=len(esperados)-resultado['arquivos'])
        finally:
            controle.cancelar_atualizacao()
    finally:
        _operacao.release()
