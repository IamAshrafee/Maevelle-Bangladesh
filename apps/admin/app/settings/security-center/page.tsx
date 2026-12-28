import type { Metadata } from 'next';
import { SecurityCenter } from '@/components/security-center/security-center';

export const metadata: Metadata = {
  title: 'Security Center · Maevelle Admin',
  description: 'Investigate abuse and manage traffic containment.',
};

export default function SecurityCenterPage() {
  return <SecurityCenter />;
}
