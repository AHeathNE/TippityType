#!/usr/bin/env python3
"""Build the data, downloads and images for the Tippity Type Foundry site.

    python3 build.py                      rebuild from fonts/
    python3 build.py ../TippityType       first copy *.otf and LICENCE from that folder

Needs Pillow. Everything it writes (data/, downloads/, previews/, img/bg-*)
is regenerated each run, so edit content/families.json instead.
"""
import gzip
import io
import json
import re
import shutil
import struct
import sys
import unicodedata
import zipfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
FONTS = ROOT / "fonts"
DATA = ROOT / "data"
DOWNLOADS = ROOT / "downloads"
PREVIEWS = ROOT / "previews"
CONTENT = ROOT / "content" / "families.json"

HEAVY_BYTES = 5_000_000  # bigger fonts show a picture until asked to load
REPO_URL = "https://github.com/AHeathNE/TippityType"

STYLE_FIXES = {"Concensed": "Condensed"}  # label only; filenames are untouched
STYLE_ORDER = [
    "Regular", "Plain", "Italic", "Bold", "Bold Italic", "Black",
    "Condensed", "Condensed Italic", "Condensed Bold", "Condensed Bold Italic",
]


# ---------------------------------------------------------------- font parsing

class Font:
    """Just enough OpenType reading for this site."""

    def __init__(self, path):
        self.data = path.read_bytes()
        count = struct.unpack(">H", self.data[4:6])[0]
        self.tables = {}
        for i in range(count):
            tag, _, offset, length = struct.unpack(">4sIII", self.data[12 + 16 * i:28 + 16 * i])
            self.tables[tag.decode("latin1")] = (offset, length)
        self.upm = struct.unpack(">H", self.table("head")[18:20])[0]
        self.num_glyphs = struct.unpack(">H", self.table("maxp")[4:6])[0]
        self.cmap = self._cmap()

    def table(self, tag):
        offset, length = self.tables[tag]
        return self.data[offset:offset + length]

    def _cmap(self):
        t = self.table("cmap")
        subtables = []
        for i in range(struct.unpack(">H", t[2:4])[0]):
            platform, encoding, offset = struct.unpack(">HHI", t[4 + 8 * i:12 + 8 * i])
            fmt = struct.unpack(">H", t[offset:offset + 2])[0]
            if (platform == 0 or (platform == 3 and encoding in (1, 10))) and fmt in (4, 12):
                subtables.append((fmt, offset))
        fmt, o = max(subtables)  # prefer format 12
        mapping = {}
        if fmt == 12:
            for i in range(struct.unpack(">I", t[o + 12:o + 16])[0]):
                start, end, glyph = struct.unpack(">III", t[o + 16 + 12 * i:o + 28 + 12 * i])
                for cp in range(start, end + 1):
                    mapping[cp] = glyph + cp - start
        else:
            seg = struct.unpack(">H", t[o + 6:o + 8])[0] // 2
            ends = o + 14
            starts = ends + 2 * seg + 2
            deltas = starts + 2 * seg
            ranges = deltas + 2 * seg
            u16 = lambda p: struct.unpack(">H", t[p:p + 2])[0]
            for i in range(seg):
                start, end = u16(starts + 2 * i), u16(ends + 2 * i)
                delta, ro = u16(deltas + 2 * i), u16(ranges + 2 * i)
                for cp in range(start, min(end, 0xFFFE) + 1):
                    if ro:
                        glyph = u16(ranges + 2 * i + ro + 2 * (cp - start))
                        glyph = (glyph + delta) & 0xFFFF if glyph else 0
                    else:
                        glyph = (cp + delta) & 0xFFFF
                    mapping[cp] = glyph
        return {cp: g for cp, g in mapping.items() if g}

    def advance(self, glyph):
        count = struct.unpack(">H", self.table("hhea")[34:36])[0]
        i = min(glyph, count - 1)
        return struct.unpack(">H", self.table("hmtx")[4 * i:4 * i + 2])[0]

    def glyph_groups(self):
        """Printable characters, grouped when several share one glyph."""
        groups = {}
        for cp in sorted(self.cmap):
            if unicodedata.category(chr(cp))[0] in "CZ":
                continue
            groups.setdefault(self.cmap[cp], []).append(chr(cp))
        return ["".join(chars) for chars in sorted(groups.values())]

    # -- bitmap (sbix) ----------------------------------------------------
    def bitmap_strike(self):
        s = self.table("sbix")
        count = struct.unpack(">I", s[4:8])[0]
        offsets = struct.unpack(">%dI" % count, s[8:8 + 4 * count])
        best = max(offsets, key=lambda o: struct.unpack(">H", s[o:o + 2])[0])
        ppem = struct.unpack(">H", s[best:best + 2])[0]

        def glyph(gid):
            a, b = struct.unpack(">II", s[best + 4 + 4 * gid:best + 12 + 4 * gid])
            if b - a <= 8:
                return None
            record = s[best + a:best + b]
            x, y = struct.unpack(">hh", record[:4])
            if record[4:8] == b"dupe":
                return glyph(struct.unpack(">H", record[8:10])[0])
            return x, y, Image.open(io.BytesIO(record[8:])).convert("RGBA")

        return ppem, glyph

    # -- colour vectors (SVG table) ----------------------------------------
    def svg_glyph(self, gid):
        s = self.table("SVG ")
        base = struct.unpack(">I", s[2:6])[0]
        for i in range(struct.unpack(">H", s[base:base + 2])[0]):
            start, end, offset, length = struct.unpack(">HHII", s[base + 2 + 12 * i:base + 14 + 12 * i])
            if start <= gid <= end:
                if start != end:
                    raise ValueError("shared SVG documents are not supported")
                doc = s[base + offset:base + offset + length]
                if doc[:2] == b"\x1f\x8b":
                    doc = gzip.decompress(doc)
                text = doc.decode("utf-8")
                return text[text.index(">", text.index("<svg")) + 1:text.rindex("</svg>")]
        return None


