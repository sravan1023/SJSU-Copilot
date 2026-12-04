"""Jake's Resume LaTeX export, matching resumezip's Jake's template.

Structure, section order, macros and typography follow resumezip's
``lib/latex/templates/jake.ts`` (MIT), which ports Jake Gutierrez's resume
(https://github.com/jakegut/resume, MIT). The app's visual styling is separate;
this module only produces the document.

User text is escaped before it reaches LaTeX; ``**bold**`` becomes
``\\textbf{...}``. The compile is XeTeX via tectonic, which takes the New
Computer Modern branch of the preamble.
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


_MARK_RE = re.compile(r"(\*\*.+?\*\*|__.+?__|\*[^*\n]+?\*)")


def _rich(value) -> str:
    """Escape text, honoring resumezip-style marks: **bold**, *italic*,
    __underline__. No nesting; markers are literal when unmatched."""
    out = []
    for part in _MARK_RE.split(str(value or "")):
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            out.append(r"\textbf{" + escape_latex(part[2:-2]) + "}")
        elif part.startswith("__") and part.endswith("__") and len(part) > 4:
            out.append(r"\underline{" + escape_latex(part[2:-2]) + "}")
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            out.append(r"\textit{" + escape_latex(part[1:-1]) + "}")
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


def _underlined_link(url: str, label: str, email: bool = False) -> str:
    return r"\href{" + _url(url, email=email) + r"}{\underline{" + label + "}}"


def _header(data: dict) -> str:
    name = _rich(data.get("name"))
    location = _rich(data.get("location"))
    availability = _rich(data.get("availability"))
    phone = _rich(data.get("phone"))
    email = str(data.get("email") or "").strip()
    linkedin = str(data.get("linkedin") or "").strip()
    github = str(data.get("github") or "").strip()
    portfolio = str(data.get("portfolio") or "").strip()

    contacts = []
    first_line = " $|$ ".join(part for part in (location, availability) if part)
    if first_line:
        contacts.append(first_line)
    if phone:
        contacts.append(phone)
    if email:
        contacts.append(_underlined_link(email, _text(email), email=True))
    if linkedin:
        contacts.append(_underlined_link(linkedin, _display_url(linkedin)))
    if portfolio:
        label = _rich(data.get("portfolio_label")) or _display_url(portfolio)
        contacts.append(_underlined_link(portfolio, label))
    if github:
        contacts.append(_underlined_link(github, _display_url(github)))

    lines = [r"\begin{center}"]
    if name:
        ending = r" \\ \vspace{1pt}" if contacts else ""
        lines.append(r"    \textbf{\Huge \scshape " + name + "}" + ending)
    if contacts:
        joined = f" $|$\n    ".join(contacts)
        if name:
            lines.append("    \\small " + joined)
        else:
            lines.append("    \\small " + joined)
    lines.append(r"\end{center}")
    return "\n".join(lines)


def _text_block(text: str) -> str:
    if not text:
        return ""
    return "  \\resumeTextStart\n    " + text + "\n  \\resumeTextEnd"


def _item_list(items) -> str:
    clean = [_rich(item) for item in _clean_items(items)]
    if not clean:
        return ""
    body = "\n".join(f"        \\resumeItem{{{item}}}" for item in clean)
    return "      \\resumeItemListStart\n" + body + "\n      \\resumeItemListEnd"


def _subheading(top_left: str, top_right: str, bottom_left: str, bottom_right: str, items) -> str:
    block = (
        "    \\resumeSubheading\n"
        f"      {{{top_left}}}{{{top_right}}}\n"
        f"      {{{bottom_left}}}{{{bottom_right}}}"
    )
    item_list = _item_list(items)
    if item_list:
        block += "\n" + item_list
    return block


def _summary(data: dict) -> str:
    summary = _rich(data.get("summary"))
    if not summary:
        return ""
    return "\\section{Summary}\n" + _text_block(summary)


def _education(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        institution = _rich(entry.get("institution"))
        degree = _rich(entry.get("degree"))
        if not institution and not degree:
            continue
        blocks.append(
            _subheading(
                institution or degree,
                _text(entry.get("dates")),
                degree if institution else "",
                _text(entry.get("location")),
                entry.get("details"),
            )
        )
    if not blocks:
        return ""
    return (
        "\\section{Education}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd"
    )


def _experience(entries, heading: str = "Experience", organization_first: bool = False) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        role = _rich(entry.get("role"))
        company = _rich(entry.get("company"))
        if not role and not company:
            continue
        top_left = company if organization_first else (role or company)
        bottom_left = role if organization_first else (company if role else "")
        blocks.append(
            _subheading(
                top_left,
                _text(entry.get("dates")),
                bottom_left,
                _text(entry.get("location")),
                entry.get("bullets"),
            )
        )
    if not blocks:
        return ""
    return (
        f"\\section{{{heading}}}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd"
    )


def _project_header(entry: dict) -> str:
    parts = []
    name = _rich(entry.get("name"))
    if name:
        parts.append(r"\textbf{" + name + "}")
    context = _rich(entry.get("context"))
    if context:
        parts.append(r"\emph{" + context + "}")
    for link in entry.get("links") or []:
        if not isinstance(link, dict):
            continue
        url = str(link.get("url") or "").strip()
        if not url:
            continue
        label = _rich(link.get("label")) or _display_url(url)
        parts.append(_underlined_link(url, label))
    return " $|$ ".join(parts)


def _projects(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        header = _project_header(entry)
        if not header:
            continue
        block = (
            "    \\resumeProjectHeading\n"
            f"      {{{header}}}{{{_text(entry.get('dates'))}}}"
        )
        item_list = _item_list(entry.get("bullets"))
        if item_list:
            block += "\n" + item_list
        blocks.append(block)
    if not blocks:
        return ""
    return (
        "\\section{Projects}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd"
    )


def _skills(entries) -> str:
    rows = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        items = _rich(entry.get("items"))
        if not items:
            continue
        category = _rich(entry.get("category"))
        prefix = r"\textbf{" + category + ":}" if category else ""
        rows.append(f"    {prefix} {{{items}}}".replace("  ", " "))
    if not rows:
        return ""
    return (
        "\\section{Skills}\n"
        "  \\resumeTextStart\\small\n"
        + " \\\\\n".join(rows)
        + "\n  \\resumeTextEnd"
    )


def _publications(entries) -> str:
    items = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        text = _rich(entry.get("text"))
        if not text:
            continue
        links = []
        for link in entry.get("links") or []:
            if not isinstance(link, dict):
                continue
            url = str(link.get("url") or "").strip()
            if url:
                links.append(_underlined_link(url, _rich(link.get("label")) or _display_url(url)))
        if links:
            text += " " + " ".join(links)
        items.append("    \\item " + text)
    if not items:
        return ""
    return (
        "\\section{Publications}\n"
        "  \\begin{enumerate}[label={[\\arabic*]}, widest=2, align=left, leftmargin=*, labelindent=0.15in, itemsep=2pt, before=\\small]\n"
        + "\n".join(items)
        + "\n  \\end{enumerate}"
    )


def _interests(text: str) -> str:
    value = _rich(text)
    if not value:
        return ""
    return "\\section{Interests}\n" + _text_block(value)


def _awards(entries) -> str:
    blocks = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        title = _rich(entry.get("title"))
        if not title:
            continue
        org = _rich(entry.get("org"))
        label = r"\textbf{" + title + "}" + (f", {org}" if org else "")
        blocks.append(
            "    \\resumeProjectHeading\n"
            f"      {{{label}}}{{{_text(entry.get('year'))}}}"
        )
    if not blocks:
        return ""
    return (
        "\\section{Awards \\& Certifications}\n"
        "  \\resumeSubHeadingListStart\n"
        + "\n\n".join(blocks)
        + "\n  \\resumeSubHeadingListEnd"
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
        item_list = "\n".join(f"        \\resumeItem{{{item}}}" for item in items)
        blocks.append(
            f"\\section{{{heading}}}\n"
            "  \\resumeSubHeadingListStart\n"
            "    \\item\n"
            "      \\resumeItemListStart\n"
            + item_list
            + "\n      \\resumeItemListEnd\n"
            "  \\resumeSubHeadingListEnd"
        )
    return "\n\n".join(blocks)


def _preamble(data: dict) -> str:
    title = _text(data.get("name")) or "Resume"
    return r"""%-------------------------
