import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { GRAPH, rememberIgId } from "@/lib/instagram-api"

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get("code")
  const error = searchParams.get("error")

  if (error) {
    const redirectUrl = new URL("/", request.url)
    redirectUrl.searchParams.set("error", error)
    return NextResponse.redirect(redirectUrl)
  }

  if (code) {
    const redirectUrl = new URL("/", request.url)
    redirectUrl.searchParams.set("code", code)
    return NextResponse.redirect(redirectUrl)
  }

  return NextResponse.json({ error: "Invalid callback" }, { status: 400 })
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { code } = body
    if (!code) return NextResponse.json({ error: "No code" }, { status: 400 })

    // Unified login: Meta app ID + Meta app secret (App settings → Basic)
    const clientId = process.env.META_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID
    const clientSecret = process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET
    const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI

    if (!clientId || !clientSecret || !redirectUri) {
      throw new Error("Missing Env Vars: META_APP_ID / INSTAGRAM_APP_SECRET / REDIRECT_URI")
    }

    // 1. code -> Business Integration System User token (süresiz)
    const tokenUrl =
      `${GRAPH}/oauth/access_token?` +
      new URLSearchParams({ client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code }).toString()
    const tokenRes = await fetch(tokenUrl)
    const tokenData = await tokenRes.json()
    if (!tokenRes.ok || !tokenData.access_token) {
      const msg = tokenData?.error?.message || "Token failed"
      if (String(msg).toLowerCase().includes("has been used")) {
        return NextResponse.json({ error: "Code already used" }, { status: 400 })
      }
      console.error("[callback] Token Error:", JSON.stringify(tokenData))
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    const accessToken: string = tokenData.access_token
    const expiresIn: number = Number(tokenData.expires_in) || 10 * 365 * 24 * 3600

    // 2. Paylaşılan Instagram hesabını bul (me = sistem kullanıcısı)
    const accRes = await fetch(
      `${GRAPH}/me/assigned_instagram_accounts?fields=id,username,profile_picture_url&access_token=${encodeURIComponent(accessToken)}`,
    )
    const accData = await accRes.json()
    const account = accData?.data?.[0]
    if (!account?.id) {
      console.error("[callback] assigned_instagram_accounts:", JSON.stringify(accData))
      return NextResponse.json({ error: "Instagram hesabı bulunamadı (assigned_instagram_accounts boş)" }, { status: 400 })
    }
    const igId = String(account.id)
    rememberIgId(accessToken, igId)
    let username: string = account.username || `user_${igId}`
    let profilePic: string | null = account.profile_picture_url || null
    if (!account.username || !profilePic) {
      try {
        const pr = await fetch(`${GRAPH}/${igId}?fields=username,profile_picture_url&access_token=${encodeURIComponent(accessToken)}`)
        const pd = await pr.json()
        if (pd.username) username = pd.username
        if (pd.profile_picture_url) profilePic = pd.profile_picture_url
      } catch {}
    }

    // 3. Webhook aboneliği (yorum + mesaj)
    try {
      const subRes = await fetch(
        `${GRAPH}/${igId}/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks,messaging_seen,messaging_referral&access_token=${encodeURIComponent(accessToken)}`,
        { method: "POST" },
      )
      console.log("[callback] subscribed_apps:", subRes.status, JSON.stringify(await subRes.json()))
    } catch (e) {
      console.error("[callback] subscribe failed:", e)
    }

    // 4. Kullanıcıyı kaydet (id = IG hesap kimliği = webhook entry.id)
    const supabase = await getSupabaseServerClient()
    const updates: any = {
      username,
      access_token: accessToken,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      business_account_id: igId,
      page_id: igId,
    }
    const { error: upsertError } = await supabase.from("users").upsert({ id: igId, ...updates }, { onConflict: "id" })
    if (upsertError) throw upsertError

    const response = NextResponse.json({ success: true, username, userId: igId, profilePic })
    response.cookies.set("insta_session", JSON.stringify({ username, userId: igId }), {
      path: "/",
      maxAge: Math.min(expiresIn, 365 * 24 * 3600),
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    })
    return response
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
