import type { Metadata } from 'next';
import { ContactSettingsWorkspace } from '@/components/contact/contact-settings-workspace';

export const metadata: Metadata = {
  title: 'Contact Page Settings · Maevelle Admin',
  description: 'Customize storefront Contact Us copy, location, email notifications, and security.',
};

export default function ContactSettingsPage() {
  return <ContactSettingsWorkspace />;
}
