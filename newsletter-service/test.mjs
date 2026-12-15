// Checks the newsletter Worker without Brevo: node newsletter-service/test.mjs
import assert from "node:assert/strict";
import worker from "./worker.js";

const SITE = "https://emirpolat-fext.github.io";
const env = { BREVO_API_KEY: "test-key", BREVO_LIST_ID: "7", BREVO_DOI_TEMPLATE_ID: "12", CONFIRMED_URL: `${SITE}/ai-robotech-preview/#en-blog`, ALLOWED_ORIGINS: SITE };
const calls = [];
let brevo = () => new Response(null, { status: 201 });
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return brevo(); };
console.error = () => {};

const post = (body, { origin = SITE, settings = env, path = "/subscribe" } = {}) =>
  worker.fetch(new Request(`https://worker.example${path}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }), settings);
const good = { email: "tester@example.org", language: "en", consent: true, website: "" };
let passed = 0;
async function check(name, run) { await run(); passed += 1; console.log(`ok  ${name}`); }

await check("accepted by Brevo: pending, with the right request to Brevo", async () => {
  const answer = await post(good);
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { status: "pending" });
  assert.equal(answer.headers.get("access-control-allow-origin"), SITE);
  const { url, init } = calls.at(-1);
  assert.equal(url, "https://api.brevo.com/v3/contacts/doubleOptinConfirmation");
  assert.equal(init.headers["api-key"], "test-key");
  assert.deepEqual(JSON.parse(init.body), { email: "tester@example.org", includeListIds: [7], templateId: 12, redirectionUrl: env.CONFIRMED_URL });
});
await check("known contact (204) is also pending", async () => {
  brevo = () => new Response(null, { status: 204 });
  assert.deepEqual(await (await post(good)).json(), { status: "pending" });
});
await check("Brevo refuses: error, never pending", async () => {
  brevo = () => new Response('{"code":"invalid_parameter"}', { status: 400 });
  const answer = await post(good);
  assert.equal(answer.status, 502);
  assert.deepEqual(await answer.json(), { status: "error", reason: "provider" });
});
await check("Brevo unreachable: error", async () => {
  brevo = () => { throw new Error("network"); };
  assert.equal((await post(good)).status, 502);
});
brevo = () => new Response(null, { status: 201 });
await check("no consent, bad address, bot field, bad language, broken JSON: refused before Brevo", async () => {
  const before = calls.length;
  for (const body of [{ ...good, consent: false }, { ...good, consent: "yes" }, { ...good, email: "not-an-address" }, { ...good, website: "http://spam" }, { ...good, language: "xx" }, "{"]) {
    const answer = await post(body);
    assert.equal(answer.status, 400, JSON.stringify(body));
  }
  assert.equal(calls.length, before);
});
await check("other websites are refused, the preflight only for the website", async () => {
  assert.equal((await post(good, { origin: "https://evil.example" })).status, 403);
  const ok = await worker.fetch(new Request("https://worker.example/subscribe", { method: "OPTIONS", headers: { origin: SITE } }), env);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-headers"), "content-type");
  const bad = await worker.fetch(new Request("https://worker.example/subscribe", { method: "OPTIONS", headers: { origin: "https://evil.example" } }), env);
  assert.equal(bad.status, 403);
});
await check("missing settings: not_configured, nothing sent", async () => {
  const before = calls.length;
  const answer = await post(good, { settings: { ...env, BREVO_API_KEY: "" } });
  assert.equal(answer.status, 503);
  assert.deepEqual(await answer.json(), { status: "error", reason: "not_configured" });
  assert.equal(calls.length, before);
});
await check("other paths and methods", async () => {
  assert.equal((await post(good, { path: "/" })).status, 404);
  assert.equal((await worker.fetch(new Request("https://worker.example/subscribe", { headers: { origin: SITE } }), env)).status, 405);
});
console.log(`${passed} checks passed.`);
