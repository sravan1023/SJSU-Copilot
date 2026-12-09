import { useEffect, useRef, useState } from 'react';
import ServiceHeader from './ServiceHeader';
import UserProfile from './UserProfile';
import BehaviorSettings from './BehaviorSettings';
import PreferenceSelect from './PreferenceSelect';
import MemoryManagement from './MemoryManagement';
import AccountDataControls from './AccountDataControls';
import SecuritySettings from './SecuritySettings';
import HelpSettings from './HelpSettings';
import { CHAT_MODES } from '../services/chatPreferences';
import './Settings.css';

const sections = [
  { id: 'profile', capability: 'profile', title: 'Profile', description: 'Manage your personal and campus details.' },
  { id: 'personalization', capability: 'personalization', title: 'Personalization' },
  { id: 'memory', capability: 'memory', title: 'Memory', description: 'Review what the assistant remembers across your chats and projects.' },
  { id: 'data', capability: 'accountDeletion', title: 'Data controls', description: 'Download your data or permanently delete your chats or account.' },
  { id: 'security', capability: 'securitySettings', title: 'Security', description: 'Review your sign-in details and manage your sessions.' },
  { id: 'help', capability: 'helpSettings', title: 'Help & about' },
];

function Personalization({ preferences, onPreference, overrides, onUpdate, onClear }) {
  const toggles = [
    ['enterToSend', 'Enter to send', preferences.enterToSend ? 'Shift + Enter adds a new line.' : 'Ctrl + Enter or ⌘ + Enter sends a message.'],
    ['showSuggestions', 'Suggested questions', 'Show starter prompts in a new chat.'],
  ];

  return (
    <BehaviorSettings overrides={overrides} onUpdate={onUpdate} onClear={onClear}>
      <PreferenceSelect id="default-chat-mode" label="Default answer mode" value={preferences.mode}
        onChange={value => onPreference('mode', value)}>
        {Object.entries(CHAT_MODES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </PreferenceSelect>
      {toggles.map(([key, label, description]) => (
        <label className="preference-row preference-switch-row" key={key} htmlFor={key}>
          <span>
            <span id={`${key}-label`}>{label}</span>
            <span className="preference-hint" id={`${key}-description`}>{description}</span>
          </span>
          <input id={key} className="settings-toggle" type="checkbox" role="switch"
            aria-labelledby={`${key}-label`} aria-describedby={`${key}-description`} checked={preferences[key]}
            onChange={event => onPreference(key, event.target.checked)} />
        </label>
      ))}
    </BehaviorSettings>
  );
}

export default function Settings({
  onBack, capabilities, user, audience, appRole, onProfileChange,
  memoryFeatures, initialSection, onOpenMemorySource, projects,
  behaviorSettings, onUpdateBehavior, onClearBehavior, chatPreferences,
  onChatPreference, dataControls, onSignOut,
}) {
  const available = sections.filter(({ capability }) => capabilities[capability]);
  const [selection, setSelection] = useState(initialSection);
  const selected = available.find(({ id }) => id === selection)?.id ?? available[0]?.id;
  const page = useRef(null);

  useEffect(() => { page.current?.focus(); }, []);

  const selectSection = (id) => {
    setSelection(id);
    page.current?.scrollTo({ top: 0 });
  };

  return (
    <main className="settings-page" data-section={selected} ref={page} tabIndex={-1} aria-labelledby="settings-title">
      <header className="settings-navigation">
        <div className="settings-width">
          <ServiceHeader onBack={onBack} kicker={capabilities.profile ? 'Your account' : 'Guest session'}
            title="Settings" titleId="settings-title" tabLabel="Settings sections" keyboardTabs
            tabs={available.map(({ id, title: label }) => ({
              id, label, idAttr: `settings-tab-${id}`, controls: `settings-panel-${id}`,
              active: id === selected, onClick: () => selectSection(id),
            }))} />
        </div>
      </header>
      <div className="settings-width settings-content">
          {available.map(({ id, title: label, description }) => (
            <section key={id} id={`settings-panel-${id}`} role="tabpanel" aria-labelledby={`settings-tab-${id}`}
              hidden={id !== selected} tabIndex={id === selected ? 0 : undefined}>
              <div className={id === 'personalization' ? 'sr-only' : 'settings-panel-heading'}>
                <h2>{label}</h2>
                {description && <p>{description}</p>}
              </div>
              {id === 'profile' && <UserProfile user={user} audience={audience} appRole={appRole} onProfileChange={onProfileChange} />}
              {id === selected && id === 'personalization' && (
                <Personalization preferences={chatPreferences} onPreference={onChatPreference}
                  overrides={behaviorSettings} onUpdate={onUpdateBehavior} onClear={onClearBehavior} />
              )}
              {id === selected && id === 'memory' && <MemoryManagement features={memoryFeatures} onOpenSource={onOpenMemorySource} projects={projects} />}
              {id === selected && id === 'data' && <AccountDataControls user={user} onMemory={capabilities.memory ? () => {
                selectSection('memory');
                document.getElementById('settings-tab-memory')?.focus();
              } : undefined} {...dataControls} />}
              {id === selected && id === 'security' && <SecuritySettings user={user} appRole={appRole} onSignOut={onSignOut} />}
              {id === selected && id === 'help' && <HelpSettings />}
            </section>
          ))}
      </div>
    </main>
  );
}
