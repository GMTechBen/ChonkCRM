// Chonk embeddable donation widget. Dependency-free; drop into any page:
//
//   <div id="give"></div>
//   <script src="https://cdn.example.org/chonk-embed.js"></script>
//   <script>Chonk.mountDonation('#give', { apiUrl: 'https://api.example.org', pageSlug: 'spring' })</script>
//
// Talks only to the public API (/public/*). For card charges it currently sends a
// placeholder token (works with the mock/manual processor); Stripe Elements
// tokenization slots in where noted.

interface MountOptions {
  apiUrl: string;
  pageSlug?: string;
  p2pSlug?: string;
  presetAmounts?: number[]; // cents; overrides page config
}

interface DonationPage {
  title: string;
  intro?: string;
  allow_recurring: boolean;
  allow_chapter_designation: boolean;
  config: { preset_amounts?: number[]; currency?: string };
}

interface Chapter { id: string; name: string }

const STYLE = `
.ocrm{max-width:420px;margin:0 auto;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a}
.ocrm *{box-sizing:border-box}
.ocrm-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:20px;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.ocrm h2{font-size:20px;margin:0 0 4px}
.ocrm p.intro{color:#64748b;font-size:14px;margin:0 0 16px}
.ocrm-toggle{display:flex;background:#f1f5f9;border-radius:10px;padding:4px;margin-bottom:16px}
.ocrm-toggle button{flex:1;border:0;background:transparent;padding:8px;border-radius:8px;font-weight:600;font-size:14px;cursor:pointer;color:#475569}
.ocrm-toggle button.active{background:#0f172a;color:#fff}
.ocrm-amts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}
.ocrm-amts button{border:1px solid #cbd5e1;background:#fff;padding:12px;border-radius:10px;font-size:16px;font-weight:600;cursor:pointer}
.ocrm-amts button.active{border-color:#0f172a;background:#0f172a;color:#fff}
.ocrm label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}
.ocrm input,.ocrm select{width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px}
.ocrm-give{width:100%;margin-top:16px;padding:14px;border:0;border-radius:10px;background:#0f172a;color:#fff;font-size:16px;font-weight:700;cursor:pointer}
.ocrm-give:disabled{opacity:.5}
.ocrm-msg{margin-top:12px;padding:10px;border-radius:10px;font-size:14px}
.ocrm-ok{background:#dcfce7;color:#166534}
.ocrm-err{background:#fee2e2;color:#991b1b}
.ocrm-secure{margin-top:10px;text-align:center;color:#94a3b8;font-size:12px}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    let d = r.statusText;
    try { d = (await r.json()).detail || d; } catch { /* ignore */ }
    throw new Error(d);
  }
  return r.json();
}

// ---- Cloudflare Turnstile ---------------------------------------------------
// The public API verifies a Turnstile token on every submit when TURNSTILE_SECRET
// is set (and passes through when it isn't). These helpers fetch the sitekey from
// the API's /public/config, load Cloudflare's script, render a widget, and expose
// the latest token. When no sitekey is configured they're a no-op, so the widget
// simply never appears and the backend pass-through accepts the submit.
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

interface PublicConfig { turnstile_sitekey: string; ga_measurement_id?: string }
let configPromise: Promise<PublicConfig> | null = null;
function publicConfig(apiUrl: string): Promise<PublicConfig> {
  if (!configPromise) {
    configPromise = j<PublicConfig>(`${apiUrl}/public/config`).catch(() => ({ turnstile_sitekey: "" }));
  }
  return configPromise;
}

// Fire a GA4 conversion event into the HOST page's existing analytics. We never
// inject our own GA script onto a third-party site — the host owns its analytics;
// we only contribute the event when the host already has gtag or a dataLayer.
// (On our own Hugo marketing site, which loads GA, embed conversions are captured
// automatically.) No-op when the host has no analytics.
function hostGAEvent(name: string, params: Record<string, unknown>): void {
  try {
    if (typeof window.gtag === "function") {
      window.gtag("event", name, params);
    } else if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: name, ...params });
    }
  } catch { /* analytics must never break a checkout */ }
}

let scriptPromise: Promise<void> | null = null;
function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Turnstile script failed to load"));
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

function waitFor(cond: () => boolean, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => { if (cond() || Date.now() - start > ms) resolve(); else setTimeout(tick, 100); };
    tick();
  });
}

interface CaptchaHandle { required: boolean; token: () => string; reset: () => void }
const NO_CAPTCHA: CaptchaHandle = { required: false, token: () => "", reset: () => {} };

async function mountCaptcha(holder: HTMLElement, apiUrl: string, action: string): Promise<CaptchaHandle> {
  const { turnstile_sitekey } = await publicConfig(apiUrl);
  if (!turnstile_sitekey) return NO_CAPTCHA;
  let tok = "";
  let id: string | undefined;
  holder.style.marginTop = "12px";
  try {
    await loadTurnstileScript();
    await waitFor(() => !!window.turnstile, 3000); // explicit-render script may still be initializing
    id = window.turnstile!.render(holder, {
      sitekey: turnstile_sitekey,
      action,
      callback: (t: string) => { tok = t; },
      "expired-callback": () => { tok = ""; },
      "error-callback": () => { tok = ""; },
    });
  } catch { /* leave required=true with no token; submit will prompt the donor */ }
  return {
    required: true,
    token: () => tok,
    reset: () => { tok = ""; if (id && window.turnstile) window.turnstile.reset(id); },
  };
}

export async function mountDonation(target: string | HTMLElement, opts: MountOptions): Promise<void> {
  const root = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!root) throw new Error("Chonk: mount target not found");
  if (!document.getElementById("ocrm-style")) {
    const s = el("style"); s.id = "ocrm-style"; s.textContent = STYLE; document.head.appendChild(s);
  }

  let page: DonationPage | null = null;
  if (opts.pageSlug) {
    try { page = await j<DonationPage>(`${opts.apiUrl}/public/donation-pages/${opts.pageSlug}`); }
    catch { /* fall back to defaults */ }
  }
  const currency = page?.config?.currency || "USD";
  const presets = opts.presetAmounts || page?.config?.preset_amounts || [2500, 5000, 10000, 25000];
  const allowRecurring = page?.allow_recurring ?? true;
  const allowChapter = page?.allow_chapter_designation ?? false;

  let chapters: Chapter[] = [];
  if (allowChapter) {
    try { chapters = await j<Chapter[]>(`${opts.apiUrl}/public/chapters`); } catch { /* ignore */ }
  }

  const state = { recurring: false, amount: presets[1] ?? presets[0] };

  const card = el("div", { class: "ocrm-card" });
  card.appendChild(el("h2", {}, page?.title || "Make a donation"));
  if (page?.intro) card.appendChild(el("p", { class: "intro" }, page.intro));

  // One-time / monthly toggle
  if (allowRecurring) {
    const tg = el("div", { class: "ocrm-toggle" });
    const once = el("button", { class: "active" }, "One-time");
    const monthly = el("button", {}, "Monthly");
    once.onclick = () => { state.recurring = false; once.classList.add("active"); monthly.classList.remove("active"); };
    monthly.onclick = () => { state.recurring = true; monthly.classList.add("active"); once.classList.remove("active"); };
    tg.append(once, monthly);
    card.appendChild(tg);
  }

  // Amount buttons
  const amts = el("div", { class: "ocrm-amts" });
  const amtButtons: HTMLButtonElement[] = [];
  presets.forEach((cents) => {
    const b = el("button", {}, fmt(cents, currency));
    if (cents === state.amount) b.classList.add("active");
    b.onclick = () => { state.amount = cents; amtButtons.forEach((x) => x.classList.remove("active")); b.classList.add("active"); custom.value = ""; };
    amtButtons.push(b);
    amts.appendChild(b);
  });
  card.appendChild(amts);

  const customLabel = el("label", {}, `Other amount (${currency})`);
  const custom = el("input", { type: "number", min: "1", placeholder: "0.00", inputmode: "decimal" });
  custom.oninput = () => {
    amtButtons.forEach((x) => x.classList.remove("active"));
    state.amount = Math.round(parseFloat(custom.value || "0") * 100);
  };
  card.append(customLabel, custom);

  // Chapter designation
  let chapterSelect: HTMLSelectElement | null = null;
  if (allowChapter && chapters.length) {
    card.appendChild(el("label", {}, "Designate to a chapter"));
    chapterSelect = el("select");
    chapterSelect.appendChild(el("option", { value: "" }, "Where needed most"));
    chapters.forEach((c) => chapterSelect!.appendChild(el("option", { value: c.id }, c.name)));
    card.appendChild(chapterSelect);
  }

  // Donor
  card.appendChild(el("label", {}, "Email"));
  const email = el("input", { type: "email", placeholder: "you@example.org", required: "true" });
  card.appendChild(email);
  card.appendChild(el("label", {}, "Name (optional)"));
  const name = el("input", { type: "text", placeholder: "First Last" });
  card.appendChild(name);

  // Captcha widget (renders only when the API has a Turnstile sitekey configured).
  const capHolder = el("div");
  card.appendChild(capHolder);
  const captcha = await mountCaptcha(capHolder, opts.apiUrl, "donate");

  const msg = el("div");
  const give = el("button", { class: "ocrm-give" }, "Donate");
  give.onclick = async () => {
    msg.className = ""; msg.textContent = "";
    if (!email.value) { showErr(msg, "Please enter your email"); return; }
    if (state.amount <= 0) { showErr(msg, "Please choose an amount"); return; }
    if (captcha.required && !captcha.token()) { showErr(msg, "Please complete the verification"); return; }
    give.disabled = true; give.textContent = "Processing…";
    const [first, ...rest] = name.value.trim().split(" ");
    try {
      // TODO: replace placeholder token with a Stripe Elements payment-method id.
      const res = await j<{ status: string }>(`${opts.apiUrl}/public/donations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page_slug: opts.pageSlug,
          p2p_slug: opts.p2pSlug,
          email: email.value,
          first_name: first || "",
          last_name: rest.join(" "),
          amount_cents: state.amount,
          recurring: state.recurring,
          frequency: state.recurring ? "month" : undefined,
          chapter_id: chapterSelect?.value || undefined,
          method: "card",
          token: "tok_embed_demo",
          captcha_token: captcha.token() || undefined,
        }),
      });
      showOk(msg, `Thank you! Your ${state.recurring ? "monthly " : ""}gift of ${fmt(state.amount, currency)} was received (${res.status}).`);
      hostGAEvent("donation_complete", { value: state.amount / 100, recurring: state.recurring, page: opts.pageSlug || opts.p2pSlug });
      give.textContent = "Donate again";
    } catch (e) {
      showErr(msg, e instanceof Error ? e.message : "Something went wrong");
      give.textContent = "Donate";
    } finally {
      give.disabled = false;
      captcha.reset(); // single-use token — refresh for the next submit
    }
  };
  card.appendChild(give);
  card.appendChild(msg);
  card.appendChild(el("p", { class: "ocrm-secure" }, "🔒 Secure donation • powered by Chonk"));

  const wrap = el("div", { class: "ocrm" });
  wrap.appendChild(card);
  root.innerHTML = "";
  root.appendChild(wrap);
}

