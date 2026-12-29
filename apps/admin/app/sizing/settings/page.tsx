import { redirect } from 'next/navigation';

export default function LegacySettingsRedirect() {
  redirect('/sizing');
}
