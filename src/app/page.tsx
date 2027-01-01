import PublicDrawView from '@/components/PublicDrawView';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ embed?: string }>;
}) {
  const params = await searchParams;
  const isEmbed = params.embed === '1' || params.embed === 'true';
  return <PublicDrawView embed={isEmbed} />;
}
