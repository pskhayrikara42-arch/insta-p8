// Panel girişi: Basic Auth yerine çerezli giriş sayfası (uygulama içi tarayıcılar
// Basic Auth penceresi göstermediği için).
export const PANEL_COOKIE = "panel_oturum"

export function panelCredentials() {
  return {
    username: process.env.PANEL_KULLANICI || "hayri",
    password: process.env.PANEL_SIFRE || "",
  }
}

export async function panelToken(): Promise<string> {
  const { username, password } = panelCredentials()
  const data = new TextEncoder().encode(`hk-panel:${username}:${password}`)
  const digest = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