% Resume in LaTeX, from resumezip
% Based on Jake's Resume: https://github.com/jakegut/resume
% Author: Jake Gutierrez
% License: MIT
%-------------------------

\documentclass[letterpaper,11pt]{article}

\usepackage{iftex}
\ifPDFTeX
  \usepackage[T1]{fontenc}
\fi
\ifPDFTeX
  \usepackage{lmodern}
  % Latin Modern has no bold small capitals, which the name is set in, so it
  % borrows the EC fonts' (cm-super), which match it.
  \input{t1lmr.fd}
  \DeclareFontShape{T1}{lmr}{bx}{sc}{<->ssub*cmr/bx/sc}{}
\else
  % XeLaTeX or LuaLaTeX: New Computer Modern, as resumezip's Jake's is set in.
  \usepackage{newcomputermodern}
\fi
\usepackage[margin=0.5in, left=0.4in, right=0.4in]{geometry}
\usepackage{latexsym}
\usepackage{titlesec}
\usepackage{marvosym}
\usepackage[usenames,dvipsnames]{color}
\usepackage{verbatim}
\usepackage{enumitem}
\usepackage{fancyhdr}
\usepackage[english]{babel}
\usepackage{tabularx}
\usepackage[hidelinks]{hyperref}
\hypersetup{pdftitle={""" + title + r"""}}
\urlstyle{same}
\ifPDFTeX
  \input{glyphtounicode}
  \pdfgentounicode=1
  \pdfinterwordspaceon
