"""Jake's Resume LaTeX export.

The template is the standard Jake Gutierrez / sb2nov resume (MIT). User text is
always escaped before it reaches LaTeX; raw TeX is never accepted from the
client. The PDF path strips the two pdfTeX-only ATS lines before invoking
tectonic, whose engine is XeTeX.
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


def _clean_items(items) -> list[str]:
    if not isinstance(items, list):
        return []
    return [str(item).strip() for item in items if str(item).strip()]


def _header(data: dict) -> str:
    name = _text(data.get("name"))
    contact = _text(data.get("contact_line"))
    email = str(data.get("email") or "").strip()
    linkedin = str(data.get("linkedin") or "").strip()
    github = str(data.get("github") or "").strip()

    links = []
    if email:
        links.append(
            r"\href{"
            + _url(email, email=True)
            + r"}{\raisebox{-0.2\height}\faEnvelope\ \underline{"
            + _text(email)
            + r"}}"
        )
    if linkedin:
        display = re.sub(r"^https?://", "", linkedin)
        links.append(
            r"\href{"
            + _url(linkedin)
            + r"}{\raisebox{-0.2\height}\faLinkedin\ \underline{"
            + _text(display)
            + r"}}"
        )
    if github:
        display = re.sub(r"^https?://", "", github)
        links.append(
            r"\href{"
            + _url(github)
            + r"}{\raisebox{-0.2\height}\faGithub\ \underline{"
            + _text(display)
            + r"}}"
        )

    lines = [r"\begin{center}", r"    {\Huge\scshape " + (name or "Your Name") + r"} \\[2pt]"]
    if contact:
        lines.append(r"    \small " + contact + r" \\[1pt]")
    if links:
        lines.append(r"    \small " + " ~ ".join(links))
    lines.append(r"\end{center}")
    return "\n".join(lines)


def _summary(data: dict) -> str:
    summary = _text(data.get("summary"))
    if not summary:
        return ""
    return "\\section{Summary}\n\\small{" + summary + "}\n"


def _education(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        institution = _text(entry.get("institution"))
        degree = _text(entry.get("degree"))
        if not institution and not degree:
            continue
        block = (
            "    \\resumeSubheading\n"
            f"      {{{institution}}}{{{_text(entry.get('location'))}}}\n"
            f"      {{{degree}}}{{{_text(entry.get('dates'))}}}"
        )
        details = _clean_items(entry.get("details"))
        if details:
            block += "\n      \\resumeItemListStart\n"
            block += "\n".join(f"        \\resumeItem{{{_text(item)}}}" for item in details)
            block += "\n      \\resumeItemListEnd"
        blocks.append(block)
    if not blocks:
        return ""
    return (
        "\\section{Education}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd\n"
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
        block = (
            "    \\resumeSubheading\n"
            f"      {{{company or role}}}{{{_text(entry.get('dates'))}}}\n"
            f"      {{{role if company else ''}}}{{{_text(entry.get('location'))}}}"
        )
        bullets = _clean_items(entry.get("bullets"))
        if bullets:
            block += "\n      \\resumeItemListStart\n"
            block += "\n".join(f"        \\resumeItem{{{_text(bullet)}}}" for bullet in bullets)
            block += "\n      \\resumeItemListEnd"
        blocks.append(block)
    if not blocks:
        return ""
    return (
        "\\section{Work Experience}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd\n"
    )


def _projects(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        name = _text(entry.get("name"))
        if not name:
            continue
        context = _text(entry.get("context"))
        label = f"\\textbf{{{name}}}"
        if context:
            label += f" $|$ \\emph{{{context}}}"
        block = (
            "    \\resumeProjectHeading\n"
            f"      {{{label}}}{{{_text(entry.get('dates'))}}}"
        )
        bullets = _clean_items(entry.get("bullets"))
        if bullets:
            block += "\n      \\resumeItemListStart\n"
            block += "\n".join(f"        \\resumeItem{{{_text(bullet)}}}" for bullet in bullets)
            block += "\n      \\resumeItemListEnd"
        blocks.append(block)
    if not blocks:
        return ""
    return (
        "\\section{Personal Projects}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd\n"
    )


def _awards(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        title = _text(entry.get("title"))
        if not title:
            continue
        org = _text(entry.get("org"))
        label = f"\\textbf{{{title}}}"
        if org:
            label += f" $|$ \\emph{{{org}}}"
        blocks.append(
            "    \\resumeProjectHeading\n"
            f"      {{{label}}}{{{_text(entry.get('year'))}}}"
        )
    if not blocks:
        return ""
    return (
        "\\section{Awards \\& Honors}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd\n"
    )


def _skills(entries) -> str:
    lines = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        items = _text(entry.get("items"))
        if not items:
            continue
        category = _text(entry.get("category"))
        prefix = f"\\textbf{{{category}}}{{: }}" if category else ""
        lines.append(f"        {prefix}{{{items}}} \\\\")
    if not lines:
        return ""
    return (
        "\\section{Technical Skills}\n"
        "\\vspace{-7pt}\n"
        "\\begin{itemize}[leftmargin=0.15in, label={}]\n"
        "\\small{\\item{\n"
        + "\n".join(lines)
        + "\n}}\n"
        "\\end{itemize}\n"
    )


def _extra_sections(sections) -> str:
    blocks = []
    for section in sections or []:
        if not isinstance(section, dict):
            continue
        heading = _text(section.get("heading"))
        items = _clean_items(section.get("items"))
        if not heading or not items:
            continue
        blocks.append(
            f"\\section{{{heading}}}\n"
            "  \\resumeSubHeadingListStart\n"
            + "\n".join(f"    \\resumeItem{{{_text(item)}}}" for item in items)
            + "\n  \\resumeSubHeadingListEnd\n"
        )
    return "\n".join(blocks)


PREAMBLE = r"""
%-------------------------
% Jake's Resume — based on Jake Gutierrez / sb2nov resume
% License: MIT
%------------------------
\documentclass[letterpaper,11pt]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{latexsym}
\usepackage[empty]{fullpage}
\usepackage{titlesec}
\usepackage{marvosym}
\usepackage[usenames,dvipsnames]{color}
\usepackage{verbatim}
\usepackage{enumitem}
\usepackage[hidelinks]{hyperref}
\usepackage{fancyhdr}
\usepackage[english]{babel}
\usepackage{tabularx}
\usepackage{fontawesome}
\usepackage{multicol}
\setlength{\multicolsep}{-3.0pt}
\setlength{\columnsep}{-1pt}
\input{glyphtounicode}
\pagestyle{fancy}
\fancyhf{}
\fancyfoot{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}
\addtolength{\oddsidemargin}{-0.6in}
\addtolength{\evensidemargin}{-0.5in}
\addtolength{\textwidth}{1.19in}
\addtolength{\topmargin}{-.7in}
\addtolength{\textheight}{1.4in}
\urlstyle{same}
\raggedbottom
\raggedright
\setlength{\tabcolsep}{0in}
\titleformat{\section}{
  \vspace{-7pt}\scshape\raggedright\large\bfseries
}{}{0em}{}[\color{black}\titlerule \vspace{0pt}]
\pdfgentounicode=1
\newcommand{\resumeItem}[1]{\item\small{{#1 \vspace{-3pt}}}}
\newcommand{\resumeSubheading}[4]{
  \vspace{-3pt}\item
    \begin{tabular*}{1.0\textwidth}[t]{l@{\extracolsep{\fill}}r}
      \textbf{#1} & \textbf{\small #2} \\
      \textit{\small#3} & \textit{\small #4} \\
    \end{tabular*}\vspace{-7pt}
}
\newcommand{\resumeProjectHeading}[2]{
  \vspace{-3pt}\item
    \begin{tabular*}{1.0\textwidth}[t]{l@{\extracolsep{\fill}}r}
      \textbf{#1} & \textbf{\small #2} \\
    \end{tabular*}\vspace{-7pt}
}
\renewcommand\labelitemi{$\vcenter{\hbox{\tiny$\bullet$}}$}
\renewcommand\labelitemii{$\vcenter{\hbox{\tiny$\bullet$}}$}
\newcommand{\resumeSubHeadingListStart}{\begin{itemize}[leftmargin=0.0in, label={}]}
\newcommand{\resumeSubHeadingListEnd}{\end{itemize}}
\newcommand{\resumeItemListStart}{\begin{itemize}}
\newcommand{\resumeItemListEnd}{\end{itemize}\vspace{0pt}}
\begin{document}
"""

FOOTER = "\n\\end{document}\n"


def build_jake_tex(data: dict) -> str:
    """Build a complete Jake's Resume document from escaped, structured data."""
    body = [
        _header(data),
        _summary(data),
        _education(data.get("education")),
        _experience(data.get("experience")),
        _projects(data.get("projects")),
        _awards(data.get("awards")),
        _skills(data.get("skills")),
        _extra_sections(data.get("extra_sections")),
    ]
    return PREAMBLE + "\n".join(part for part in body if part) + FOOTER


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
