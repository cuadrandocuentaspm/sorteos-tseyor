import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const size = {
  width: 512,
  height: 512,
};
export const contentType = 'image/png';

export default function Icon() {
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
          justifyContent: 'center',
          background: 'linear-gradient(145deg, #07142B 0%, #153E90 65%, #3B7DDD 100%)',
          borderRadius: '112px',
          padding: '44px',
        }}
      >
        <img
          src={sealSrc}
          alt="Sello de TSEYOR"
          width={424}
          height={424}
          style={{ objectFit: 'contain' }}
        />
      </div>
    ),
    { ...size }
  );
}
