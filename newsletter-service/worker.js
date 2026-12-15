// AI.ROBOTECH newsletter sign-up: a small Cloudflare Worker between the website form and Brevo.
//
// The website never sees the Brevo key. The form sends { email, language, consent, website } here;
// this Worker checks it and asks Brevo to send the double opt-in email. The address is added to the
// list only after the visitor clicks the link in that email (Brevo does this part).
//
// Answers to the website (the form shows its message from these, nothing else):
//   200 { status: "pending" }                      Brevo accepted it and sends the confirmation email
//   400 { status: "error", reason: "invalid" }     address, consent or form not valid
//   403 { status: "error", reason: "origin" }      request not from the website
//   502 { status: "error", reason: "provider" }    Brevo refused or did not answer
//   503 { status: "error", reason: "not_configured" }  a setting below is missing
//
// Settings (Cloudflare dashboard > Worker > Settings > Variables, or wrangler.toml):
//   BREVO_API_KEY          secret: wrangler secret put BREVO_API_KEY (never in a file)
//   BREVO_LIST_ID          number of the Brevo list (use a separate test list for the preview)
//   BREVO_DOI_TEMPLATE_ID  number of the Brevo double opt-in template (see email/confirm.html)
//   CONFIRMED_URL          where the visitor lands after clicking the confirmation link
//   ALLOWED_ORIGINS        comma-separated, e.g. https://emirpolat-fext.github.io,https://ai-robotech.eu

const BREVO_DOI = "https://api.brevo.com/v3/contacts/doubleOptinConfirmation";
const LANGUAGES = new Set(["en", "de", "it", "et", "tr", "el"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean);
    const trusted = allowed.includes(origin);
    const cors = trusted
      ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" }
      : { vary: "Origin" };

    const { pathname } = new URL(request.url);
    if (pathname !== "/subscribe") return reply({ status: "error", reason: "not_found" }, 404, cors);
    if (request.method === "OPTIONS") return new Response(null, { status: trusted ? 204 : 403, headers: cors });
    if (request.method !== "POST") return reply({ status: "error", reason: "method" }, 405, { ...cors, allow: "POST, OPTIONS" });
    if (!trusted) return reply({ status: "error", reason: "origin" }, 403, cors);

    const listId = Number(env.BREVO_LIST_ID);
    const templateId = Number(env.BREVO_DOI_TEMPLATE_ID);
    if (!env.BREVO_API_KEY || !listId || !templateId || !env.CONFIRMED_URL) {
      return reply({ status: "error", reason: "not_configured" }, 503, cors);
    }

    let form;
    try {
      form = await request.json();
    } catch {
      return reply({ status: "error", reason: "invalid" }, 400, cors);
    }
    const email = typeof form?.email === "string" ? form.email.trim() : "";
    const valid = email.length <= 254 && EMAIL.test(email)
      && form.consent === true                       // the box on the form was ticked
      && !form.website                               // hidden field: only bots fill it in
      && (form.language === undefined || LANGUAGES.has(form.language));
    if (!valid) return reply({ status: "error", reason: "invalid" }, 400, cors);

    let answer;
    try {
      answer = await fetch(BREVO_DOI, {
        method: "POST",
        headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ email, includeListIds: [listId], templateId, redirectionUrl: env.CONFIRMED_URL }),
      });
    } catch (error) {
      console.error("Brevo did not answer", error);
      return reply({ status: "error", reason: "provider" }, 502, cors);
    }
    // 201: new contact, 204: known contact. Either way Brevo sends the confirmation email.
    if (answer.status === 201 || answer.status === 204) return reply({ status: "pending" }, 200, cors);
    console.error("Brevo refused", answer.status, await answer.text().catch(() => ""));
    return reply({ status: "error", reason: "provider" }, 502, cors);
  },
};