interface MemberOptions { apiUrl: string; currency?: string }
interface MembershipType { id: string; name: string; tier?: string; price_cents: number; duration_unit: string }

// mountMembership renders a membership tier picker + guest signup.
export async function mountMembership(target: string | HTMLElement, opts: MemberOptions): Promise<void> {
  const root = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!root) throw new Error("Chonk: mount target not found");
  if (!document.getElementById("ocrm-style")) {
    const s = el("style"); s.id = "ocrm-style"; s.textContent = STYLE; document.head.appendChild(s);
  }
  const currency = opts.currency || "USD";
  let types: MembershipType[] = [];
  try { types = await j<MembershipType[]>(`${opts.apiUrl}/public/membership-types`); } catch { /* ignore */ }

  const state = { typeId: types[0]?.id || "" };
  const card = el("div", { class: "ocrm-card" });
  card.appendChild(el("h2", {}, "Become a member"));

  const amts = el("div", { class: "ocrm-amts" });
  const btns: HTMLButtonElement[] = [];
  types.forEach((t) => {
    const b = el("button", {}, `${t.name} · ${fmt(t.price_cents, currency)}/${t.duration_unit === "year" ? "yr" : t.duration_unit}`);
    b.style.gridColumn = "1 / -1";
    if (t.id === state.typeId) b.classList.add("active");
    b.onclick = () => { state.typeId = t.id; btns.forEach((x) => x.classList.remove("active")); b.classList.add("active"); };
    btns.push(b);
    amts.appendChild(b);
  });
  card.appendChild(amts);

  card.appendChild(el("label", {}, "Email"));
  const email = el("input", { type: "email", placeholder: "you@example.org" });
  card.appendChild(email);
  card.appendChild(el("label", {}, "Name (optional)"));
  const name = el("input", { type: "text", placeholder: "First Last" });
  card.appendChild(name);

  const capHolder = el("div");
  card.appendChild(capHolder);
  const captcha = await mountCaptcha(capHolder, opts.apiUrl, "membership");

  const msg = el("div");
  const join = el("button", { class: "ocrm-give" }, "Join");
  join.onclick = async () => {
    msg.className = ""; msg.textContent = "";
    if (!email.value || !state.typeId) { showErr(msg, "Choose a tier and enter your email"); return; }
    if (captcha.required && !captcha.token()) { showErr(msg, "Please complete the verification"); return; }
    join.disabled = true; join.textContent = "Processing…";
    const [first, ...rest] = name.value.trim().split(" ");
    try {
      const res = await j<{ status: string }>(`${opts.apiUrl}/public/memberships/join`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.value, first_name: first || "", last_name: rest.join(" "), type_id: state.typeId, method: "card", token: "tok_embed_demo", captcha_token: captcha.token() || undefined }),
      });
      showOk(msg, `Welcome! Your membership is ${res.status}.`);
      hostGAEvent("membership_join", { type_id: state.typeId });
    } catch (e) {
      showErr(msg, e instanceof Error ? e.message : "Something went wrong");
      join.textContent = "Join";
    } finally { join.disabled = false; captcha.reset(); }
  };
  card.appendChild(join);
  card.appendChild(msg);

  const wrap = el("div", { class: "ocrm" });
  wrap.appendChild(card);
  root.innerHTML = "";
  root.appendChild(wrap);
}

