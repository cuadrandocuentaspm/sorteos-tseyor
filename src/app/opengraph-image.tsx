import { ImageResponse } from 'next/og';

export const alt = 'Sorteos en Directo — TSEYOR';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '64px 80px',
          background:
            'radial-gradient(circle at 75% 45%, #124e8a 0%, #0a2548 48%, #051122 100%)',
          color: '#f8fafc',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            maxWidth: '640px',
            gap: '22px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              fontSize: '24px',
              letterSpacing: '0.18em',
              color: '#7dd3fc',
              fontWeight: 700,
            }}
          >
            TSEYOR · EN DIRECTO
          </div>
          <div
            style={{
              fontSize: '64px',
              fontWeight: 800,
              lineHeight: 1.08,
              color: '#ffffff',
            }}
          >
            Sorteos en Directo
          </div>
          <div
            style={{
              fontSize: '28px',
              lineHeight: 1.4,
              color: '#cbd5e1',
            }}
          >
            Bombo 3D transparente sincronizado, resultados verificables e historial anual.
          </div>
        </div>

        <div
          style={{
            width: '330px',
            height: '330px',
            borderRadius: '999px',
            background:
              'radial-gradient(circle at 32% 28%, rgba(224,242,254,0.92) 0%, rgba(56,189,248,0.45) 40%, rgba(12,74,110,0.82) 100%)',
            border: '5px solid rgba(186,230,253,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
          }}
        >
          <div
            style={{
              width: '132px',
              height: '132px',
              borderRadius: '999px',
              background: '#f8fafc',
              border: '8px solid #0284c7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '60px',
              fontWeight: 800,
              color: '#0b2545',
            }}
          >
            40
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
