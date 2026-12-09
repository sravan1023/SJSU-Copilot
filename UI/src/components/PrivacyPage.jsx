import ProjectNotice from './ProjectNotice';

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-bg-main text-text-primary">
      <article className="mx-auto max-w-2xl space-y-7 px-6 py-10 md:py-16">
        <a href="/" className="text-sm font-medium text-primary underline">Back to SJSU Student Support</a>
        <header>
          <h1 className="mb-4 font-display text-4xl font-semibold">Privacy</h1>
          <ProjectNotice />
        </header>
        <section className="space-y-2">
          <h2 className="font-display text-xl font-semibold">Account data</h2>
          <p>Signed-in accounts can store a profile, chats, projects, memories, notes, resumes, Degree Progress, and answer settings. The capstone team operates this app. Supabase provides authentication and account storage. Google sign-in uses your SJSU email and basic Google account profile.</p>
        </section>
        <section className="space-y-2">
          <h2 className="font-display text-xl font-semibold">Requests and logs</h2>
          <p>The services that run the app and generate responses may process the content you submit and context selected for the feature you use. Operational logs can include request metadata and account identifiers. Logs and backups follow their retention settings.</p>
        </section>
        <section className="space-y-2">
          <h2 className="font-display text-xl font-semibold">Guest and browser data</h2>
          <p>Guest chats, notes, and chat preferences are temporary. Schedule plans, watched deadlines, and some browser preferences can stay in the browser. If you sign in, your chat preferences on this device are stored separately for your account.</p>
        </section>
        <section className="space-y-2">
          <h2 className="font-display text-xl font-semibold">Your data controls</h2>
          <p>Open Settings and choose Data controls to download your account or browser data, delete your chats, or delete your account. Downloaded files stay wherever you save them.</p>
          <p>When Memory is available, you can review and delete saved or learned details in Settings. Learning from chats requires your opt-in. Temporary chats are processed to provide an answer and stay out of account history and memory.</p>
        </section>
      </article>
    </main>
  );
}
