import { ChevronDown } from 'lucide-react';

export default function PreferenceSelect({ id, label, value, onChange, disabled, description, children }) {
  return (
    <div className="preference-row">
      <div>
        <label htmlFor={id}>{label}</label>
        {description && <p id={`${id}-hint`}>{description}</p>}
      </div>
      <div className="preference-select">
        <select id={id} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
          aria-describedby={description ? `${id}-hint` : undefined}>
          {children}
        </select>
        <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
      </div>
    </div>
  );
}
