"""Jake's Resume LaTeX export — byte-faithful to the student's own template.

The layout, macros, comments, spacing and blank lines below mirror the .tex
source the student pastes into Overleaf; only the text content varies.
User text is escaped before it reaches LaTeX (raw TeX is never accepted
from the client), with one exception: ``**bold**`` becomes ``\\textbf{}``
so bullets can carry the same emphasis as the original. The PDF path strips
the two pdfTeX-only ATS lines before invoking tectonic, whose engine is
XeTeX.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
from pathlib import Path


class LatexUnavailable(RuntimeError):
    pass


class LatexCompileError(RuntimeError):
    pass


LATEX_SPECIALS = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}


def escape_latex(value) -> str:
    return "".join(LATEX_SPECIALS.get(char, char) for char in str(value or ""))


_BOLD_RE = re.compile(r"\*\*(.+?)\*\*")


def _rich(value) -> str:
    """Escape text but honor **bold** markers as \\textbf{...}."""
    parts = _BOLD_RE.split(str(value or ""))
    out = []
    for index, part in enumerate(parts):
        if index % 2 == 1:
            out.append(r"\textbf{" + escape_latex(part) + "}")
        else:
            out.append(escape_latex(part))
    return "".join(out).strip()


def _url(value: str, email: bool = False) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    if email and not text.lower().startswith("mailto:"):
        text = f"mailto:{text}"
    elif not re.match(r"^(?:https?://|mailto:)", text, re.I):
        text = f"https://{text}"
    return escape_latex(text)


def _text(value) -> str:
    return escape_latex(value).strip()


def _display_url(value: str) -> str:
    """Short link text: strip the scheme and any trailing slash."""
    text = re.sub(r"^https?://", "", str(value or "").strip())
    return escape_latex(text.rstrip("/"))


def _clean_items(items) -> list[str]:
    if not isinstance(items, list):
        return []
    return [str(item).strip() for item in items if str(item).strip()]


def _wrap_bullet(text: str, width: int = 78) -> str:
    """Wrap a bullet line like the original source: first visual line keeps
    the ``  \\item `` indent, continuation lines start at column 0."""
    words = text.split(" ")
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = word if not current else f"{current} {word}"
        if current and len(candidate) > width:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    return "\n".join(lines)


def _header(data: dict) -> str:
    name = _text(data.get("name")) or "Your Name"
    location = _text(data.get("location"))
    availability = _text(data.get("availability"))
    phone = _text(data.get("phone"))
    email = str(data.get("email") or "").strip()
    linkedin = str(data.get("linkedin") or "").strip()
    github = str(data.get("github") or "").strip()
    portfolio = str(data.get("portfolio") or "").strip()

    line1 = " | ".join(part for part in (location, availability) if part)

    items = []
    if phone:
        items.append((phone, True))
    if email:
        items.append((r"\href{" + _url(email, email=True) + "}{" + _text(email) + " }", False))
    if linkedin:
        items.append((r"\href{" + _url(linkedin) + "}{ " + _display_url(linkedin) + " }", False))
    if github:
        items.append((r"\href{" + _url(github) + "}{ " + _display_url(github) + " }", False))
    if portfolio:
        label = _text(data.get("portfolio_label")) or _display_url(portfolio)
        items.append((r"\href{" + _url(portfolio) + "}{" + label + "}", False))

    lines = [
        r"\begin{center}",
        r"    \vspace{-10pt}",
        r"    {\Huge \scshape " + name + r"} \\ \vspace{1pt}",
    ]
    if line1:
        lines.append("    " + line1 + r" \\ \vspace{1pt}")
    if items:
        lines.append(r"    \small ")
        rendered = []
        for index, (text, spaced) in enumerate(items):
            # The phone line keeps a space before its separator (" $|$");
            # link lines attach theirs directly ("}$|$"), exactly as in the
            # student's source. No separator after the final item.
            if index < len(items) - 1:
                text += " $|$" if spaced else "$|$"
            rendered.append(text)
        lines.append("    \\ " + "\n    ".join(rendered))
    lines.append(r"\end{center}")
    lines.append(r"\vspace{-10pt}")
    return "\n".join(lines)


def _summary(data: dict) -> str:
    summary = _rich(data.get("summary"))
    if not summary:
        return ""
    return "\\section{Summary}\n\n{\\small\n" + summary + "\n}"


def _bullets(items) -> str:
    clean = [_rich(item) for item in _clean_items(items)]
    if not clean:
        return ""
    body = "\n\n".join(f"  \\item {_wrap_bullet(item)}" for item in clean)
    return "\\begin{resumeBullets}\n" + body + "\n\\end{resumeBullets}"


def _entry(company: str, dates: str, role: str, location: str) -> str:
    return (
        "\\resumeEntry\n"
        f"  {{{company}}}\n"
        f"  {{{dates}}}\n"
        f"  {{{role}}}\n"
        f"  {{{location}}}"
    )


def _experience(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        company = _text(entry.get("company"))
        role = _text(entry.get("role"))
        if not company and not role:
            continue
        block = _entry(company or role, _text(entry.get("dates")), role if company else "", _text(entry.get("location")))
        bullets = _bullets(entry.get("bullets"))
        if bullets:
            block += "\n\n" + bullets
        blocks.append(block)
    if not blocks:
        return ""
    return "\\section{Experience}\n\n" + "\n\n".join(blocks)


def _project_links(links) -> str:
    lines = []
    for link in links or []:
        if not isinstance(link, dict):
            continue
        url = str(link.get("url") or "").strip()
        if not url:
            continue
        label = _rich(link.get("label")) or _display_url(url)
        lines.append("$|$")
        lines.append(r"\href{" + _url(url) + "}")
        lines.append(r"  {\textcolor{linkblue}{" + label + "}}")
    return "\n".join(lines)


def _projects(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        name = _rich(entry.get("name"))
        if not name:
            continue
        context = _rich(entry.get("context"))
        title = name if not context else name + " -- " + context
        head_lines = ["\\textbf{" + title + "}"]
        links = _project_links(entry.get("links"))
        if links:
            head_lines.append(links)
        dates = _text(entry.get("dates"))
        if dates:
            head_lines.append(r"\hfill\textbf{" + dates + "}")
        block = "\n".join(head_lines)
        bullets = _bullets(entry.get("bullets"))
        if bullets:
            block += "\n\n" + bullets
        blocks.append(block)
    if not blocks:
        return ""
    return "\\section{Projects}\n\n" + "\n\n".join(blocks)


def _education(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        institution = _text(entry.get("institution"))
        degree = _rich(entry.get("degree"))
        if not institution and not degree:
            continue
        block = _entry(
            institution or degree,
            _text(entry.get("dates")),
            degree if institution else "",
            _text(entry.get("location")),
        )
        details = _bullets(entry.get("details"))
        if details:
            block += "\n\n" + details
        blocks.append(block)
    if not blocks:
        return ""
    return "\\section{Education}\n\n" + "\n\n".join(blocks)


def _awards(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        title = _rich(entry.get("title"))
        if not title:
            continue
        org = _text(entry.get("org"))
        year = _text(entry.get("year"))
        head = "\\textbf{" + title + "}"
        if org:
            head += " $|$ \\emph{" + org + "}"
        if year:
            head += "\n" + r"\hfill\textbf{" + year + "}"
        blocks.append(head)
    if not blocks:
        return ""
    return "\\section{Awards}\n\n" + "\n\n".join(blocks)


def _skills(entries) -> str:
    rows = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        items = _rich(entry.get("items"))
        if not items:
            continue
        category = _text(entry.get("category"))
        if category:
            rows.append("\\textbf{" + category + ":}\n" + items)
        else:
            rows.append(items)
    if not rows:
        return ""
    return (
        "\\section{Technical Skills}\n\n"
        "{\\small\n"
        + "\\\\\n\n".join(rows)
        + "\n}"
    )


def _extra_sections(sections) -> str:
    blocks = []
    for section in sections or []:
        if not isinstance(section, dict):
            continue
        heading = _text(section.get("heading"))
        items = [_rich(item) for item in _clean_items(section.get("items"))]
        if not heading or not items:
            continue
        blocks.append(
            f"\\section{{{heading}}}\n\n"
            + "\\begin{resumeBullets}\n"
            + "\n\n".join(f"  \\item {_wrap_bullet(item)}" for item in items)
            + "\n\\end{resumeBullets}"
        )
    return "\n\n".join(blocks)


PREAMBLE = r"""\documentclass[letterpaper,11pt]{article}

