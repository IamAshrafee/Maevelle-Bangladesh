import { redirect } from 'next/navigation';

export default function LegacyMeasurementsRedirect() {
  redirect('/sizing');
}
