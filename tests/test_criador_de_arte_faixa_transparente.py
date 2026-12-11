"""A exportação ajusta a borda do PDF sem mudar a amostra PNG nem a máscara."""

import base64
from io import BytesIO
import json
from pathlib import Path
import shutil
import subprocess

import pymupdf
from PIL import Image, ImageDraw
import pytest


RAIZ = Path(__file__).resolve().parents[1]
LARGURA, ALTURA = 1960, 160
BORDA = 1797


def _amostra(caso):
    imagem = Image.new("RGBA", (LARGURA, ALTURA))
    cor = (255, 255, 255, 255) if caso != "colorida" else (36, 103, 170, 255)
    largura_opaca = LARGURA if caso == "opaca" else BORDA
    imagem.paste(cor, (0, 0, largura_opaca, ALTURA))
    ImageDraw.Draw(imagem).rectangle((400, 50, 700, 110), fill="#682312")

    if caso == "irregular":
        imagem.putpixel((BORDA, 30), (255, 255, 255, 255))
    if caso == "cor_oculta":
        imagem.putpixel((BORDA + 20, 45), (0, 70, 140, 0))
    if caso == "branca_com_variacao":
        imagem.putpixel((BORDA - 1, 0), (255, 255, 255, 186))
        imagem.putpixel((BORDA - 1, 101), (254, 255, 255, 255))

    return imagem


@pytest.mark.parametrize(("caso", "face", "corrige"), [
    ("branca", "frente", True),
    ("branca_com_variacao", "verso", True),
    ("opaca", "frente", False),
    ("colorida", "verso", False),
    ("irregular", "frente", False),
    ("cor_oculta", "verso", False),
])
def test_exportacao_preserva_mascara_e_so_corrige_faixa_detectada(caso, face, corrige):
    imagem = _amostra(caso)
    original = imagem.convert("RGB")
    esperado = original.copy()
    if corrige:
        for y in range(ALTURA):
            esperado.paste(original.getpixel((BORDA - 1, y)), (BORDA, y, LARGURA, y + 1))

    png = BytesIO()
    imagem.save(png, format="PNG")
    node = shutil.which("node")
    assert node, "Node é necessário para testar a exportação"
    dados = {"face": face, "png": base64.b64encode(png.getvalue()).decode()}
    processo = subprocess.run(
        [node, "tests/criador_de_arte_faixa_transparente_harness.cjs"],
        cwd=RAIZ, input=json.dumps(dados).encode(), capture_output=True, timeout=20,
    )
    assert processo.returncode == 0, processo.stderr.decode(errors="replace")

    with pymupdf.open(stream=processo.stdout, filetype="pdf") as doc:
        assert len(doc) == 1
        pagina = doc[0]
        assert pagina.rect.width == pytest.approx(245 * 72 / 25.4)
        assert pagina.rect.height == pytest.approx(20 * 72 / 25.4)
        ((imagem_id, mascara_id, largura, altura, bits, cores, *_),) = pagina.get_images()
        assert (largura, altura, bits, cores) == (LARGURA, ALTURA, 8, "DeviceRGB")
        assert doc.xref_stream(imagem_id) == esperado.tobytes()
        if caso == "opaca":
            assert mascara_id == 0
        else:
            assert doc.xref_stream(mascara_id) == imagem.getchannel("A").tobytes()

        if corrige:
            escala = 300 / 72
            pagina.set_rotation(270)
            pixmap = pagina.get_pixmap(
                matrix=pymupdf.Matrix(escala, escala),
                clip=pymupdf.Rect(1, 54, pagina.rect.width - 1, 62),
                colorspace=pymupdf.csGRAY,
            )
            amostras = pixmap.samples
            linhas = range(0, len(amostras), pixmap.width)
            assert all(
                sum(pixel < 248 for pixel in amostras[inicio:inicio + pixmap.width]) < 0.9 * pixmap.width
                for inicio in linhas
            )
