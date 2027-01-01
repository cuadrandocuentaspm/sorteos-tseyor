import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Sorteos en Directo — TSEYOR',
    short_name: 'Sorteos TSEYOR',
    description:
      'Bombo 3D interactivo en directo para sorteos sincronizados de TSEYOR, con historial anual y estadísticas verificables.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#07142B',
    theme_color: '#153E90',
    lang: 'es',
    icons: [
      {
        src: '/icon',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: '/apple-icon',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  };
}
