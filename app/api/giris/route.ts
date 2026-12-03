import { NextResponse, type NextRequest } from "next/server"
import { PANEL_COOKIE, panelCredentials, panelToken, safeEqual } from "@/lib/panel-auth"

function page(hata = "") {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Panel girişi</title><style>
body{font-family:system-ui,sans-serif;background:#f6f6f4;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
form{background:#fff;border:1px solid #ddd;border-radius:8px;padding:24px;width:280px}
h1{font-size:18px;margin:0 0 16px}label{display:block;font-size:13px;margin:10px 0 4px}
input{width:100%;box-sizing:border-box;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:15px}
button{margin-top:16px;width:100%;padding:9px;border:0;border-radius:6px;background:#111;color:#fff;font-size:15px}
p{color:#b00020;font-size:13px}</style></head><body>
<form method="post" action="/api/giris"><h1>DM Panel</h1>${hata ? `<p>${hata}</p>` : ""}
<label for="k">Kullanıcı adı</label><input id="k" name="kullanici" autocomplete="username" autocapitalize="none" required>
<label for="s">Şifre</label><input id="s" name="sifre" type="password" autocomplete="current-password" required>
<button type="submit">Giriş</button></form></body></html>`
}

export async function GET() {
  return new NextResponse(page(), { headers: { "content-type": "text/html; charset=utf-8" } })
}

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const u = String(form.get("kullanici") || "").trim()
  const p = String(form.get("sifre") || "")
  const { username, password } = panelCredentials()
  if (!password || !safeEqual(u, username) || !safeEqual(p, password)) {
    return new NextResponse(page("Kullanıcı adı veya şifre yanlış."), {
      status: 401,
      headers: { "content-type": "text/html; charset=utf-8" },
    })
  }
  const res = NextResponse.redirect(new URL("/", request.url), 303)
  res.cookies.set(PANEL_COOKIE, await panelToken(), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 400, // 400 gün (tarayıcı üst sınırı)
  })
  return res
}
