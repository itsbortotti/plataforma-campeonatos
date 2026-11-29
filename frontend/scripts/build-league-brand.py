#!/usr/bin/env python3
"""Gera os derivados da marca provisória do Campeonato S.F.L.

Fonte única: frontend/public/brand/campeonato-sfl.png
(constante LEAGUE_LOGO_SRC em frontend/src/lib/brand.ts).

Na votação de 01/12, substitua esse PNG e rode:

    python3 frontend/scripts/build-league-brand.py

O caminho público não muda. O script reescreve favicon, ícones PWA,
apple-touch, Open Graph e as cópias legadas que o banco ainda pode citar.
"""

from __future__ import annotations

import io
import shutil
import struct
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "public" / "brand" / "campeonato-sfl.png"
PUBLIC = ROOT / "public"

# Média da borda do PNG oficial (fundo escuro do emblema).
BG = (30, 30, 28)


def square(master: Image.Image, size: int) -> Image.Image:
    resized = master.resize((size, size), Image.Resampling.LANCZOS)
    if resized.mode != "RGB":
        canvas = Image.new("RGB", (size, size), BG)
        canvas.paste(resized, mask=resized.getchannel("A") if "A" in resized.getbands() else None)
        return canvas
    return resized


def open_graph(master: Image.Image) -> Image.Image:
    width, height = 1200, 630
    side = 520
    logo = square(master, side)
    # Dissolve the square edge into the same dark field so the selo não vira um bloco.
    margin = 18
    mask = Image.new("L", (side, side), 255)
    pix = mask.load()
    for y in range(side):
        for x in range(side):
            edge = min(x, y, side - 1 - x, side - 1 - y)
            if edge < margin:
                pix[x, y] = int(255 * edge / margin)
    canvas = Image.new("RGB", (width, height), BG)
    canvas.paste(logo, ((width - side) // 2, (height - side) // 2), mask)
    return canvas


def png_bytes(master: Image.Image, size: int) -> bytes:
    buf = io.BytesIO()
    # O decodificador de favicon do Next exige PNG em RGBA dentro do ICO.
    master.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA").save(buf, format="PNG")
    return buf.getvalue()


def ico_sizes(path: Path) -> list[int]:
    data = path.read_bytes()
    _reserved, _kind, count = struct.unpack_from("<HHH", data, 0)
    sizes: list[int] = []
    offset = 6
    for _ in range(count):
        width = data[offset]
        sizes.append(256 if width == 0 else width)
        offset += 16
    return sizes


def write_ico(path: Path, master: Image.Image, sizes: list[int]) -> None:
    """ICO com PNG embutido. O Pillow recente grava só um tamanho."""
    blobs = [(size, png_bytes(master, size)) for size in sizes]
    header = struct.pack("<HHH", 0, 1, len(blobs))
    entries = bytearray()
    payload = bytearray()
    offset = 6 + 16 * len(blobs)
    for size, blob in blobs:
        entries += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(blob), offset)
        payload += blob
        offset += len(blob)
    path.write_bytes(header + entries + payload)


def main() -> None:
    if not SOURCE.is_file():
        raise SystemExit(f"Arquivo da marca não encontrado: {SOURCE}")

    master = Image.open(SOURCE).convert("RGBA")

    copies = [
        PUBLIC / "images" / "competitions" / "sfl.png",
        PUBLIC / "images" / "logo.png",
    ]
    for dest in copies:
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SOURCE, dest)

    square(master, 192).save(PUBLIC / "icons" / "icon-192x192.png", format="PNG", optimize=True)
    square(master, 512).save(PUBLIC / "icons" / "icon-512x512.png", format="PNG", optimize=True)
    square(master, 180).save(PUBLIC / "brand" / "apple-touch-icon.png", format="PNG", optimize=True)
    open_graph(master).save(PUBLIC / "brand" / "og.png", format="PNG", optimize=True)

    ico_path = ROOT / "src" / "app" / "favicon.ico"
    write_ico(ico_path, master, [32, 48])
    sizes = ico_sizes(ico_path)
    if sizes != [32, 48]:
        raise SystemExit(f"favicon.ico ficou com tamanhos inesperados: {sizes}")

    print(f"marca: {SOURCE} ({master.width}x{master.height})")
    print(f"favicon: {sizes}")
    print("ícones, apple-touch, og e cópias legadas atualizados")


if __name__ == "__main__":
    main()