\usepackage[
  margin=0.62in,
  top=0.53in,
  bottom=0.50in
]{geometry}

\IfFileExists{sourcesanspro.sty}
  {\usepackage[sfdefault]{sourcesanspro}}
  {\usepackage[scaled=0.95]{helvet}
   \renewcommand{\familydefault}{\sfdefault}}

\usepackage[T1]{fontenc}
\usepackage[english]{babel}
\usepackage{enumitem}
\usepackage{titlesec}
\usepackage[hidelinks]{hyperref}
\usepackage{xcolor}

\input{glyphtounicode}
\pdfgentounicode=1

\definecolor{linkblue}{HTML}{2F80ED}

\pagestyle{empty}
\raggedright
\setlength{\parindent}{0pt}
\urlstyle{same}

\titleformat{\section}
  {\large\bfseries}
  {}
  {0pt}
  {}
  [\titlerule]

\titlespacing*{\section}{0pt}{7pt}{5pt}

\newcommand{\resumeEntry}[4]{%
  \textbf{#1}\hfill\textbf{#2}\\[-1pt]
  {\small #3}\hfill{\small #4}\par
}

\newenvironment{resumeBullets}{%
  \begin{itemize}[
    leftmargin=0.19in,
    topsep=2pt,
    itemsep=1pt,
    parsep=0pt,
    partopsep=0pt
  ]
  \small
}{%
  \end{itemize}
  \vspace{1pt}
}

\begin{document}"""

FOOTER = "\n\\end{document}\n"


def build_jake_tex(data: dict) -> str:
    """Build the student's Jake's Resume document from escaped, structured data.

    Section comments, blank lines and command spacing mirror the student's
    own .tex source; only the text content varies.
    """
    doc = PREAMBLE
    doc += "\n\n%-------------------- HEADER --------------------\n\n"
    doc += _header(data)
    if data.get("summary"):
        doc += "\n\n" + _summary(data)
    if data.get("experience"):
        doc += "\n\n%-------------------- EXPERIENCE --------------------\n\n"
        doc += _experience(data.get("experience"))
    if data.get("projects"):
        doc += "\n\n%-------------------- PROJECTS --------------------\n\n"
        doc += _projects(data.get("projects"))
    if data.get("education"):
        doc += "\n\n%-------------------- EDUCATION --------------------\n\n"
        doc += _education(data.get("education"))
    if data.get("awards"):
        doc += "\n\n%-------------------- AWARDS --------------------\n\n"
        doc += _awards(data.get("awards"))
    if data.get("skills"):
        doc += "\n\n%-------------------- TECHNICAL SKILLS --------------------\n\n"
        doc += _skills(data.get("skills"))
    if data.get("extra_sections"):
        doc += "\n\n" + _extra_sections(data.get("extra_sections"))
    doc += FOOTER
    return doc


def compile_pdf(tex: str, timeout: int = 120) -> bytes:
    """Compile with tectonic. The returned .tex keeps pdfLaTeX's ATS lines; the
    temporary compile copy strips them because tectonic is XeTeX."""
    if not shutil.which("tectonic"):
        raise LatexUnavailable("tectonic is not installed on this server")

    compile_tex = re.sub(r"\\input\{glyphtounicode\}[^\n]*\n?", "", tex)
    compile_tex = re.sub(r"\\pdfgentounicode\s*=\s*\d+[^\n]*\n?", "", compile_tex)

    with tempfile.TemporaryDirectory(prefix="sjsu-resume-") as tmp:
        tex_path = Path(tmp) / "resume.tex"
        tex_path.write_text(compile_tex, encoding="utf-8")
        try:
            result = subprocess.run(
                ["tectonic", "--outdir", tmp, str(tex_path)],
                cwd=tmp,
                capture_output=True,
                text=True,
                timeout=timeout,
            )
        except subprocess.TimeoutExpired as exc:
            raise LatexCompileError("LaTeX compile timed out") from exc

        pdf_path = Path(tmp) / "resume.pdf"
        if result.returncode != 0 or not pdf_path.exists():
            detail = (result.stderr or result.stdout or "unknown LaTeX error").strip()
            raise LatexCompileError(detail[-1600:])
        return pdf_path.read_bytes()
