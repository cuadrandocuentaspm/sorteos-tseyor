import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getAdminRouteSlug } from '@/lib/env';

function notFoundResponse(): NextResponse {
  return new NextResponse('Not Found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store',
    },
  });
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Block standard /admin paths unconditionally with 404
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return notFoundResponse();
  }

  // Block direct external access to internal private panel routes
  if (
    pathname === '/_private-panel' ||
    pathname.startsWith('/_private-panel/') ||
    pathname === '/internal-panel' ||
    pathname.startsWith('/internal-panel/')
  ) {
    return notFoundResponse();
  }

  // Rewrite secret ADMIN_ROUTE_SLUG -> /internal-panel
  const adminSlug = getAdminRouteSlug();
  if (adminSlug) {
    const slugBase = `/${adminSlug}`;
    if (pathname === slugBase || pathname.startsWith(`${slugBase}/`)) {
      const subPath = pathname.slice(slugBase.length);
      const targetUrl = request.nextUrl.clone();
      targetUrl.pathname = `/internal-panel${subPath}`;
      const response = NextResponse.rewrite(targetUrl);
      response.headers.set('X-Robots-Tag', 'noindex, nofollow');
      response.headers.set('X-Frame-Options', 'DENY');
      response.headers.set('Cache-Control', 'no-store');
      response.headers.set('Referrer-Policy', 'no-referrer');
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|robots.txt|manifest.webmanifest|icon|apple-icon|opengraph-image).*)',
  ],
};
