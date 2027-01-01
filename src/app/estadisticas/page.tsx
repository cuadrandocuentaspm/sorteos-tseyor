import type { Metadata } from 'next';
import StatsView from '@/components/StatsView';

export const metadata: Metadata = {
  title: 'Estadísticas y Auditoría χ²',
  description:
    'Gráficas compartibles de frecuencia y prueba chi-cuadrado (χ²) para auditar la aleatoriedad de los sorteos TSEYOR.',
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
