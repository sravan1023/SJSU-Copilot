import { useCallback, useEffect, useRef, useState } from 'react';
import { exportMarkdown, exportPdf } from './noteExport';

/**
 * Export actions for the notes pages, with a one-line `status` to show while a
 * PDF is made (the first one downloads the compiler) or when it fails.
 */
export function useNoteExport() {
  const [status, setStatus] = useState('');
  const busy = useRef(false);

  useEffect(() => {
    if (!status || status === 'Preparing PDF…') return undefined;
    const timer = setTimeout(() => setStatus(''), 6000);
    return () => clearTimeout(timer);
  }, [status]);

  const pdf = useCallback(async (notes, title) => {
    if (busy.current) return;
    busy.current = true;
    setStatus('Preparing PDF…');
    try {
      await exportPdf(notes, title);
      setStatus('');
    } catch (err) {
      console.warn('PDF export failed:', err?.message || err);
      setStatus('Couldn’t make the PDF. Check your connection and try again.');
    } finally {
      busy.current = false;
    }
  }, []);

  const markdown = useCallback((note) => {
    try {
      exportMarkdown(note);
    } catch (err) {
      console.warn('Markdown export failed:', err?.message || err);
      setStatus('Couldn’t export the note.');
    }
  }, []);

  return { status, pdf, markdown };
}
