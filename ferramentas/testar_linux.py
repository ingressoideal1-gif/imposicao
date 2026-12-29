"""Executa testes em série, com perfil vazio e loopback separado da rede da VPS."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MOTOR = ["tests/test_engine_*.py", "tests/test_gdi_id_spool.py",
         "tests/test_paralelismo.py", "tests/test_a_suite_esta_sa.py",
         "tests/test_vps.py"]
NAVEGADOR = ["tests/test_control_integridade_browser.py"]


def selecionar(grupo, raiz):
    if grupo not in ('motor', 'navegador', 'completa'):
        raise ValueError('Grupo de testes inválido')
    if grupo == "completa":
        return ["tests"]
    padroes = MOTOR if grupo == "motor" else NAVEGADOR
    testes = []
    for padrao in padroes:
        arquivos = sorted(raiz.glob(padrao))
        if not arquivos:
            raise ValueError(f"Teste ausente: {padrao}")
        testes.extend(p.relative_to(raiz).as_posix() for p in arquivos)
    return testes


def executar(grupo, pasta):
    python = Path(sys.executable)
    if sys.platform != "linux" or sys.prefix == sys.base_prefix or os.getuid() == 0:
        raise SystemExit("Use um venv Python no Linux como usuário comum.")
    if not Path("/usr/bin/bwrap").is_file():
        raise SystemExit("Instale bubblewrap com o administrador.")
    # Copiar só arquivos versionados. Nunca montar o checkout, o perfil SSH ou
    # os sockets de sessão do usuário no ambiente de teste.
    checkout = pasta / "imposition"
    arquivos = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
    for nome in arquivos.split(b"\0"):
        if not nome:
            continue
        rel = Path(os.fsdecode(nome))
        origem = ROOT / rel
        if (origem.resolve() != origem or not origem.is_file()
                or rel.name.startswith(".env") and rel.name != ".env.example"
                or rel.name in {"acesso_segredo.py", "qr_ideal_pool.bin"}):
            raise ValueError(f"Entrada local recusada: {rel}")
        alvo = checkout / rel
        alvo.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(origem, alvo)
        alvo.chmod(0o700 if os.access(origem, os.X_OK) else 0o600)
    args = ["/usr/bin/bwrap", "--die-with-parent", "--new-session", "--unshare-all",
            "--clearenv", "--ro-bind", "/usr", "/usr", "--proc", "/proc",
            "--dev", "/dev", "--tmpfs", "/dev/shm", "--tmpfs", "/tmp",
            "--dir", "/home/teste", "--bind", str(checkout), "/projeto",
            "--chdir", "/projeto"]
    for nome in ("bin", "sbin", "lib", "lib64"):
        if Path("/", nome).exists():
            args.extend(["--symlink", "usr/" + nome, "/" + nome])
    for nome in ("fonts", "ld.so.cache", "ssl/certs", "nsswitch.conf"):
        args.extend(["--ro-bind-try", "/etc/" + nome, "/etc/" + nome])
    hosts = pasta / "hosts"
    hosts.write_text("127.0.0.1 localhost\n::1 localhost\n", encoding="ascii")
    passwd = pasta / "passwd"
    passwd.write_text(f"teste:x:{os.getuid()}:{os.getgid()}::/home/teste:/bin/sh\n", encoding="ascii")
    args.extend(["--ro-bind", str(hosts), "/etc/hosts", "--ro-bind", str(passwd), "/etc/passwd"])
    for pasta_python in (sys.base_prefix, sys.prefix):
        if not Path(pasta_python).is_relative_to("/usr"):
            args.extend(["--ro-bind", pasta_python, pasta_python])
    # uv pode apontar o venv para um alias 3.14, enquanto base_prefix traz 3.14.x.
    # Recriar só o alias validado dentro do sandbox, sem montar o perfil do usuário.
    alias = Path(sys._base_executable).parent.parent
    base = Path(sys.base_prefix)
    if alias != base and alias.is_symlink() and alias.resolve() == base and alias.parent == base.parent:
        args.extend(["--symlink", str(base), str(alias)])
    paths = [str(python.parent), "/usr/bin", "/bin"]
    if not shutil.which("node"):
        raise SystemExit("Node 22 é necessário para os testes com JavaScript.")
    for comando in ("node", "deno"):
        exe = shutil.which(comando)
        if exe:
            binario = Path(exe).resolve()
            if comando == "deno" and binario.name == "bin.cjs":
                binario = binario.with_name("deno")
            args.extend(["--ro-bind", str(binario), "/opt/bin/" + comando])
            paths.insert(0, "/opt/bin")
    for pwsh in (Path("/opt/microsoft/powershell/7"),
                 Path.home() / ".local/opt/powershell-7.7.1"):
        if pwsh.resolve() == pwsh and (pwsh / "pwsh").is_file():
            args.extend(["--ro-bind", str(pwsh), "/opt/pwsh"])
            paths.insert(0, "/opt/pwsh")
            break
    env = dict(LD_LIBRARY_PATH=str(Path(sys.base_prefix) / "lib"),
               PATH=":".join(paths), HOME="/home/teste", LANG="C.UTF-8",
               CI="true", PYTHONDONTWRITEBYTECODE="1", GIT_TERMINAL_PROMPT="0",
               POWERSHELL_TELEMETRY_OPTOUT="1", POWERSHELL_UPDATECHECK="Off",
               DENO_NO_UPDATE_CHECK="1", OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
    if grupo != "motor":
        chrome = os.environ.get("PUPPETEER_EXECUTABLE_PATH") or shutil.which("google-chrome")
        if not chrome or not os.access(chrome, os.X_OK):
            raise SystemExit("Defina PUPPETEER_EXECUTABLE_PATH para um Chrome instalado.")
        if (ROOT / "node_modules").resolve() != ROOT / "node_modules":
            raise SystemExit("Use node_modules local, sem link para outra pasta.")
        if not (ROOT / "node_modules/puppeteer/package.json").is_file():
            raise SystemExit("Na raiz, execute npm ci --ignore-scripts antes do teste.")
        exe = Path(chrome).resolve()
        if not exe.is_relative_to("/usr"):
            if exe.parent != Path("/opt/google/chrome"):
                raise SystemExit("Use o Chrome de /opt/google/chrome ou Chromium em /usr.")
            args.extend(["--ro-bind", str(exe.parent), str(exe.parent)])
        env["PUPPETEER_EXECUTABLE_PATH"] = str(exe)
        args.extend(["--ro-bind", str(ROOT / "node_modules"), "/projeto/node_modules"])
        cache = Path.home() / ".cache/imposition-piloto/deno"
        if grupo == "completa" and cache.is_dir() and cache.resolve() == cache:
            shutil.copytree(cache, pasta / "deno", symlinks=True)
            args.extend(["--bind", str(pasta / "deno"), "/tmp/deno"])
            env["DENO_DIR"] = "/tmp/deno"
    for nome, valor in env.items():
        args.extend(["--setenv", nome, valor])
    # Sem fallback para a rede da máquina se o kernel recusar o isolamento.
    verificar = ("import socket; assert {n for _,n in socket.if_nameindex()} == {'lo'}; "
                 "s=socket.socket(); s.bind(('127.0.0.1',0)); s.close()")
    subprocess.run([*args, str(python), "-I", "-c", verificar], check=True)
    return subprocess.run([*args, str(python), "-m", "pytest", "-n", "0",
                           "-p", "no:cacheprovider", "--tb=short", "-q",
                           *selecionar(grupo, checkout)]).returncode


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("grupo", choices=("motor", "navegador", "completa"))
    grupo = parser.parse_args().grupo
    with tempfile.TemporaryDirectory(prefix="imposition-") as temp:
        sys.exit(executar(grupo, Path(temp)))