# ---------------------------------------------------------------- previews

def preview_lines(font, name):
    """The family name, then everything the font has, in short rows."""
    chars = [g[0] for g in font.glyph_groups()]
    upper = [c for c in chars if "A" <= c <= "Z"]
    digits = [c for c in chars if c.isdigit()]
    title = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name).upper()
    rows = [title, "".join(upper[:13]), "".join(upper[13:]), "".join(digits)]
    return [row for row in rows if row]


def bitmap_preview(font, lines, out):
    ppem, glyph = font.bitmap_strike()
    scale = ppem / font.upm
    line_height = int(ppem * 1.2)
    cache = {}
    rows = []
    for line in lines:
        pen, placed = 0, []
        for ch in line:
            gid = font.cmap.get(ord(ch))
            if gid is None:
                pen += int(ppem * 0.3)
                continue
            if gid not in cache:
                cache[gid] = glyph(gid)
            if cache[gid]:
                x, y, image = cache[gid]
                placed.append((pen + x, int(ppem * 0.95) - y - image.height, image))
            pen += round(font.advance(gid) * scale)
        rows.append((max(pen, 1), placed))
    width = max(w for w, _ in rows) + ppem // 4
    sheet = Image.new("RGBA", (width, line_height * len(rows) + ppem // 4))
    for n, (row_width, placed) in enumerate(rows):
        left = (width - row_width) // 2
        for x, y, image in placed:
            sheet.alpha_composite(image, (max(left + x, 0), max(n * line_height + y, 0)))
    sheet.thumbnail((1200, 1600), Image.LANCZOS)
    sheet.save(out, "WEBP", quality=82, method=6)


def svg_preview(font, lines, out):
    em = font.upm
    line_height = em * 1.2
    used, rows = {}, []
    for line in lines:
        pen, placed = 0, []
        for ch in line:
            gid = font.cmap.get(ord(ch))
            if gid is None:
                pen += em * 0.3
                continue
            if gid not in used:
                used[gid] = font.svg_glyph(gid) or ""
            placed.append((pen, gid))
            pen += font.advance(gid)
        rows.append((pen, placed))
    width = max(w for w, _ in rows) + em * 0.4
    height = line_height * len(rows) + em * 0.3
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
             f'viewBox="0 0 {width:.0f} {height:.0f}"><defs>']
    parts += [f'<g id="u{gid}">{body}</g>' for gid, body in used.items()]
    parts.append("</defs>")
    for n, (row_width, placed) in enumerate(rows):
        left = (width - row_width) / 2
        baseline = n * line_height + em
        parts += [f'<use xlink:href="#u{gid}" x="{left + x:.0f}" y="{baseline:.0f}"/>' for x, gid in placed]
    parts.append("</svg>")
    out.write_text("".join(parts), encoding="utf-8")


# ---------------------------------------------------------------- downloads

def write_zip(path, family, files, by=None):
    maker = f"{by}, Tippity Type Foundry" if by else "Tippity Type Foundry"
    readme = (
        f"{family}\n"
        + (f"Special credit: {family} is by {by}.\n" if by else "") +
        "Tippity Type Foundry\n\n"
        "Free to use for non-commercial creative purposes. These fonts are unfinished.\n"
        "Licence: Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International\n"
        "https://creativecommons.org/licenses/by-nc-sa/4.0/\n"
        "The full licence text is in LICENCE.txt.\n\n"
        f"Credit: {family} by {maker}, CC BY-NC-SA 4.0, {REPO_URL}\n"
    )
    entries = [(f.name, f.read_bytes()) for f in files]
    entries += [("LICENCE.txt", (ROOT / "LICENCE.txt").read_bytes()), ("README.txt", readme.encode())]
    with zipfile.ZipFile(path, "w") as z:
        for name, data in entries:
            # fixed timestamp: an unchanged font gives a byte-identical zip
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, data, compresslevel=9)


