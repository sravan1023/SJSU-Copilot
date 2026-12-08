import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  FormattingToolbar, FormattingToolbarController, getFormattingToolbarItems,
  useBlockNoteEditor, useEditorState,
} from '@blocknote/react';
import { closeHistory } from '@tiptap/pm/history';
import { CornerDownRight } from 'lucide-react';

const OpenMove = createContext(null);

function hasTextSelection(editor) {
  const { selection } = editor.prosemirrorState;
  return !selection.empty && !('node' in selection);
}

function SelectionToolbar(props) {
  const open = useContext(OpenMove);
  const editor = useBlockNoteEditor();
  const selected = useEditorState({
    editor,
    selector: ({ editor }) => hasTextSelection(editor),
  });
  return (
    <FormattingToolbar {...props}>
      {selected && (
        <button type="button" aria-keyshortcuts="Alt+Shift+M"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-sm hover:bg-bg-hover"
          onMouseDown={(event) => event.preventDefault()} onClick={open}>
          <CornerDownRight size={15} aria-hidden="true" /> Move to section
        </button>
      )}
      {getFormattingToolbarItems(props.blockTypeSelectItems)}
    </FormattingToolbar>
  );
}

function inlineText(items) {
  return items.map((item) => item.text ?? (item.content ? inlineText(item.content) : '')).join('');
}

function moveOptions(editor) {
  if (!hasTextSelection(editor)) return null;
  const { doc, selection: { from, to } } = editor.prosemirrorState;
  const blocks = [];
  doc.nodesBetween(from, to, (node, position) => {
    if (node.type.name !== 'blockContainer') return;
    // Count a block only when its content is selected. A range ending at the
    // very start of the next paragraph leaves that paragraph in place.
    const contentStart = position + 2;
    const contentEnd = contentStart + node.firstChild.content.size;
    if (from >= contentEnd || to <= contentStart) return;
    blocks.push(editor.getBlock(node.attrs.id));
    return false; // Moving a parent also moves its nested blocks.
  });
  if (!blocks.length) return null;
  const excluded = new Set();
  function exclude(block) {
    excluded.add(block.id);
    block.children.forEach(exclude);
  }
  blocks.forEach(exclude);
  const headings = [];
  editor.forEachBlock((block) => {
    if (block.type === 'heading' && !excluded.has(block.id)) {
      headings.push({ id: block.id, title: inlineText(block.content).trim() || 'Untitled heading' });
    }
    return true;
  });
  return { blocks, headings };
}

const isBlankLine = (block) => block.type === 'paragraph' && !block.content.length && !block.children.length;

function moveBlocks(editor, blocks, headingId, newTitle) {
  editor.transact((tr) => {
    closeHistory(tr);
    // A new section goes above a trailing blank line, not below it.
    const last = editor.document.at(-1);
    const heading = headingId ? editor.getBlock(headingId) : editor.insertBlocks(
      [{ type: 'heading', props: { level: 1 }, content: newTitle }], last, isBlankLine(last) ? 'before' : 'after',
    )[0];
    editor.removeBlocks(blocks);
    // Keep the moved material in the heading's own body, before any subsection.
    let anchor = heading;
    let next = editor.getNextBlock(anchor);
    while (next && next.type !== 'heading') {
      if (!editor.getNextBlock(next) && isBlankLine(next)) break;
      anchor = next;
      next = editor.getNextBlock(anchor);
    }
    editor.insertBlocks(blocks, anchor, 'after');
    editor.setTextCursorPosition(blocks.at(-1), 'end');
  });
  // Subsequent typing gets its own undo step, even if it starts immediately.
  editor.transact(closeHistory);
}

function MoveDialog({ options, onMove, onCancel }) {
  const dialog = useRef(null);
  const [destination, setDestination] = useState(options.headings[0]?.id || '');
  const [title, setTitle] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  const field = 'mt-1 w-full rounded-md border border-border-color bg-bg-main px-3 py-2 text-sm text-text-primary';
  return (
    <dialog ref={dialog} aria-labelledby="move-section-title" onCancel={(event) => {
      event.preventDefault();
      onCancel();
    }}
      className="fixed inset-0 m-auto w-[min(24rem,calc(100%-2rem))] max-w-full rounded-xl border border-border-color bg-bg-surface p-5 text-text-primary shadow-xl backdrop:bg-black/35">
      <form onSubmit={(event) => {
        event.preventDefault();
        if (destination || title.trim()) onMove(destination, title.trim());
      }}>
        <h2 id="move-section-title" className="text-lg font-semibold">Move to section</h2>
        <p className="mb-4 mt-1 text-sm text-text-secondary">
          {options.blocks.length === 1 ? 'Moves one whole block' : `Moves ${options.blocks.length} whole blocks`}, including nested items.
        </p>
        {options.headings.length > 0 && <label className="block text-sm">Section
          <select className={field} value={destination} onChange={(event) => setDestination(event.target.value)}
            onKeyDown={(event) => {
              // Browsers don't submit a form on Enter from a select.
              if (event.key !== 'Enter') return;
              event.preventDefault();
              event.currentTarget.form.requestSubmit();
            }}>
            {options.headings.map((heading) => <option key={heading.id} value={heading.id}>{heading.title}</option>)}
            <option value="">New section…</option>
          </select>
        </label>}
        {!destination && <label className="mt-3 block text-sm">New section heading
          <input className={field} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="rounded-md px-3 py-2 text-sm hover:bg-bg-hover" onClick={onCancel}>Cancel</button>
          <button className="rounded-md bg-brand px-4 py-2 text-sm text-on-brand disabled:opacity-40" disabled={!destination && !title.trim()}>Move</button>
        </div>
      </form>
    </dialog>
  );
}

export default function NoteSectionMove({ editor }) {
  const [options, setOptions] = useState(null);
  const [movedTo, setMovedTo] = useState('');
  const open = useCallback(() => setOptions(moveOptions(editor)), [editor]);
  useEffect(() => {
    const element = editor.domElement;
    const onKey = (event) => {
      if (event.altKey && event.shiftKey && event.code === 'KeyM' && !event.isComposing && hasTextSelection(editor)) {
        event.preventDefault();
        open();
      }
    };
    element?.addEventListener('keydown', onKey);
    return () => element?.removeEventListener('keydown', onKey);
  }, [editor, open]);
  useEffect(() => editor.onChange(() => setMovedTo('')), [editor]);
  // The editor can't take focus while the modal dialog is up, so hand it back
  // after the dialog has unmounted.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !options) editor.focus();
    wasOpen.current = !!options;
  }, [editor, options]);
  const dismiss = () => setOptions(null);
  return (
    <OpenMove.Provider value={open}>
      <FormattingToolbarController formattingToolbar={SelectionToolbar} />
      {options && <MoveDialog options={options} onCancel={dismiss} onMove={(id, title) => {
        moveBlocks(editor, options.blocks, id, title);
        setMovedTo(options.headings.find((heading) => heading.id === id)?.title || title);
        dismiss();
      }} />}
      {movedTo && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-4 rounded-lg border border-border-color bg-bg-surface px-4 py-2 text-sm text-text-primary shadow-lg">
          <span className="truncate">Moved to {movedTo}</span>
          <button type="button" className="font-medium text-primary" onClick={() => { editor.undo(); editor.focus(); }}>Undo</button>
        </div>
      )}
    </OpenMove.Provider>
  );
}
