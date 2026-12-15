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
    "bernstein": r"B(t)=\sum_{i=0}^{3}{3\choose i}(1-t)^{3-i}t^iP_i,\quad 0\leq t\leq1",
    "forward-difference": r"\Delta_1=bh+ch^2+dh^3,\quad\Delta_2=2ch^2+6dh^3,\quad\Delta_3=6dh^3",
    "chord-contact": r"s=\frac{(r-p)\times v}{u\times v},\quad t=\frac{(r-p)\times u}{u\times v}",
    "contact-residual": r"\|A(t)-B(u)\|_\infty\leq\epsilon_A+\epsilon_B",
    "conditioning": r"J=[A'(t),-B'(u)],\quad |\det J|=\|A'\|\,\|B'\|\,|\sin\theta|",
    "correction-bound": r"\|B_{\rm new}-B\|_\infty\leq\max(\|\delta_0\|_\infty,\|\delta_1\|_\infty)",
    "green-area": r"A=\frac12\oint(x\,dy-y\,dx)=\frac12\sum_{\rm edges}\sum_{i=0}^3\sum_{j=1}^3\frac{j(C_i\times C_j)}{i+j}",
    "winding": r"w(L(e))-w(R(e))=\mu(e),\quad m_i=[w_i\ne0]\ {\rm or}\ [w_i\bmod 2\ne0]",
    "euler": r"V-E+F=1+C",
    "area-identities": r"|A\cup B|+|A\cap B|=|A|+|B|,\quad |A\triangle B|=|A\cup B|-|A\cap B|",
    "resultant": r"R_A(t)={\rm Res}_u\big(A_x(t)-B_x(u),\,A_y(t)-B_y(u)\big)",
    "sturm": r"S_0=R/\gcd(R,R'),\quad S_1=S_0',\quad S_{k+1}=-{\rm rem}(S_{k-1},S_k)",
    "root-count": r"N_{(a,b]}=V(a)-V(b)",
    "dyadic-hull": r"8L=\left(8P_0,\ 4(P_0+P_1),\ 2(P_0+2P_1+P_2),\ P_0+3P_1+3P_2+P_3\right)",
    "miranda": r"g_1(0,u)<0\leq g_1(1,u),\quad g_2(t,0)<0\leq g_2(t,1)",
    "jacobian": r"\inf G_{11}>\sup|G_{12}|,\quad\inf G_{22}>\sup|G_{21}|,\quad G=Dg",
    "grid-area": r"2A_{\rm grid}=\sum_i(x_i y_{i+1}-y_i x_{i+1}),\quad A=\frac{g^2}{2}(2A_{\rm grid})",
    "stroke-length": r"\ell(B)\leq\sum_{i=0}^{2}\|P_{i+1}-P_i\|_2",
    "stroke-cap": r"A_{\rm butt}=Lw,\quad A_{\rm square}=Lw+w^2,\quad A_{\rm round}=Lw+\pi w^2/4",
    "materialization": r"Q(x)=q\left\{\begin{array}{ll}\lceil x/q\rceil&x<0\\ \lfloor x/q+1/2\rfloor&x\geq0\end{array}\right.,\quad q=2^{-14}",
    "binary32": r"2^e\leq |x|<2^{e+1}\ \Longrightarrow\ {\rm ulp}_{32}(x)=2^{e-23}",
    "fracture": r"S_\pm=S\cap\{p:\ \pm(n\cdot p-d)\geq0\},\quad n=\frac{(1,-1,0)}{\sqrt{2}},\quad d=-10",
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