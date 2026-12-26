import { Share2, MonitorSmartphone, ShieldCheck, UserRound } from 'lucide-react';

export const sections = [
  { title: 'profile', href: '/profile', icon: UserRound },
  { title: 'security', href: '/profile/security', icon: ShieldCheck },
  { title: 'sessions', href: '/profile/sessions', icon: MonitorSmartphone },
  { title: 'social', href: '/profile/social', icon: Share2 },
] as const;

export type Section = (typeof sections)[number]['title'];
