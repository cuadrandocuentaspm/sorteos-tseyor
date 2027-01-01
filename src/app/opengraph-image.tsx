import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const alt = 'Sorteos en Directo — TSEYOR';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  const sealBytes = readFileSync(join(process.cwd(), 'public', 'sello-tseyor.png'));
  const sealSrc = `data:image/png;base64,${sealBytes.toString('base64')}`;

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
            'radial-gradient(circle at 76% 48%, #3B7DDD 0%, #153E90 42%, #07142B 100%)',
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
              letterSpacing: '0.2em',
              color: '#cfe0fa',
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
              color: '#dbeafe',
            }}
          >
            Bombo 3D transparente sincronizado, resultados verificables e historial anual.
          </div>
        </div>

        <img
          src={sealSrc}
          alt="Sello de TSEYOR"
          width={310}
          height={310}
          style={{ objectFit: 'contain' }}
        />
      </div>
    ),
    { ...size }
  );
}
