import { ArrowUpRight } from 'lucide-react';
import ServiceHeader from '../components/ServiceHeader';
import { textLink } from './shared';

const resources = [
  {
    title: 'Course syllabus policy',
    description: 'Review the required syllabus content and accessibility provisions.',
    url: 'https://www.sjsu.edu/senate/docs/S16-9.pdf',
  },
  {
    title: 'Academic integrity and reporting',
    description: 'Find the faculty process for suspected violations and the reporting form.',
    url: 'https://www.sjsu.edu/studentconduct/conduct-processes/academic-integrity.php',
  },
  {
    title: 'Accommodations and testing',
    description: 'Use the Accessible Education Center’s faculty guide to arrange classroom and exam accommodations.',
    url: 'https://www.sjsu.edu/aec/resourcesmain/faculty-resources/faculty-faq.php',
  },
  {
    title: 'Classroom emergency procedures',
    description: 'Find University Police guides for evacuations, medical incidents, and other campus emergencies.',
    url: 'https://www.sjsu.edu/police/emergency-preparedness/emergency-guides.php',
  },
  {
    title: 'Center for Faculty Excellence and Teaching Innovation',
    description: 'Find workshops, instructional design consultations, and Canvas support.',
    url: 'https://www.sjsu.edu/cfeti/',
  },
  {
    title: 'Affordable course materials',
    description: 'Find open educational resources and library options for reducing textbook costs.',
    url: 'https://library.sjsu.edu/affordable-learning-solutions/resources-faculty',
  },
];

export default function TeachingResourcesPage({ onBack }: { onBack: () => void }) {
  return (
    <section aria-labelledby="teaching-resources-heading" className="min-w-0 flex-1 overflow-y-auto bg-bg-main">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-8 sm:py-7">
        <ServiceHeader kicker="Faculty & Staff" title="Teaching Resources" titleId="teaching-resources-heading" onBack={onBack} />
        <ul className="mt-6 divide-y divide-border-color border-y border-border-color">
          {resources.map(({ title, description, url }) => (
            <li key={url} className="py-4">
              <a href={url} className={`inline-flex items-baseline gap-1.5 text-[15px] font-semibold ${textLink}`}>
                {title}<ArrowUpRight size={13} aria-hidden="true" className="shrink-0" />
              </a>
              <p className="mt-1 text-sm text-text-secondary">{description}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
