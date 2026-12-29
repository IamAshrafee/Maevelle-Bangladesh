import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ContactSubmissionsWorkspace } from '@/components/contact/contact-submissions-workspace';

export const metadata: Metadata = {
  title: 'Contact Us · Maevelle Admin',
  description: 'Monitor storefront Contact Us inquiries, delivery status, and customer replies.',
};

export default function ContactSubmissionsPage() {
  return (
    <Suspense fallback={null}>
      <ContactSubmissionsWorkspace />
    </Suspense>
  );
}
