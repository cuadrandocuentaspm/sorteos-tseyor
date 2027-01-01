import type { Metadata } from 'next';
import StatsView from '@/components/StatsView';

export const metadata: Metadata = {
  title: 'Estadísticas',
  description:
    'Gráficas compartibles de frecuencia y comprobación estadística de la aleatoriedad de los sorteos TSEYOR.',
};

export default async function EstadisticasPage({
  searchParams,
}: {
  searchParams: Promise<{ embed?: string }>;
}) {
  const params = await searchParams;
  const isEmbed = params.embed === '1' || params.embed === 'true';
  return <StatsView embed={isEmbed} />;
}
