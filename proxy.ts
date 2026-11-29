import { NextResponse, type NextRequest } from "next/server"
import { PANEL_COOKIE, panelCredentials, panelToken, safeEqual } from "@/lib/panel-auth"

// Herkese açık yollar: Meta webhook'u, gizlilik sayfası, giriş sayfası
const PUBLIC_PATHS = ["/api/instagram/webhook", "/privacy", "/api/giris"]

function unauthorized(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return new NextResponse("Yetkisiz", { status: 401 })
  }
  return NextResponse.redirect(new URL("/api/giris", request.url))
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.next()
  }

  const { username, password } = panelCredentials()
  if (!password) return new NextResponse("PANEL_SIFRE tanımlı değil", { status: 503 })

  // 1) Çerezli oturum
  const cookie = request.cookies.get(PANEL_COOKIE)?.value || ""
  if (cookie && safeEqual(cookie, await panelToken())) return NextResponse.next()

  // 2) Basic Auth (eski yöntem, hâlâ geçerli)
  const header = request.headers.get("authorization") || ""
  if (header.startsWith("Basic ")) {
    let decoded = ""
    try {
      decoded = atob(header.slice(6))
    } catch {
      return unauthorized(request)
    }
    const sep = decoded.indexOf(":")
    if (sep >= 0 && safeEqual(decoded.slice(0, sep), username) && safeEqual(decoded.slice(sep + 1), password)) {
      return NextResponse.next()
    }
  }
  return unauthorized(request)
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)"],
}
