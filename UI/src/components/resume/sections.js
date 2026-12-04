import {
  Award as AwardIcon,
  BookOpen,
  Briefcase,
  FileText,
  FolderGit2,
  GraduationCap,
  HeartHandshake,
  Lightbulb,
  User,
  Users,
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
  { key: 'publications', label: 'Publications', icon: BookOpen },
  { key: 'skills', label: 'Skills', icon: Wrench },
  { key: 'leadership', label: 'Leadership', icon: Users },
  { key: 'volunteer', label: 'Volunteer', icon: HeartHandshake },
  { key: 'awards', label: 'Awards', icon: AwardIcon },
  { key: 'interests', label: 'Interests', icon: Lightbulb },
];