interface EventOptions { apiUrl: string; slug: string }
interface EventInfo {
  title: string; description?: string; location?: string;
  prices?: { id: string; label: string; amount_cents: number; currency: string }[];
}

// mountEventSignup renders an event registration form for a public event slug.
export async function mountEventSignup(target: string | HTMLElement, opts: EventOptions): Promise<void> {
  const root = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!root) throw new Error("Chonk: mount target not found");
  if (!document.getElementById("ocrm-style")) {
    const s = el("style"); s.id = "ocrm-style"; s.textContent = STYLE; document.head.appendChild(s);
  }
  let ev: EventInfo;
  try { ev = await j<EventInfo>(`${opts.apiUrl}/public/events/${opts.slug}`); }
  catch (e) { root.textContent = e instanceof Error ? e.message : "Event not found"; return; }

  const prices = ev.prices || [];
  const state = { priceId: prices[0]?.id || "" };
  const card = el("div", { class: "ocrm-card" });
  card.appendChild(el("h2", {}, ev.title));
  if (ev.location) card.appendChild(el("p", { class: "intro" }, ev.location));

  if (prices.length) {
    const amts = el("div", { class: "ocrm-amts" });
    const btns: HTMLButtonElement[] = [];
    prices.forEach((p) => {
      const label = p.amount_cents > 0 ? `${p.label} · ${fmt(p.amount_cents, p.currency)}` : `${p.label} · Free`;
      const b = el("button", {}, label);
      b.style.gridColumn = "1 / -1";
      if (p.id === state.priceId) b.classList.add("active");
      b.onclick = () => { state.priceId = p.id; btns.forEach((x) => x.classList.remove("active")); b.classList.add("active"); };
      btns.push(b);
      amts.appendChild(b);
    });
    card.appendChild(amts);
  }

  card.appendChild(el("label", {}, "Email"));
  const email = el("input", { type: "email", placeholder: "you@example.org" });
  card.appendChild(email);
  card.appendChild(el("label", {}, "Name (optional)"));
  const name = el("input", { type: "text", placeholder: "First Last" });
  card.appendChild(name);

  const capHolder = el("div");
  card.appendChild(capHolder);
  const captcha = await mountCaptcha(capHolder, opts.apiUrl, "event");

  const msg = el("div");
  const reg = el("button", { class: "ocrm-give" }, "Register");
  reg.onclick = async () => {
    msg.className = ""; msg.textContent = "";
    if (!email.value) { showErr(msg, "Enter your email"); return; }
    if (captcha.required && !captcha.token()) { showErr(msg, "Please complete the verification"); return; }
    reg.disabled = true; reg.textContent = "Registering…";
    const [first, ...rest] = name.value.trim().split(" ");
    try {
      const res = await j<{ status: string }>(`${opts.apiUrl}/public/events/${opts.slug}/register`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.value, first_name: first || "", last_name: rest.join(" "), price_id: state.priceId || undefined, method: "card", token: "tok_embed_demo", captcha_token: captcha.token() || undefined }),
      });
      showOk(msg, res.status === "waitlisted" ? "You're on the waitlist — we'll be in touch!" : "You're registered! See you there.");
      hostGAEvent("event_signup", { event: opts.slug, status: res.status });
    } catch (e) {
      showErr(msg, e instanceof Error ? e.message : "Something went wrong");
      reg.textContent = "Register";
    } finally { reg.disabled = false; captcha.reset(); }
  };
  card.appendChild(reg);
  card.appendChild(msg);

  const wrap = el("div", { class: "ocrm" });
  wrap.appendChild(card);
  root.innerHTML = "";
  root.appendChild(wrap);
}

