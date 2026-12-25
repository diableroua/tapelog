import { createGuard } from '@tapelog/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { serviceUrl } from './api/serviceUrl';

/**
 * Runs before every request, also for files. Refuses what does not come from our own pages: the page itself holds
 * data, and the service cannot check the Host, as it sees the one Next asks it by. Then passes `/api/` on to the
 * service, whose address is known only when the terminal starts, so it cannot be in the rewrites of the config.
 */
export function proxy(request: NextRequest) {
  // Next sets PORT to the port it listens on.
  const isAllowed = createGuard(Number(process.env.PORT));
  if (!isAllowed({ method: request.method, headers: Object.fromEntries(request.headers) }))
    return new NextResponse(null, { status: 403 });
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith('/api/'))
    return NextResponse.rewrite(new URL(`${pathname}${search}`, serviceUrl()));
  return NextResponse.next();
}
