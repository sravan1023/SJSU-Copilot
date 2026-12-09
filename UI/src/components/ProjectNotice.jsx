export const PROJECT_NOTICE = 'SJSU Student Support is a student capstone project. For official records and deadlines, check MySJSU or the relevant SJSU office.';

export default function ProjectNotice() {
  return (
    <div className="text-sm leading-relaxed text-text-secondary">
      <p className="font-medium text-text-primary">Unofficial SJSU service</p>
      <p className="mt-1">{PROJECT_NOTICE}</p>
    </div>
  );
}
