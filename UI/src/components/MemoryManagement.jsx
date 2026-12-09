import { useEffect, useRef, useState } from 'react';
import { changeMemory, loadMemories } from '../services/memoryService';

const switches = [
  ['saved_memories', 'Saved memories', 'Use and save details you explicitly ask the assistant to remember.'],
  ['learn_from_chats', 'Learn from my chats', 'Let the assistant learn useful details from future chats.'],
  ['reference_chat_history', 'Reference chat history', 'Look back at past chats when you ask about them.'],
];

const inputClass = 'w-full rounded-md border border-border-color bg-bg-input px-3 py-2 text-sm';

export default function MemoryManagement({ features, onOpenSource, projects = [] }) {
  const [data, setData] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState(null);
  const [paste, setPaste] = useState('');
  const [review, setReview] = useState(null);
  const confirmation = useRef(null);
  const active = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    loadMemories(controller.signal).then(setData).catch(() => {
      if (!controller.signal.aborted) setError('Couldn’t load memories. Try again.');
    });
    return () => controller.abort();
  }, [attempt]);

  async function run(action, payload, onSuccess, refresh = true) {
    if (busy) return;
    setBusy(true);
    setError('');
    const signal = active.current?.signal;
    try {
      const result = await changeMemory(action, payload);
      if (signal?.aborted) return;
      onSuccess?.(result);
      if (refresh) setData(await loadMemories(signal));
    } catch (err) {
      if (!signal?.aborted) setError(err.message);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  if (!data) {
    return error ? <div><p role="alert">{error}</p><button className="settings-button" onClick={() => {
      setError('');
      setAttempt(value => value + 1);
    }}>Retry</button></div> : <p role="status">Loading memories…</p>;
  }

  const projectName = id => projects.find(project => project.id === id)?.name ?? 'Project memory';
  const filtered = data.items.filter(item => item.content.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = [
    ['Saved', filtered.filter(item => !item.project_id && item.source !== 'learned')],
    ['Learned', filtered.filter(item => !item.project_id && item.source === 'learned')],
    ...[...new Set(filtered.map(item => item.project_id).filter(Boolean))].map(id =>
      [projectName(id), filtered.filter(item => item.project_id === id)]),
  ];
  const summaries = [
    data.summaries.find(row => !row.project_id) || { project_id: null },
    ...data.summaries.filter(row => row.project_id),
  ];

  return (
    <div className="settings-stack">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <section className="settings-card">
        <h3 className="settings-card-title">Memory controls</h3>
        {switches.filter(([key]) => key === 'saved_memories' ||
          key === 'learn_from_chats' && features.learning ||
          key === 'reference_chat_history' && features.recall).map(([key, title, detail]) => (
          <label key={key} className="settings-row settings-control-row cursor-pointer">
            <span><span className="settings-label" id={key + '-label'}>{title}</span><span id={key + '-help'} className="settings-detail block">{detail}</span></span>
            <input type="checkbox" role="switch" aria-labelledby={key + '-label'} aria-describedby={key + '-help'}
              className="settings-toggle" checked={data.settings[key]} disabled={busy}
              onChange={event => run('settings', { [key]: event.target.checked })} />
          </label>
        ))}
      </section>
      {features.summaries && <section className="settings-card">
        <h3 className="settings-card-title">What I know about you</h3>
        {summaries.map(summary => {
          const key = summary.project_id || 'account';
          return (
            <div className="settings-row space-y-2" key={key}>
              {summary.project_id && <h4 className="settings-label">{projectName(summary.project_id)}</h4>}
              {editor?.key === key ? (
                <form className="space-y-2" onSubmit={event => {
                  event.preventDefault();
                  run('summary', { project_id: summary.project_id, text: editor.text }, () => setEditor(null));
                }}>
                  <textarea aria-label="Your summary text" className={inputClass} rows={3} maxLength={1200} value={editor.text}
                    onChange={event => setEditor({ key, text: event.target.value })} />
                  <button className="settings-button" disabled={busy}>Save</button>
                  <button type="button" className="settings-button ms-2" onClick={() => setEditor(null)}>Cancel</button>
                </form>
              ) : <>
                {summary.user_edited_text && <p className="whitespace-pre-wrap text-sm">{summary.user_edited_text}</p>}
                {!summary.dirty && summary.summary && <p className="whitespace-pre-wrap text-sm">{summary.summary}</p>}
                {!summary.user_edited_text && (summary.dirty || !summary.summary) &&
                  <p className="text-sm text-text-secondary">No summary yet.</p>}
                <button className="settings-button" onClick={() => setEditor({
                  key, text: summary.user_edited_text || (summary.dirty ? '' : summary.summary) || '',
                })}>Edit summary</button>
              </>}
            </div>
          );
        })}
      </section>}
      <section className="settings-card">
        <h3 className="settings-card-title">Manage memories</h3>
        <div className="settings-row settings-control-row">
          <input type="search" aria-label="Search memories" placeholder="Search memories" className={inputClass}
            value={search} onChange={event => setSearch(event.target.value)} />
        </div>
        {filtered.length === 0 && <p className="settings-row text-sm text-text-secondary">{search ? 'No matching memories.' : 'No memories yet.'}</p>}
        {groups.filter(([, items]) => items.length > 0).map(([title, items]) => (
          <section key={items[0].project_id ?? title}>
            <h4 className="settings-row settings-label">{title}</h4>
            <ul>{items.map(item => (
              <li className="settings-row space-y-2" key={item.id}>
                {editor?.key === item.id ? (
                  <form className="space-y-2" onSubmit={event => {
                    event.preventDefault();
                    run('edit', { id: item.id, text: editor.text }, () => setEditor(null));
                  }}>
                    <textarea aria-label="Memory text" className={inputClass} rows={2} maxLength={300} required value={editor.text}
                      onChange={event => setEditor({ key: item.id, text: event.target.value })} />
                    <button className="settings-button" disabled={busy}>Save</button>
                    <button type="button" className="settings-button ms-2" onClick={() => setEditor(null)}>Cancel</button>
                  </form>
                ) : (
                  <div className="settings-control-row">
                    <div>
                      <p className="text-sm [overflow-wrap:anywhere]">{item.content}</p>
                      <p className="settings-detail capitalize">{item.category} · {new Date(item.created_at).toLocaleDateString()}
                        {item.source === 'imported' && ' · Imported'}
                      </p>
                      {item.source_conversation_id && <button type="button" className="text-xs text-primary underline"
                        onClick={() => onOpenSource(item.source_conversation_id, item.project_id)}>From this chat</button>}
                    </div>
                    <div className="flex gap-2">
                      <button className="settings-button" onClick={() => setEditor({ key: item.id, text: item.content })}>Edit</button>
                      <button className="settings-button settings-button-danger" disabled={busy}
                        onClick={() => run('delete', { id: item.id })}>Delete</button>
                    </div>
                  </div>
                )}
              </li>
            ))}</ul>
          </section>
        ))}
        <div className="settings-row">
          <button className="settings-button settings-button-danger" disabled={busy} onClick={() => confirmation.current.showModal()}>Delete all memory</button>
        </div>
      </section>
      {features.import && <section className="settings-card">
        <h3 className="settings-card-title">Import memories</h3>
        <div className="settings-row space-y-3">
          {review === null ? <form className="space-y-2" onSubmit={event => {
            event.preventDefault();
            run('import_draft', { text: paste }, result => { setReview(result.items.map(item => ({ ...item, accepted: false }))); setPaste(''); }, false);
          }}>
            <label className="settings-label" htmlFor="memory-import">Paste memories from another assistant</label>
            <textarea id="memory-import" className={inputClass} rows={4} maxLength={6000} required value={paste} onChange={event => setPaste(event.target.value)} />
            <button className="settings-button" disabled={busy || !paste.trim()}>Review memories</button>
          </form> : <>
            {review.length === 0 && <p className="text-sm">No eligible memories found.</p>}
            {review.map((item, index) => <div key={index} className="flex gap-2">
              <input type="checkbox" aria-label={`Include memory ${index + 1}`} checked={item.accepted} onChange={event =>
                setReview(rows => rows.map((row, i) => i === index ? { ...row, accepted: event.target.checked } : row))} />
              <input className={inputClass} aria-label={`Memory ${index + 1}`} value={item.text} maxLength={300} onChange={event =>
                setReview(rows => rows.map((row, i) => i === index ? { ...row, text: event.target.value } : row))} />
            </div>)}
            <button className="settings-button" disabled={busy || !review.some(item => item.accepted)} onClick={() => run('import', {
              items: review.filter(item => item.accepted).map(({ text, category }) => ({ text, category })),
            }, () => setReview(null))}>Save selected memories</button>
            <button className="settings-button ms-2" onClick={() => setReview(null)}>Cancel</button>
          </>}
        </div>
      </section>}
      <dialog ref={confirmation} aria-labelledby="clear-memory-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border-color bg-bg-surface p-5 text-text-primary backdrop:bg-black/45">
        <h3 id="clear-memory-title" className="font-semibold">Delete all memory?</h3>
        <p className="my-3 text-sm text-text-secondary">This deletes saved and learned memories and their summaries. Your chats stay in history.</p>
        <div className="flex justify-end gap-2">
          <button className="settings-button" autoFocus onClick={() => confirmation.current.close()}>Cancel</button>
          <button className="settings-button settings-button-confirm" disabled={busy}
            onClick={() => run('clear', {}, () => confirmation.current.close())}>Delete all memory</button>
        </div>
      </dialog>
    </div>
  );
}
