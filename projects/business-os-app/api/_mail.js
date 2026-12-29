// Order emails (receipt / update / review / test) go out through Brevo transactional email (K, Oct 11, 2026 plan:
// move order emails off Gmail after the launch campaigns). Needs env BREVO_API_KEY (Cloudflare Pages rs-os secret; also used by /api/brevo).
// Sender: env BREVO_SENDER (a sender verified in Brevo), default the store Gmail. Replies go to the same address.
// If Brevo is not set up or refuses the email, it goes out the old way (store Gmail via the website backend opsEmail),
// so no buyer misses an email. "announce" (marketing) always stays on the old way: the backend skips "No Emails" buyers.
const BREVO_KINDS = new Set(["receipt", "update", "review", "test"]);
const STORE_MAIL = "regalspritz2024@gmail.com";
// A pasted key can carry line breaks, spaces or invisible characters, which make the request fail ("Invalid header value").
const cleanKey = () => (process.env.BREVO_API_KEY || "").replace(/[^\x21-\x7E]/g, "").replace(/^["']|["']$/g, "");

export const brevoReady = () => !!(process.env.BREVO_API_KEY || "").trim();

// mail = { to, subject, html, text, kind, by }; gmail = () => Promise of the website backend's opsEmail answer.
// Answers like opsEmail: { ok, via, remaining? , error? }. Brevo answers carry no "remaining" (that is Gmail's daily count).
export async function sendOrderMail(mail, gmail) {
  if (brevoReady() && BREVO_KINDS.has(mail.kind)) {
    const r = await brevoSend(mail);
    if (r.ok) return r;
    const g = await gmail();
    return { ...g, via: "gmail", brevoError: r.error };
  }
  return { ...(await gmail()), via: "gmail" };
}

async function brevoSend({ to, subject, html, text, kind }) {
  const from = (process.env.BREVO_SENDER || STORE_MAIL).trim();
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": cleanKey(), "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name: "Regal Spritz PH", email: from }, replyTo: { email: from, name: "Regal Spritz PH" },
        to: [{ email: to }], subject, htmlContent: html, ...(text ? { textContent: text } : {}), tags: ["rs-os", kind] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.messageId) return { ok: false, error: "Brevo said: " + String(j.message || j.code || r.status).slice(0, 160) };
    return { ok: true, via: "brevo", id: j.messageId };
  } catch (e) {
    // Say why (never show the key itself).
    const why = String((e && e.message) || e).split((process.env.BREVO_API_KEY || "").trim() || "\u0000").join("[key]").replace(/xkeysib-[A-Za-z0-9-]+|xsmtpsib-[A-Za-z0-9-]+/g, "[key]").slice(0, 120);
    return { ok: false, error: "Couldn't reach Brevo. " + why };
  }
}