# ---------------------------------------------------------------- background

def crunch_backgrounds():
    for source in sorted((ROOT / "art" / "backgrounds").glob("*.jpg")):
        image = Image.open(source).convert("RGB")
        image = image.resize((720, round(720 * image.height / image.width)), Image.BILINEAR)
        palette = image.quantize(colors=40, method=Image.MEDIANCUT)
        image.quantize(palette=palette, dither=Image.Dither.FLOYDSTEINBERG).save(
            ROOT / "img" / f"bg-{source.stem}.png", optimize=True)


# ---------------------------------------------------------------- main

def style_label(suffix):
    suffix = STYLE_FIXES.get(suffix, suffix)
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", suffix)


def style_key(style):
    label = style["label"]
    return (STYLE_ORDER.index(label) if label in STYLE_ORDER else len(STYLE_ORDER), label)


def main():
    if len(sys.argv) > 1:
        source = Path(sys.argv[1]).resolve()
        found = sorted(source.glob("*.otf"))
        if not found:
            sys.exit(f"No .otf files in {source}")
        if source != FONTS:
            shutil.rmtree(FONTS, ignore_errors=True)
            FONTS.mkdir()
            for f in found:
                shutil.copy2(f, FONTS / f.name)
            if (source / "LICENCE").exists():
                shutil.copy2(source / "LICENCE", ROOT / "LICENCE.txt")

    content = json.loads(CONTENT.read_text(encoding="utf-8")) if CONTENT.exists() else {}
    for folder in (DATA, DOWNLOADS, PREVIEWS):
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir()

    families = {}
    for path in sorted(FONTS.glob("*.otf"), key=lambda p: p.name.lower()):
        families.setdefault(path.stem.split("-")[0], []).append(path)

    out = []
    for fid, files in sorted(families.items(), key=lambda kv: kv[0].lower()):
        info = content.get(fid, {})
        name = info.get("name", fid)
        styles = []
        for path in files:
            font = Font(path)
            suffix = path.stem.partition("-")[2] or "Regular"
            size = path.stat().st_size
            style = {
                "label": style_label(suffix),
                "key": path.stem,
                "file": f"fonts/{path.name}",
                "size": size,
                "glyphs": font.glyph_groups(),
                "heavy": size > HEAVY_BYTES,
                "svgColor": "SVG " in font.tables and "sbix" not in font.tables,
            }
            if style["svgColor"]:
                target = PREVIEWS / f"{path.stem}.svg"
                svg_preview(font, preview_lines(font, name), target)
                style["preview"] = f"previews/{target.name}"
            elif style["heavy"] and "sbix" in font.tables:
                target = PREVIEWS / f"{path.stem}.webp"
                bitmap_preview(font, preview_lines(font, name), target)
                style["preview"] = f"previews/{target.name}"
            styles.append(style)
        styles.sort(key=style_key)
        archive = DOWNLOADS / f"{fid}.zip"
        write_zip(archive, name, files, info.get("by"))
        out.append({
            "id": fid,
            "name": name,
            "about": info.get("about", ""),
            **({"by": info["by"]} if "by" in info else {}),
            "styles": styles,
            "zip": {"file": f"downloads/{archive.name}", "size": archive.stat().st_size},
        })
        print(f"{name:18} {len(styles):2} styles  zip {archive.stat().st_size / 1e6:6.2f} MB")

    # A script rather than .json so index.html also works opened straight from disk.
    (DATA / "fonts.js").write_text(
        "window.TT_FAMILIES = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8")
    crunch_backgrounds()
    print(f"{len(out)} families, {sum(len(f['styles']) for f in out)} files")


if __name__ == "__main__":
    main()