interface StoreOptions { apiUrl: string; productSlug?: string }
interface ProductVariant { id: string; name: string; price_cents: number; currency: string; on_hand: number }
interface Product { slug: string; name: string; description?: string; variants?: ProductVariant[] }

// mountBuyButton renders a single-product buy widget for a product slug.
export async function mountBuyButton(target: string | HTMLElement, opts: StoreOptions): Promise<void> {
  const root = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!root || !opts.productSlug) throw new Error("Chonk: mount target + productSlug required");
  ensureStyle();
  let p: Product;
  try { p = await j<Product>(`${opts.apiUrl}/public/products/${opts.productSlug}`); }
  catch (e) { root.textContent = e instanceof Error ? e.message : "Product not found"; return; }
  root.innerHTML = "";
  root.appendChild(buyCard(opts.apiUrl, p));
}

// mountStore renders a grid of active products, each with a buy form.
export async function mountStore(target: string | HTMLElement, opts: StoreOptions): Promise<void> {
  const root = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!root) throw new Error("Chonk: mount target not found");
  ensureStyle();
  let products: Product[] = [];
  try { products = await j<Product[]>(`${opts.apiUrl}/public/products`); } catch { /* ignore */ }
  const wrap = el("div", { class: "ocrm" });
  if (!products.length) wrap.appendChild(el("p", { class: "intro" }, "No products available."));
  products.forEach((p) => wrap.appendChild(buyCard(opts.apiUrl, p)));
  root.innerHTML = "";
  root.appendChild(wrap);
}

