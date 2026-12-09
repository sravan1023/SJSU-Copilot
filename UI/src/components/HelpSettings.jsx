import { ArrowUpRight } from 'lucide-react';
import { APP_VERSION, SUPPORT_URL } from '../services/buildInfo';
import ProjectNotice from './ProjectNotice';

export default function HelpSettings() {
  return (
    <section className="settings-card" aria-labelledby="settings-project-title">
      <h3 id="settings-project-title" className="settings-card-title">About SJSU Student Support</h3>
      <div className="settings-row">
        <ProjectNotice />
        <p className="settings-detail mt-3">App version <span className="font-mono">{APP_VERSION}</span></p>
      </div>
      <div className="settings-row flex flex-wrap gap-2">
        <a className="settings-button" href="/privacy" target="_blank" rel="noopener noreferrer">
          Privacy <ArrowUpRight size={15} aria-hidden="true" />
        </a>
        {SUPPORT_URL && <a className="settings-button" href={SUPPORT_URL}>Report a problem</a>}
      </div>
    </section>
  );
}
