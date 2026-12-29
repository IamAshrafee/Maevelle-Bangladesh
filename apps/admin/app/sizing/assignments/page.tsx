import { redirect } from 'next/navigation';

export default function LegacyAssignmentsRedirect() {
  redirect('/sizing/category-defaults');
}
