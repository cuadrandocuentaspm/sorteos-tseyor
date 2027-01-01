import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};
export const contentType = 'image/png';

export default function AppleIcon() {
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
        }}
      >
        <div
          style={{
            width: '116px',
            height: '116px',
            borderRadius: '999px',
            background:
              'radial-gradient(circle at 32% 28%, rgba(186,230,253,0.92) 0%, rgba(56,189,248,0.45) 45%, rgba(12,74,110,0.8) 100%)',
            border: '3px solid rgba(186,230,253,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: '54px',
              height: '54px',
              borderRadius: '999px',
              background: '#f8fafc',
              border: '4px solid #0284c7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '28px',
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
