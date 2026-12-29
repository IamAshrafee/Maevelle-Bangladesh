import { redirect } from 'next/navigation';

export default async function LegacyGuideDetailRedirect({
  params,
}: {
  params: Promise<{ guideId: string }>;
}) {
  const { guideId } = await params;
  redirect(`/sizing/${guideId}`);
}
