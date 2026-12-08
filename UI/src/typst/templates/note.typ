// Notes as a PDF. The note is mapped into the compiler as /note.json by
// typstWorker.js, after noteExport.js has turned it into plain data:
//
//   { title, notes: [{ title, folder, updated, nodes }] }
//
// Every string in it is the person's text, printed as text and never read as
// Typst markup, so a note cannot run code here.

#let data = json("/note.json")

#set document(title: data.title)
#set page(paper: "us-letter", margin: (x: 1in, y: 0.9in), numbering: "1", number-align: center)
#set text(font: "New Computer Modern", size: 11pt, lang: "en")
#set par(justify: false, leading: 0.65em, spacing: 1em)
// Markers the loaded font has (Typst's default second one, ‣, isn't in it).
#set list(marker: ([•], [–], [•], [–]), indent: 0.4em, body-indent: 0.5em, spacing: 0.6em)
#set enum(indent: 0.4em, body-indent: 0.5em, spacing: 0.6em)
// Only New Computer Modern is loaded; code is set in it too, a little smaller.
#show raw: set text(font: "New Computer Modern", size: 0.95em)
#show link: set text(fill: rgb("#1a4f8b"))
#show heading: set text(weight: "bold")
#show heading: set block(above: 1.3em, below: 0.65em)
#show heading.where(level: 1): set text(size: 16pt)
#show heading.where(level: 2): set text(size: 13.5pt)
#show heading: set heading(numbering: none, outlined: false)

// Styled runs of text, as the editor showed them.
#let rich(runs) = if runs.len() == 0 { [] } else {
  runs.map(r => {
    let body = if r.code {
      box(fill: luma(238), inset: (x: 2pt), outset: (y: 2pt), radius: 2pt, raw(r.text))
    } else { [#r.text] }
    if r.italic { body = emph(body) }
    if r.bold { body = strong(body) }
    if r.strike { body = strike(body) }
    if r.underline { body = underline(body) }
    if r.link != "" { body = link(r.link, body) }
    body
  }).join()
}

#let checkbox(checked) = box(
  width: 0.7em, height: 0.7em, baseline: 0.05em, radius: 1.5pt, stroke: 0.6pt + luma(90),
  fill: if checked { luma(90) } else { none },
)

#let render(nodes) = for n in nodes {
  if n.kind == "heading" {
    heading(level: n.level, rich(n.runs))
  } else if n.kind == "paragraph" {
    par(rich(n.runs))
  } else if n.kind == "quote" {
    block(inset: (left: 0.9em, y: 0.2em), stroke: (left: 1.5pt + luma(170)), rich(n.runs))
  } else if n.kind == "code" {
    block(fill: luma(244), inset: 0.75em, radius: 3pt, width: 100%, raw(n.text, block: true))
  } else if n.kind == "list" {
    let items = n.items.map(it => { rich(it.runs); render(it.children) })
    if n.style == "number" {
      enum(start: n.start, ..items)
    } else if n.style == "check" {
      for (it, body) in n.items.zip(items) {
        block(above: 0.6em, below: 0.6em, grid(columns: (1.3em, 1fr), checkbox(it.checked), body))
      }
    } else {
      list(..items)
    }
  } else if n.kind == "table" {
    table(
      columns: n.columns,
      stroke: 0.5pt + luma(175),
      inset: 6pt,
      ..n.rows.enumerate().map(((i, row)) =>
        row.map(cell => if i < n.header { strong(rich(cell)) } else { rich(cell) })).flatten(),
    )
  } else if n.kind == "indent" {
    pad(left: 1.5em, render(n.children))
  }
}

#for (i, note) in data.notes.enumerate() {
  if i > 0 { pagebreak() }
  if note.folder != "" {
    text(size: 9pt, fill: luma(100), note.folder)
    v(0.1em)
  }
  block(below: 0.75em, text(size: 22pt, weight: "bold", note.title))
  if note.updated != "" { text(size: 9pt, fill: luma(100), "Last edited " + note.updated) }
  v(1em)
  render(note.nodes)
}
