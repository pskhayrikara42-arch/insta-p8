/* @ts-nocheck */
// Geriye dönük yorum tarama: bir gönderinin yorumlarını okur, otomasyonun anahtar kelimesine
// uyan ve hesabın henüz cevap yazmadığı yorumlara gizli yanıt (DM) + yorum yanıtı gönderir.
// Panel girişi gerekir (proxy.ts). Varsayılan dry=true: yalnız listeler, göndermez.
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { sendTextDM, replyToComment, GRAPH, sleep } from "@/lib/instagram-api"

export const maxDuration = 60

function normalizeTr(s: string): string {
  return (s || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim()
}

function keywordMatches(triggerValue: string, text: string): boolean {
  const t = normalizeTr(text)
  return String(triggerValue || "")
    .split(",")
    .map((k: string) => normalizeTr(k))
    .filter(Boolean)
    .some((k: string) => {
      try {
        return new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(t)
      } catch {
        return t.includes(k)
      }
    })
}

export async function POST(request: NextRequest) {
  try {
    const { user_id, media_id, automation_id, dry = true, limit = 20 } = await request.json()
    if (!user_id || !media_id || !automation_id) {
      return NextResponse.json({ error: "user_id, media_id, automation_id gerekli" }, { status: 400 })
    }
    const supabase = await getSupabaseServerClient()
    const { data: user } = await supabase.from("users").select("*").eq("id", user_id).single()
    const { data: a } = await supabase.from("automations").select("*").eq("id", automation_id).single()
    if (!user || !a) return NextResponse.json({ error: "kullanıcı ya da otomasyon yok" }, { status: 404 })
    const content = typeof a.response_content === "string" ? JSON.parse(a.response_content) : a.response_content
    const tok = user.access_token
    const me = String(user.username || "").toLowerCase()

    const comments: any[] = []
    let url: string | null = `${GRAPH}/${media_id}/comments?fields=id,text,username,timestamp,replies.limit(50){username}&limit=50&access_token=${encodeURIComponent(tok)}`
    for (let i = 0; url && i < 40; i++) {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
      const j = await r.json()
      if (!r.ok || j.error) return NextResponse.json({ error: j.error?.message || "yorumlar okunamadı" }, { status: 400 })
      comments.push(...(j.data || []))
      url = j.paging?.next || null
    }

    let message = String(content.message || "")
    const note = "\n\n📌 Beni henüz takip etmiyorsan takip et; işine yarayacak çok sayıda ücretsiz içerik paylaşıyorum."
    if (message && !message.includes("takip etmiyorsan") && (message + note).length <= 1000) message += note
    const pubs = Array.isArray(content.public_replies) ? content.public_replies.filter(Boolean) : []
    const pub = pubs[0] || "Listen DM'de 📩 Gelmediyse İstekler klasörüne bak."

    const out: any = { me, total: comments.length, matched: 0, already: 0, sent: 0, failed: 0, remaining: 0, items: [] }
    for (const c of comments) {
      if (String(c.username || "").toLowerCase() === me) continue
      if (!keywordMatches(a.trigger_value, c.text || "")) continue
      out.matched++
      const replied = (c.replies?.data || []).some((x: any) => String(x.username || "").toLowerCase() === me)
      if (replied) { out.already++; continue }
      if (dry || out.sent + out.failed >= limit) { out.remaining++; if (dry) out.items.push({ u: c.username, t: String(c.text || "").slice(0, 40) }); continue }
      const dm = await sendTextDM(tok, { comment_id: c.id }, message)
      const pr = await replyToComment(tok, c.id, pub)
      if (dm.ok) out.sent++; else out.failed++
      out.items.push({
        u: c.username,
        dm: dm.ok ? "ok" : String(dm.error?.message || dm.error || "").slice(0, 90),
        yorum: pr.ok ? "ok" : String(pr.error?.message || pr.error || "").slice(0, 90),
      })
      await sleep(800)
    }
    return NextResponse.json(out)
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 })
  }
}
