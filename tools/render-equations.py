"""Render self-contained path-only equation SVGs from plain LaTeX."""
from pathlib import Path
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
EQUATIONS = {
    "second-difference": r"D_0=P_0-2P_1+P_2,\quad D_1=P_1-2P_2+P_3",
    "bound": r"\|B-L\|_\infty\leq\frac{h^2}{8}\max_t\|B''(t)\|_\infty=\frac34 Mh^2",
    "precision": r"q=2^{-14},\quad \tau(p)=\frac{4q}{3}\left\lceil\frac{72p}{25400q}\right\rceil",
    "depth": r"M=\max(\|D_0\|_\infty,\|D_1\|_\infty),\quad n=\max\left(0,\left\lceil\log_4\frac{M}{\tau}\right\rceil\right)",
    "handle": r"H'=H+I-B(t)",
}
out = ROOT / "assets" / "math"
out.mkdir(parents=True, exist_ok=True)
for name, equation in EQUATIONS.items():
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        (work / "eq.tex").write_text(r"\documentclass[12pt]{article}"+"\n"+r"\pagestyle{empty}"+"\n"+r"\begin{document}"+"\n"+r"\["+equation+r"\]"+"\n"+r"\end{document}"+"\n", encoding="utf-8")
        subprocess.run(["latex","-interaction=nonstopmode","-halt-on-error","eq.tex"],cwd=work,check=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        subprocess.run(["dvisvgm","--no-fonts","--exact","--bbox=min","--output=eq.svg","eq.dvi"],cwd=work,check=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        svg = (work / "eq.svg").read_text(encoding="utf-8")
        # A fixed dark neutral background keeps glyph contrast independent of GitHub theme.
        match = re.search(r"viewBox=['\"]([^'\"]+)['\"]",svg)
        if not match: raise RuntimeError("SVG missing viewBox")
        x,y,w,h = map(float,match.group(1).split())
        inner = svg[svg.index("<svg"):].split(">",1)[1].rsplit("</svg>",1)[0]
        inner = re.sub(r"\bfill=['\"](?:#000|#000000|black)['\"]", 'fill="#f3f4f6"',inner)
        svg = ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
               f'viewBox="{x-7} {y-5} {w+14} {h+10}" width="{(w+14)*1.6:.2f}" height="{(h+10)*1.6:.2f}" role="img">'
               f'<rect x="{x-7}" y="{y-5}" width="{w+14}" height="{h+10}" rx="3" fill="#18181b"/>'
               f'<g fill="#f3f4f6">{inner}</g></svg>')
        ET.fromstring(svg)
        (out / f"{name}.svg").write_text(svg,encoding="utf-8")
        (out / f"{name}.tex").write_text(equation+"\n",encoding="utf-8")
        print(name, len(svg))