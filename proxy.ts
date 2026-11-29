import { NextResponse, type NextRequest } from "next/server"

/**
 * Panel koruması (HTTP Basic Auth).
 * Orijinal projede /api/* uçları istekteki userId'ye körü körüne güveniyor;
 * adresi bilen herkes DM okuyup gönderebilirdi. Bu dosya webhook hariç her şeyi
 * PANEL_SIFRE ortam değişkeniyle korur. Kullanıcı adı: PANEL_KULLANICI (varsayılan "hayri").
 */

const PUBLIC_PATHS = [
  "/api/instagram/webhook", // Meta çağırır; imza (x-hub-signature-256) zaten doğrulanıyor
  "/privacy", // Meta uygulaması için herkese açık gizlilik sayfası
]

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function unauthorized() {
  return new NextResponse("Yetkisiz", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Panel", charset="UTF-8"' },
  })
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.next()
  }

  const password = process.env.PANEL_SIFRE
  const username = process.env.PANEL_KULLANICI || "hayri"
  if (!password) {
    return new NextResponse("PANEL_SIFRE tanımlı değil", { status: 503 })
  }

  const header = request.headers.get("authorization") || ""
  if (!header.startsWith("Basic ")) return unauthorized()

  let decoded = ""
  try {
    decoded = atob(header.slice(6))
  } catch {
    return unauthorized()
  }
  const sep = decoded.indexOf(":")
  if (sep < 0) return unauthorized()
  const u = decoded.slice(0, sep)
  const p = decoded.slice(sep + 1)

  if (!timingSafeEqual(u, username) || !timingSafeEqual(p, password)) {
    return unauthorized()
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)"],
}
