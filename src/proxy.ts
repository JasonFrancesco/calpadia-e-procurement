import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Next.js proxy.ts (standar terbaru menggantikan middleware.ts)
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/"],
};
