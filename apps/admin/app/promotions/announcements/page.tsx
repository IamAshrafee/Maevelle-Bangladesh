import type { Metadata } from 'next';
import { AnnouncementsWorkspace } from '@/components/promotions/announcements/workspace';

export const metadata: Metadata = {
  title: 'Announcements · Maevelle Admin',
  description: 'Manage the announcement bar in the Storefront navbar.',
};

export default function AnnouncementsPage() {
  return <AnnouncementsWorkspace />;
}