function buyCard(apiUrl: string, p: Product): HTMLElement {
  const v = (p.variants || [])[0];
  const card = el("div", { class: "ocrm-card" });
  card.style.marginBottom = "16px";
  card.appendChild(el("h2", {}, p.name));
  if (p.description) card.appendChild(el("p", { class: "intro" }, p.description));
  if (!v) { card.appendChild(el("p", { class: "intro" }, "Unavailable")); return card; }
  card.appendChild(el("p", { class: "intro" }, `${fmt(v.price_cents, v.currency)} · ${v.on_hand > 0 ? `${v.on_hand} in stock` : "out of stock"}`));

  card.appendChild(el("label", {}, "Email"));
  const email = el("input", { type: "email", placeholder: "you@example.org" });
  card.appendChild(email);
  // buyCard is synchronous; mount the captcha in the background and capture the
  // handle once ready. The backend still enforces, so a submit before it resolves
  // is rejected server-side rather than slipping through.
  const capHolder = el("div");
  card.appendChild(capHolder);
  let captcha: CaptchaHandle = NO_CAPTCHA;
  void mountCaptcha(capHolder, apiUrl, "store").then((h) => { captcha = h; });
  const msg = el("div");
  const buy = el("button", { class: "ocrm-give" }, `Buy · ${fmt(v.price_cents, v.currency)}`);
  buy.onclick = async () => {
    msg.className = ""; msg.textContent = "";
    if (!email.value) { showErr(msg, "Enter your email"); return; }
    if (captcha.required && !captcha.token()) { showErr(msg, "Please complete the verification"); return; }
    buy.disabled = true; buy.textContent = "Processing…";
    try {
      await j(`${apiUrl}/public/buy`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variant_id: v.id, quantity: 1, email: email.value, method: "card", token: "tok_embed_demo", captcha_token: captcha.token() || undefined }),
      });
      showOk(msg, "Thank you! Your order is confirmed.");
      hostGAEvent("purchase", { value: v.price_cents / 100, currency: v.currency, items: 1 });
      buy.textContent = "Bought ✓";
    } catch (e) {
      showErr(msg, e instanceof Error ? e.message : "Something went wrong");
      buy.textContent = `Buy · ${fmt(v.price_cents, v.currency)}`;
      buy.disabled = false;
      captcha.reset(); // single-use token — refresh for the retry
    }
  };
  card.appendChild(buy);
  card.appendChild(msg);
  return card;
}

function ensureStyle() {
  if (!document.getElementById("ocrm-style")) {
    const s = el("style"); s.id = "ocrm-style"; s.textContent = STYLE; document.head.appendChild(s);
  }
}

function fmt(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);
}
function showOk(m: HTMLElement, t: string) { m.className = "ocrm-msg ocrm-ok"; m.textContent = t; }
function showErr(m: HTMLElement, t: string) { m.className = "ocrm-msg ocrm-err"; m.textContent = t; }
