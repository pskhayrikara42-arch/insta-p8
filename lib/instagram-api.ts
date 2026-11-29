// Unified login (Meta, Ekim 2026 sonrası yeni uygulamalar): sistem kullanıcısı
// token'ı graph.facebook.com üzerinde çalışır; "me" sistem kullanıcısıdır,
// bu yüzden "me/..." yolları Instagram hesap kimliğine çevrilir.
export const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}`

const igIdCache = new Map<string, string>()

export function rememberIgId(token: string, igId: string) {
  igIdCache.set(token, igId)
}

export async function resolveIgId(token: string): Promise<string | null> {
  if (process.env.INSTAGRAM_ACCOUNT_ID) return process.env.INSTAGRAM_ACCOUNT_ID
  const cached = igIdCache.get(token)
  if (cached) return cached
  try {
    const res = await fetch(
      `${GRAPH}/me/assigned_instagram_accounts?fields=id,username&access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(8000) },
    )
    const json = await res.json()
    const id = json?.data?.[0]?.id
    if (id) {
      igIdCache.set(token, String(id))
      return String(id)
    }
    console.error("[ig-api] assigned_instagram_accounts:", JSON.stringify(json))
  } catch (e) {
    console.error("[ig-api] resolveIgId failed:", e)
  }
  return null
}

/** "me/xyz" -> "{igId}/xyz" (Unified login'de me = sistem kullanıcısı). */
export async function igPath(path: string, token: string): Promise<string> {
  if (!path.startsWith("me/") && path !== "me") return path
  const igId = await resolveIgId(token)
  if (!igId) return path
  return path === "me" ? igId : `${igId}/${path.slice(3)}`
}

export interface IGButton {
  type: "web_url" | "postback"
  title: string
  url?: string
  payload?: string
}

export interface IGCard {
  title: string
  subtitle?: string
  image_url?: string
  buttons: IGButton[]
}

export interface QuickReply {
  title: string
  payload: string
}

export interface SendResult {
  ok: boolean
  id?: string
  error?: any
}

async function post(path: string, token: string, body: any): Promise<SendResult> {
  try {
    const realPath = await igPath(path, token)
    const res = await fetch(`${GRAPH}/${realPath}?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    if (!res.ok || json.error) {
      console.error(`[ig-api] ${path} failed:`, JSON.stringify(json.error))
      return { ok: false, error: json.error || `HTTP ${res.status}` }
    }
    return { ok: true, id: json.id || json.message_id }
  } catch (e) {
    console.error(`[ig-api] ${path} network error:`, e)
    return { ok: false, error: e }
  }
}

export function buildCardAttachment(card: IGCard) {
  const buttons = (card.buttons || [])
    .filter((b) => b.title)
    .map((b) => ({
      type: b.type,
      title: b.title,
      url: b.type === "web_url" ? b.url : undefined,
      payload: b.type === "postback" ? b.payload : undefined,
    }))
  const element: any = { title: card.title, buttons }
  if (card.subtitle) element.subtitle = card.subtitle
  if (card.image_url?.startsWith("http")) element.image_url = card.image_url
  return {
    attachment: {
      type: "template",
      payload: { template_type: "generic", elements: [element] },
    },
  }
}

/**
 * Build the follower-gate card shown to non-followers. Centralized so the
 * comment, story, and DM branches all share the same copy and the same
 * `as const` button types — preserving the `"web_url"` / `"postback"`
 * literal types that `IGButton` requires.
 */
export function buildFollowGateCard(params: {
  username: string
  ruleId: string
  title?: string
  subtitle?: string
}): IGCard {
  return {
    title: params.title ?? "Önce takip et 🙏",
    subtitle: params.subtitle ?? `İçerik için @${params.username} hesabını takip et, sonra düğmeye bas.`,
    buttons: [
      { type: "web_url", url: `https://instagram.com/${params.username}`, title: "Takip et" },
      { type: "postback", title: "Takip ettim ✅", payload: `UNLOCK_CONTENT_${params.ruleId}` },
    ],
  }
}

/**
 * Yorum için takip kartı: Meta, takip etmeyen kişinin düğme tıklamasını webhook'a
 * iletmediği için "Takip ettim" düğmesi yok. Kişi takip edip yorumu tekrar yazar.
 */
export function buildCommentGateCard(username: string): IGCard {
  return {
    title: "Takip et ve yorumu tekrar yaz 🙏",
    subtitle: "Takip ettikten sonra videoya aynı yorumu bir kez daha yaz, içerik hemen gelir.",
    buttons: [{ type: "web_url", url: `https://instagram.com/${username}`, title: "Takip et" }],
  }
}

export async function sendTextDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  quickReplies?: QuickReply[],
): Promise<SendResult> {
  const message: any = { text }
  if (quickReplies?.length) {
    message.quick_replies = quickReplies.slice(0, 13).map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload,
    }))
  }
  return post("me/messages", token, { recipient, message })
}

export async function sendCardDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  card: IGCard,
): Promise<SendResult> {
  return post("me/messages", token, { recipient, message: buildCardAttachment(card) })
}

export async function sendMediaDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  mediaType: "image" | "video" | "audio",
  url: string,
): Promise<SendResult> {
  return post("me/messages", token, {
    recipient,
    message: { attachment: { type: mediaType, payload: { url } } },
  })
}

export async function sendSenderAction(
  token: string,
  recipientId: string,
  action: "typing_on" | "typing_off" | "mark_seen",
): Promise<SendResult> {
  return post("me/messages", token, { recipient: { id: recipientId }, sender_action: action })
}

export async function sendMessageReaction(
  token: string,
  recipientId: string,
  messageId: string,
  reaction = "love",
): Promise<SendResult> {
  return post("me/messages", token, {
    recipient: { id: recipientId },
    sender_action: "react",
    payload: { message_id: messageId, reaction },
  })
}

export async function replyToComment(token: string, commentId: string, message: string): Promise<SendResult> {
  return post(`${commentId}/replies`, token, { message })
}

export async function fetchProfile(token: string, igUserId: string): Promise<{ username?: string; name?: string } | null> {
  try {
    const res = await fetch(`${GRAPH}/${igUserId}?fields=username,name&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(5000) })
    const json = await res.json()
    if (!res.ok || json.error) return null
    return json
  } catch {
    return null
  }
}

export async function verifyIdOwnership(token: string, id: string): Promise<boolean> {
  try {
    const res = await fetch(`${GRAPH}/${id}?fields=id&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(5000) })
    return res.ok
  } catch {
    return false
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 8000)))
}
