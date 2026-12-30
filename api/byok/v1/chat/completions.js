// Publisher-funded inference: Nebius Token Factory, paid by ClaimCheck.
// The visitor sends no key; a visitor key is never forwarded here.
import { NEBIUS_BASE, fundedGate, readJsonBody, sanitizeChatBody, sendText, corsHeaders } from "../../../_funded.js";

export default async function handler(req, res) {
  if (!fundedGate(req, res, "chat", 90)) return;
  if (req.method !== "POST") return sendText(req, res, 405, "POST only.");
  const key = process.env.NEBIUS_API_KEY;
  if (!key) return sendText(req, res, 503, "ClaimCheck's funded route is not configured right now. Connect your own key in AI model settings.");
  const raw = await readJsonBody(req);
  const { body, error } = sanitizeChatBody(raw);
  if (error) return sendText(req, res, 400, error);

  const callNebius = (payload) => fetch(`${NEBIUS_BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let upstream;
  try {
    upstream = await callNebius(body);
    if (upstream.status === 400) {
      // A model may reject the thinking-off parameters; retry plain once.
      const { chat_template_kwargs, reasoning_effort, ...plain } = body;
      upstream = await callNebius(plain);
    }
  } catch {
    return sendText(req, res, 502, "ClaimCheck's funded model route could not be reached. Try again, or connect your own key.");
  }
  if (!upstream.ok || !upstream.body) {
    // Do not echo the provider body; it can carry account detail.
    return sendText(req, res, upstream.status === 429 ? 429 : 502,
      upstream.status === 429
        ? "ClaimCheck's funded model route is busy. Wait a little, or connect your own key."
        : "ClaimCheck's funded model route refused this request. Try again, or connect your own key.");
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Nsdeploy-LLM-Route": "publisher-funded-nebius",
    ...corsHeaders(req),
  });
  const reader = upstream.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
  } catch {
    // Client went away or upstream stalled; end the stream as-is.
  }
  res.end();
}
