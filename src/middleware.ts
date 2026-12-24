import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PAGE_PREFIXES = ["/dashboard", "/onboarding"];
const AUTH_PAGE_PATHS = ["/login", "/register", "/forgot-password"];
const PUBLIC_STATIC_PREFIXES = [
  "/features",
  "/how-it-works",
  "/pricing",
  "/about",
  "/faq",
  "/contact",
  "/privacy",
  "/terms",
];

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // If Supabase Site URL fallback sends ?code=... to root '/', forward to /api/auth/callback
  if (pathname === "/" && request.nextUrl.searchParams.has("code")) {
    const callbackUrl = request.nextUrl.clone();
    callbackUrl.pathname = "/api/auth/callback";
    return NextResponse.redirect(callbackUrl);
  }

  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"));

  // Skip unnecessary Supabase session network calls on static marketing pages when no auth cookie exists
  if (
    pathname === "/api/health" ||
    (!hasSupabaseCookie &&
      (pathname === "/" ||
        PUBLIC_STATIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))))
  ) {
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    // Allow public routes and show configuration-required state on auth/dashboard if unconfigured
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, {
            ...options,
            sameSite: options?.sameSite ?? "lax",
            secure: process.env.NODE_ENV === "production",
          })
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  if (isProtectedPage && !user) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(redirectUrl);
  }

  const isAuthPage = AUTH_PAGE_PATHS.some((path) => pathname === path);
  if (isAuthPage && user) {
    const rawNext = request.nextUrl.searchParams.get("next");
    const requestOrigin = new URL(request.url).origin;
    const isSafeRelative =
      Boolean(rawNext) &&
      rawNext!.startsWith("/") &&
      !rawNext!.startsWith("//") &&
      !rawNext!.startsWith("/\\") &&
      !rawNext!.includes("\r") &&
      !rawNext!.includes("\n");
    const candidateUrl = new URL(isSafeRelative ? rawNext! : "/dashboard", request.url);
    const targetUrl =
      candidateUrl.origin === requestOrigin
        ? candidateUrl
        : new URL("/dashboard", request.url);
    return NextResponse.redirect(targetUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
