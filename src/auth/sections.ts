import { MonitorSmartphone, ShieldCheck, UserRound } from 'lucide-react';

export const sections = [
  { title: 'profile', href: '/profile', icon: UserRound },
  { title: 'security', href: '/profile/security', icon: ShieldCheck },
  { title: 'sessions', href: '/profile/sessions', icon: MonitorSmartphone },
] as const;

export type Section = (typeof sections)[number]['title'];
