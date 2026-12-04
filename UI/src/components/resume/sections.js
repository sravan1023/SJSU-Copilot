import {
  Award as AwardIcon,
  Briefcase,
  FileText,
  FolderGit2,
  GraduationCap,
  User,
  Wrench,
} from 'lucide-react';

// The fixed sections of Jake's template, in rail order. Custom sections are
// appended after these from the resume content.
export const STANDARD_SECTIONS = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'summary', label: 'Summary', icon: FileText },
  { key: 'education', label: 'Education', icon: GraduationCap },
  { key: 'experience', label: 'Experience', icon: Briefcase },
  { key: 'projects', label: 'Projects', icon: FolderGit2 },
  { key: 'skills', label: 'Skills', icon: Wrench },
  { key: 'awards', label: 'Awards', icon: AwardIcon },
];
