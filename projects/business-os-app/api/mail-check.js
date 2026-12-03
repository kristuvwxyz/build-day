// GET /api/mail-check (router: cloudflare/worker-index.js). Yes/no check of how order emails are sent (no keys or addresses beyond the public sender). Like /api/maya-check.
import { brevoReady } from "./_mail.js";
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const on = brevoReady();
  res.status(200).json({ brevoKeySet: on, sender: on ? (process.env.BREVO_SENDER || "regalspritz2024@gmail.com").trim() : "", answer: on ? "Order emails go through Brevo (Gmail only if Brevo fails)." : "Order emails still go through Gmail: add BREVO_API_KEY (Secret) in Cloudflare Pages → rs-os → Settings → Variables and Secrets." });
}
