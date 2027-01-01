import { ImageResponse } from 'next/og';

export const size = {
  width: 512,
  height: 512,
};
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(145deg, #071529 0%, #0d3163 60%, #115e8c 100%)',
          borderRadius: '112px',
          position: 'relative',
        }}
      >
        <div
          style={{
            width: '320px',
            height: '320px',
            borderRadius: '999px',
            background:
              'radial-gradient(circle at 32% 28%, rgba(186,230,253,0.92) 0%, rgba(56,189,248,0.42) 38%, rgba(12,74,110,0.75) 100%)',
            border: '6px solid rgba(186,230,253,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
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
              fontSize: '68px',
              fontWeight: 800,
              color: '#0b2545',
            }}
          >
            T
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
