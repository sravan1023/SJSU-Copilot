// Public API for in-browser Typst PDFs. One worker is kept for the session;
// requests are serialized inside it, and this side matches replies to callers
// by id.
let worker = null;
let nextId = 1;
const pending = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./typstWorker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (event) => {
      const { id, pdf, error } = event.data;
      const request = pending.get(id);
      if (!request) return;
      pending.delete(id);
      if (error) request.reject(new Error(error));
      else request.resolve(new Uint8Array(pdf));
    });
    worker.addEventListener('error', (event) => {
      const error = new Error(event.message || 'The Typst compiler failed to start');
      for (const request of pending.values()) request.reject(error);
      pending.clear();
      worker?.terminate();
      worker = null;
    });
  }
  return worker;
}

/** `template` is 'resume' (the default) or 'note'. */
export function compileTypstPdf(data, template = 'resume') {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, data, template });
  });
}
