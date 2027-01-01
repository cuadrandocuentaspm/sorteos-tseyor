import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};
export const contentType = 'image/png';

export default function AppleIcon() {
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
          padding: '18px',
        }}
      >
        <img
          src={sealSrc}
          alt="Sello de TSEYOR"
          width={144}
          height={144}
          style={{ objectFit: 'contain' }}
        />
      </div>
    ),
    { ...size }
  );
}
