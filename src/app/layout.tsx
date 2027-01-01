import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { getSiteUrl } from '@/lib/env';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Sorteos en Directo — TSEYOR',
    template: '%s | Sorteos TSEYOR',
  },
  description:
    'Sigue los sorteos semanales de TSEYOR en directo con bombo 3D transparente, caída en zigzag, historial anual y estadísticas verificables.',
  applicationName: 'Sorteos TSEYOR',
  openGraph: {
    title: 'Sorteos en Directo — TSEYOR',
    description:
      'Bombo 3D transparente sincronizado en tiempo real. Consulta el sorteo en curso, resultados anteriores y auditoría estadística.',
    url: siteUrl,
    siteName: 'Sorteos TSEYOR',
    locale: 'es_ES',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Sorteos en Directo — TSEYOR',
    description:
      'Bombo 3D transparente sincronizado en tiempo real, historial anual y estadísticas χ².',
  },
  appleWebApp: {
    capable: true,
    title: 'Sorteos TSEYOR',
    statusBarStyle: 'black-translucent',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  themeColor: '#071529',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={inter.variable} data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('tseyor_theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen font-sans text-slate-100 antialiased selection:bg-sky-400/30 selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