\fi
\ifXeTeX
  \XeTeXgenerateactualtext=1
\fi

\pagestyle{fancy}
\fancyhf{} % clear all header and footer fields
\fancyfoot{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}

% Text sizes and line spacing, as Fine-tune sets them
\renewcommand{\normalsize}{\fontsize{11bp}{13.6bp}\selectfont}
\renewcommand{\small}{\fontsize{10bp}{12bp}\selectfont}
\renewcommand{\large}{\fontsize{12bp}{14bp}\selectfont}
\renewcommand{\Huge}{\fontsize{24.88bp}{30bp}\selectfont}
\normalsize

\raggedbottom
\raggedright
\setlength{\tabcolsep}{0in}

% Sections formatting
\titleformat{\section}{
  \vspace{-4bp}\scshape\raggedright\large
}{}{0em}{}[\color{black}\titlerule \vspace{-5bp}]
% titlesec's own spaces around a section title (3.5ex and 2.3ex), in points
\titlespacing*{\section}{0pt}{16.5bp plus 4.7bp minus 0.9bp}{10.8bp plus 0.9bp}

%-------------------------
% Custom commands
\newcommand{\resumeItem}[1]{
  \item\small{
    {#1 \vspace{-2bp}}
  }
}

% A line with one part on the left and one on the right. Jake's uses
% tabular*, where a long left part runs into the right one; here it wraps.
\newcolumntype{L}{>{\raggedright\arraybackslash}X}

\newcommand{\resumeSubheading}[4]{
  \vspace{-2bp}\item
    \begin{tabularx}{0.97\textwidth}[t]{L@{\hspace{0.8em}}r}
      \textbf{#1} & #2 \\
      \textit{\small#3} & \textit{\small #4} \\
    \end{tabularx}\vspace{-7bp}
}

\newcommand{\resumeSubSubheading}[2]{
    \item
    \begin{tabularx}{0.97\textwidth}{L@{\hspace{0.8em}}r}
      \textit{\small#1} & \textit{\small #2} \\
    \end{tabularx}\vspace{-7bp}
}

\newcommand{\resumeProjectHeading}[2]{
    \item
    \begin{tabularx}{0.97\textwidth}{L@{\hspace{0.8em}}r}
      \small#1 & #2 \\
    \end{tabularx}\vspace{-7bp}
}

\newcommand{\resumeSubItem}[1]{\resumeItem{#1}\vspace{-4bp}}

\renewcommand\labelitemii{$\vcenter{\hbox{\tiny$\bullet$}}$}

\newcommand{\resumeSubHeadingListStart}{\begin{itemize}[leftmargin=0.15in, label={}]}
\newcommand{\resumeSubHeadingListEnd}{\end{itemize}}
\newcommand{\resumeItemListStart}{\begin{itemize}}
\newcommand{\resumeItemListEnd}{\end{itemize}\vspace{-5bp}}

% Paragraphs, as the summary's, in from the margin as entries are.
\newcommand{\resumeTextStart}{\begin{itemize}[leftmargin=0.15in, label={}, parsep=0.6em]\item\relax}
\newcommand{\resumeTextEnd}{\end{itemize}}

%-------------------------------------------
%%%%%%  RESUME STARTS HERE  %%%%%%%%%%%%%%%%%%%%%%%%%%%%

\begin{document}
"""


def build_jake_tex(data: dict) -> str:
    """Build resumezip's Jake's Resume document from escaped data."""
    body = [_header(data)]
    if data.get("summary"):
        body.append(_summary(data))
    if data.get("education"):
        body.append(_education(data.get("education")))
    if data.get("experience"):
        body.append(_experience(data.get("experience")))
    if data.get("projects"):
        body.append(_projects(data.get("projects")))
    if data.get("publications"):
        body.append(_publications(data.get("publications")))
    if data.get("skills"):
        body.append(_skills(data.get("skills")))
    if data.get("leadership"):
        body.append(_experience(data.get("leadership"), heading="Leadership", organization_first=True))
    if data.get("volunteer"):
        body.append(_experience(data.get("volunteer"), heading="Volunteer", organization_first=True))
    if data.get("awards"):
        body.append(_awards(data.get("awards")))
    if data.get("interests"):
        body.append(_interests(data.get("interests")))
    if data.get("extra_sections"):
        body.append(_extra_sections(data.get("extra_sections")))
    return _preamble(data) + "\n" + "\n\n".join(part for part in body if part) + "\n\n\\end{document}\n"


def compile_pdf(tex: str, timeout: int = 120) -> bytes:
    """Compile the .tex with tectonic (XeTeX)."""
    if not shutil.which("tectonic"):
        raise LatexUnavailable("tectonic is not installed on this server")

    with tempfile.TemporaryDirectory(prefix="sjsu-resume-") as tmp:
        tex_path = Path(tmp) / "resume.tex"
        tex_path.write_text(tex, encoding="utf-8")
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
