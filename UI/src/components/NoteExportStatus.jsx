/** One line at the bottom of a notes page while a PDF is made, or when it fails. */
export default function NoteExportStatus({ status }) {
  if (!status) return null;
  return (
    <div role="status"
      className="fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg border border-border-color bg-bg-surface px-4 py-2 text-sm text-text-primary shadow-lg">
      {status}
    </div>
  );
}
