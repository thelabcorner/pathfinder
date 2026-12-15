"""Validate README equation artwork, local references and reproducibility links."""
from pathlib import Path
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
readme = (root / "README.md").read_text(encoding="utf-8")
math = root / "assets/math"
equations = re.findall(r"!\[[^\]]+\]\(assets/math/([a-z0-9-]+)\.svg\)", readme)
assert len(equations) == len(set(equations)), "duplicate equation references"
assert set(equations) == {p.stem for p in math.glob("*.tex")}, "missing TeX equation reference"
assert set(equations) == {p.stem for p in math.glob("*.svg")}, "missing SVG equation reference"
for m in re.finditer(r"!\[[^\]]+\]\(assets/math/([a-z0-9-]+)\.svg\)\n\n([^\n]+)", readme):
    name, line = m.groups()
    assert line.startswith("Code: "), (name, "missing adjacent code links")
    links = re.findall(r"\]\(([^)\s]+)\)", line)
    assert links, name
    for url in links:
        path, _, fragment = url.partition("#")
        source = root / path
        assert source.is_file() and source.suffix in {".rs", ".py", ".mjs", ".ts"}, (name, url)
        if fragment:
            match = re.fullmatch(r"L(\d+)(?:-L(\d+))?", fragment)
            assert match, (name, url)
            lo, hi = int(match[1]), int(match[2] or match[1])
            assert 1 <= lo <= hi <= len(source.read_text(encoding="utf-8").splitlines()), (name, url)
assert len(re.findall(r"!\[[^\]]+\]\(assets/math/[a-z0-9-]+\.svg\)\n\nCode: ", readme)) == len(equations)
for name in equations:
    source = math / f"{name}.tex"
    assert source.read_text(encoding="utf-8").strip()
    svg = ET.parse(math / f"{name}.svg").getroot()
    assert svg.get("viewBox") and svg.get("role") == "img", name
    ids = {e.get("id") for e in svg.iter() if e.get("id")}
    assert len(ids) > 0, name
    for e in svg.iter():
        assert e.tag.rsplit("}", 1)[-1] not in {"text", "image", "script", "foreignObject", "font"}, name
        for k, v in e.attrib.items():
            if k.rsplit("}", 1)[-1] == "href":
                assert v.startswith("#") and v[1:] in ids, (name, v)
for url in re.findall(r"\]\(([^)\s]+)\)", readme):
    if not url.startswith(("https://", "http://", "#")):
        assert (root / url.split("#")[0]).exists(), url
for name in ("pathfinder.svg", "pathfinder-still.svg"):
    svg = ET.parse(root / "assets" / name).getroot()
    labels = [e.text for e in svg.iter() if e.tag.rsplit("}", 1)[-1] == "text"]
    assert labels == ["pathfinder", "Curve geometry. Boolean topology."], name
assert 'media="(prefers-reduced-motion: reduce)"' in readme
assert 'srcset="assets/pathfinder-still.svg"' in readme
assert 'src="assets/pathfinder.svg"' in readme
print(f"{len(equations)} TeX/SVG equation pairs and all local README references verified")