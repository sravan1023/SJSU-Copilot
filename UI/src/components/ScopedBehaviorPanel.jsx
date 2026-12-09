import { useState } from 'react';
import { X } from 'lucide-react';
import BehaviorSettings from './BehaviorSettings';

/**
 * Slide-over for a project's (or a chat's) answer style. Anything left on
 * Default inherits from the user's Settings.
 *
 *   scopedBehavior - the override row for this scope (null = none)
 *   onSave         - (updates) => Promise, writes values
 *   onClear        - (fields) => Promise, returns fields to Default
 *   onDelete       - () => Promise, removes the whole override
 */
export default function ScopedBehaviorPanel({ open, onClose, scope, scopeLabel, scopedBehavior, onSave, onClear, onDelete }) {
  const [deleting, setDeleting] = useState(false);
  if (!open) return null;

  const hasOverride = scopedBehavior != null && Object.keys(scopedBehavior).length > 0;
  const where = scope === 'project' ? 'Project' : 'Chat';

  const removeAll = async () => {
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-[#1C1B18]/35 transition-opacity" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scoped-behavior-title"
        className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-lg flex-col border-l border-border-color bg-bg-main shadow-[-12px_0_40px_-16px_rgba(28,27,24,0.35)]"
      >
        <div aria-hidden="true">
          <div className="h-1 bg-brand" />
          <div className="h-[3px] bg-sjsu-gold" />
        </div>
        <div className="flex items-start justify-between gap-4 border-b border-border-color px-7 pt-5 pb-4">
          <div className="min-w-0">
            <p className="kicker">{where} personalization</p>
            <h2 id="scoped-behavior-title" className="mt-1 truncate font-display text-[28px] font-semibold leading-tight text-text-primary">
              {scopeLabel || 'Untitled'}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1.5 text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-7 py-6">
          <BehaviorSettings
            stacked
            overrides={scopedBehavior || {}}
            onUpdate={onSave}
            onClear={onClear}
            autoLabel="Default"
            autoTitle="Same as your Settings"
          />
        </div>

        {hasOverride && (
          <div className="flex items-center justify-end border-t border-border-color px-7 py-4">
            <button
              onClick={removeAll}
              disabled={deleting}
              className="text-sm font-medium text-danger transition-colors hover:underline disabled:opacity-50"
            >
              {deleting ? 'Resetting…' : `Reset ${where.toLowerCase()} to Default`}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
