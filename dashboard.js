// Tableau de bord Ak27 : compte, boutique (Stripe), telechargement, notes de version.
// Le serveur Ak27 garde les comptes ; ici on ne garde que le jeton de session du navigateur.
(() => {
  const API = "https://ak27-manager-bot.fadehost.app";
  const DEMO = new URLSearchParams(location.search).has("demo"); // apercu du design sans serveur
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const store = {
    get() { try { return localStorage.getItem("ak27.token") || ""; } catch { return ""; } },
    set(v) { try { v ? localStorage.setItem("ak27.token", v) : localStorage.removeItem("ak27.token"); } catch { } },
  };
  let token = store.get(), me = null, mode = "login";

  const toast = msg => { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 3200); };
  const money = (cents, cur) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: (cur || "eur").toUpperCase() }).format(cents / 100); } catch { return (cents / 100).toFixed(2) + " " + cur; } };
  const day = s => s ? new Date(s * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- donnees de demonstration (?demo)
  const NOPLAN = new URLSearchParams(location.search).get("demo") === "noplan";
  const demo = {
    me: NOPLAN ? { email: "player@ak27.gg", created: 1764000000, plan: "", planUntil: 0, active: false, lifetime: false, creator: "", purchases: [] } : { email: "player@ak27.gg", created: 1764000000, plan: "m1", planUntil: Date.now() / 1000 + 24 * 86400, active: true, lifetime: false, creator: "",
      hwidBound: true, hwidNextReset: 0,
      purchases: [{ time: 1764500000, plan: "m1", amount: 120, currency: "eur", key: "AK27-H7QM-4KXP-9RTW-2NCB" }] },
    plans: { open: !NOPLAN, paypal: !NOPLAN, plans: [
      { id: "m1", name: "1 Month", months: 1, price: 120, currency: "eur" },
      { id: "life", name: "Lifetime", price: 599, currency: "eur", best: true, lifetime: true }] },
    changelog: [
      { version: "2.6.6", time: 1764400000, notes: "3D menu opening, Orange PvP preset, Performance Bar, Hit Sounds, FOV slider." },
      { version: "2.6.5", time: 1764300000, notes: "Fixed a possible black area on screen. Crash reports now name the mod at fault." },
      { version: "2.6.4", time: 1764200000, important: true, notes: "Mod buttons (Essential...) move to an Other panel next to the menu." }],
  };

  async function api(path, body, method) {
    if (DEMO) {
      if (path === "/v1/me") return demo.me;
      if (path === "/v1/plans") return demo.plans;
      if (path === "/v1/changelog") return demo.changelog;
      if (path === "/v1/me/hwid/reset") {
        demo.me = { ...demo.me, hwidBound: false, hwidNextReset: Date.now() / 1000 + 7 * 86400 };
        return { message: "HWID reset: the next PC that plays is linked to your account", account: demo.me };
      }
      if (path === "/v1/auth/forgot") return { message: "If an account uses this email, a reset link was sent to it" };
      if (path === "/v1/me/redeem") {
        if (String(body.key).replace(/[^A-Z0-9]/gi, "").length !== 20) throw new Error("This license key doesn't exist");
        const m = { ...demo.me, active: true, lifetime: true, plan: "life", planUntil: 4102444800,
          purchases: [...demo.me.purchases, { time: Date.now() / 1000, plan: "life", amount: 0, currency: "eur", session: "key:" + body.key.slice(-4) }] };
        demo.me = m; return { plan: "Lifetime", account: m };
      }
      throw new Error("Demo mode: nothing is sent");
    }
    const r = await fetch(API + path, {
      method: method || (body ? "POST" : "GET"),
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => { throw new Error("The Ak27 server can't be reached. Try again in a moment."); });
    const txt = await r.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { }
    if (r.status === 401 && path !== "/v1/auth/login") { signOut(true); throw new Error("Session expired, sign in again"); }
    if (!r.ok) throw new Error((data && data.error) || "Error " + r.status);
    return data;
  }

  // ---------- connexion
  function showAuth() {
    $("#dash").hidden = true; $("#who").hidden = true; $("#auth").hidden = false;
  }
  // modes : login, register, forgot (email seul), reset (nouveau mot de passe depuis le lien recu)
  let resetToken = "";
  function setMode(m) {
    mode = m;
    $$(".tab").forEach(x => x.classList.toggle("on", x.dataset.mode === m));
    $(".tabs").hidden = m === "forgot" || m === "reset";
    $("#emailRow").hidden = m === "reset"; $("#email").required = m !== "reset";
    $("#passRow").hidden = m === "forgot"; $("#password").required = m !== "forgot";
    $("#passLabel").textContent = m === "reset" ? "New password" : "Password";
    $("#password").autocomplete = m === "login" ? "current-password" : "new-password";
    $("#authBtn").textContent = { login: "Sign in", register: "Create account", forgot: "Send me a reset link", reset: "Save my new password" }[m];
    $("#authSub").textContent = { forgot: "Enter the email of your account: we send you a link to choose a new password.", reset: "Choose a new password for your Ak27 account." }[m] || "Sign in to manage your plan and download the launcher.";
    $("#forgotLink").textContent = m === "forgot" || m === "reset" ? "Back to sign in" : "Forgot your password?";
    $("#authErr").textContent = "";
  }
  $$(".tab").forEach(b => b.onclick = () => setMode(b.dataset.mode));
  $("#forgotLink").onclick = e => { e.preventDefault(); setMode(mode === "forgot" || mode === "reset" ? "login" : "forgot"); };
  $("#authForm").onsubmit = async e => {
    e.preventDefault();
    const btn = $("#authBtn"); btn.disabled = true; $("#authErr").textContent = "";
    try {
      if (mode === "forgot") {
        const r = await api("/v1/auth/forgot", { email: $("#email").value });
        toast(r.message); setMode("login");
        return;
      }
      const r = mode === "reset"
        ? await api("/v1/auth/reset", { token: resetToken, password: $("#password").value })
        : await api(mode === "login" ? "/v1/auth/login" : "/v1/auth/register", { email: $("#email").value, password: $("#password").value });
      token = r.token; store.set(token);
      if (mode === "reset") { resetToken = ""; history.replaceState(null, "", location.pathname + location.search + "#account"); toast("Password changed: you are signed in"); }
      await openDash();
    } catch (err) { $("#authErr").textContent = err.message; }
    finally { btn.disabled = false; }
  };
  function signOut(silent) {
    if (token && !silent && !DEMO) api("/v1/auth/logout", {}).catch(() => { });
    token = ""; store.set(""); me = null; showAuth();
  }
  $("#logout").onclick = () => signOut(false);

  // ---------- tableau de bord
  async function openDash() {
    me = await api("/v1/me");
    $("#auth").hidden = true; $("#dash").hidden = false; $("#who").hidden = false;
    $("#whoEmail").textContent = me.email; $("#whoAvatar").textContent = (me.email || "A")[0].toUpperCase();
    renderAccount();
    route();
    if (new URLSearchParams(location.search).has("paid")) toast("Payment received: your plan is being activated");
    paypalReturn();
  }

  // retour de PayPal : ?paypal=1&token=<commande> (paye) ou ?paypal=0 (annule)
  async function paypalReturn() {
    const q = new URLSearchParams(location.search), pp = q.get("paypal"), order = q.get("token") || "";
    if (pp === null) return;
    history.replaceState(null, "", location.pathname + (pp === "1" ? "#account" : "#shop"));
    route();
    if (pp !== "1" || !order) { toast("PayPal payment cancelled: nothing was charged"); return; }
    toast("Checking your PayPal payment…");
    try {
      const r = await api("/v1/paypal/capture", { order });
      if (r.status === "done") { me = await api("/v1/me"); renderAccount(); toast("Payment received: your plan is active and your key is in Purchases"); }
      else if (r.status === "pending") toast("PayPal is still checking your payment: your plan will be added by itself");
      else toast("The PayPal payment was not finished: nothing was charged");
    } catch (err) { toast(err.message + ". If you paid, open a ticket: your payment is safe."); }
  }

  function renderAccount() {
    const on = me.active;
    $("#planState").textContent = me.lifetime ? "Lifetime" : on ? "Active" : "No plan";
    $("#planState").classList.toggle("on", on);
    $("#planUntil").textContent = me.lifetime ? "Yours forever, every update included." : on ? "Until " + day(me.planUntil) : "A plan is needed to play with the Ak27 launcher.";
    $("#planCta").textContent = me.lifetime ? "See the shop" : on ? "Extend my plan" : "See plans";
    $("#planCta").hidden = !!me.lifetime;
    $("#accEmail").textContent = me.email;
    $("#accSince").textContent = day(me.created);
    $("#accCreator").textContent = me.creator || "None";
    const p = me.purchases || [];
    const planName = id => id === "life" ? "Lifetime" : id === "m1" ? "1 Month" : id;
    $("#purchases").innerHTML = p.length ? p.slice().reverse().map(x => {
      const viaKey = String(x.session || "").startsWith("key:");
      const right = viaKey ? "License key ····" + esc(x.session.slice(4)) : esc(money(x.amount, x.currency));
      const key = x.key ? `<div class="pkey"><code>${esc(x.key)}</code><button class="ghost copy" type="button" data-copy="${esc(x.key)}">Copy</button></div>` : "";
      return `<div class="row prow"><div><span>${esc(day(x.time))} · ${esc(planName(x.plan))}</span>${x.blacklisted ? ` <span class="bl">Blacklisted</span>` : ""}${key}</div><b>${right}</b></div>`;
    }).join("") : `<div class="muted">No purchase yet.</div>`;
    $$("[data-copy]").forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast("Key copied")).catch(() => { }));
    // lien au PC (HWID)
    const next = me.hwidNextReset || 0, wait = next > Date.now() / 1000;
    $("#hwState").textContent = !me.hwidBound ? "No PC linked yet: the first PC that plays with your account gets linked."
      : wait ? "Linked to your PC. Next reset possible on " + day(next) + "." : "Linked to your PC. Changing PC? Reset it (once a week).";
    $("#hwBtn").disabled = !me.hwidBound || wait;
  }

  async function renderShop() {
    const box = $("#plans");
    box.innerHTML = `<div class="empty">Loading plans…</div>`;
    try {
      const d = await api("/v1/plans");
      const plans = d.plans || [];
      if (!plans.length) { box.innerHTML = `<div class="empty">Plans open soon. Join the Discord to be told first.</div>`; return; }
      const monthly = plans.filter(p => !p.lifetime && p.months > 0), base = monthly.length ? Math.max(...monthly.map(p => p.price / p.months)) : 0;
      const disc = d.discount || 0;
      // paiements pas encore ouverts : les cles se donnent sur Discord
      $("#shopSoon").hidden = !!(d.open || d.paypal);
      $("#agree").closest("label").hidden = !(d.open || d.paypal);
      box.innerHTML = plans.map((p, i) => {
        const final = disc ? Math.round(p.price * (100 - disc) / 100) : p.price;
        const save = !p.lifetime && base ? Math.round((1 - p.price / p.months / base) * 100) : 0;
        const months = p.lifetime ? 0 : p.months;
        return `<div class="plan ${p.best ? "best" : ""}">
          ${p.best ? `<span class="badge">BEST VALUE</span>` : ""}
          <h3>${esc(p.name)}</h3><div class="sub">${p.lifetime ? "Ak27 licence · forever" : `Ak27 licence · ${months} month${months > 1 ? "s" : ""}`}</div>
          <div class="price">${esc(money(final, p.currency))}</div>
          ${disc ? `<div class="old">${esc(money(p.price, p.currency))}</div>` : ""}
          <div class="per">${p.lifetime ? "one payment, every update forever" : months > 1 ? esc(money(Math.round(final / months), p.currency)) + " a month" : "renew when you want"}${save > 0 ? `<span class="save">Save ${save}%</span>` : ""}</div>
          ${d.open ? `<button class="btn ${p.best ? "pri" : ""}" data-buy="${esc(p.id)}" type="button">${d.paypal ? "Pay by card" : "Buy"}</button>` : ""}
          ${d.paypal ? `<button class="btn pp" data-pp="${esc(p.id)}" type="button">Pay with <b>PayPal</b></button>` : ""}
          ${!d.open && !d.paypal ? `<button class="btn" type="button" disabled>Soon</button>` : ""}
        </div>`;
      }).join("");
      // PayPal : le serveur cree la commande, le joueur paie sur PayPal puis revient ici (?paypal=1)
      $$("[data-pp]").forEach(b => b.onclick = async () => {
        $("#shopErr").textContent = "";
        if (!$("#agree").checked) { $("#shopErr").textContent = "Tick the box above to accept the terms of sale first."; $("#agree").focus(); return; }
        b.disabled = true;
        try { const r = await api("/v1/paypal/order", { plan: b.dataset.pp, agree: true }); location.href = r.url; }
        catch (err) { $("#shopErr").textContent = err.message; b.disabled = false; }
      });
      $$("[data-buy]").forEach(b => b.onclick = async () => {
        $("#shopErr").textContent = "";
        if (!$("#agree").checked) { $("#shopErr").textContent = "Tick the box above to accept the terms of sale first."; $("#agree").focus(); return; }
        b.disabled = true;
        try { const r = await api("/v1/checkout", { plan: b.dataset.buy, agree: true }); location.href = r.url; }
        catch (err) { $("#shopErr").textContent = err.message; b.disabled = false; }
      });
      if (me.creator) { $("#creatorIn").value = me.creator; $("#creatorIn").disabled = true; $("#creatorBtn").disabled = true; }
    } catch (err) { box.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
  }
  // cle de licence (Account et Shop)
  $$(".keyBtn").forEach(btn => btn.onclick = async () => {
    const box = btn.closest(".page"), inp = box.querySelector(".keyIn"), err = box.querySelector(".keyErr");
    err.textContent = ""; btn.disabled = true;
    try {
      const r = await api("/v1/me/redeem", { key: inp.value });
      me = r.account; inp.value = "";
      renderAccount(); renderDownload(); toast(`Key redeemed: ${r.plan} added to your account`);
      if (location.hash === "#shop") location.hash = "#account";
    } catch (e) { err.textContent = e.message; }
    finally { btn.disabled = false; }
  });
  $$(".keyIn").forEach(i => i.oninput = () => { const c = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (/^AK27/.test(c)) i.value = c.match(/.{1,4}/g).join("-"); });

  $("#hwBtn").onclick = async () => {
    if (!confirm("Unlink your PC? The next PC that plays with your account gets linked. You can do this once a week.")) return;
    $("#hwErr").textContent = "";
    try { const r = await api("/v1/me/hwid/reset", {}); me = r.account; renderAccount(); toast(r.message); }
    catch (e) { $("#hwErr").textContent = e.message; }
  };

  $("#creatorBtn").onclick = async () => {
    $("#shopErr").textContent = "";
    try {
      const r = await api("/v1/me/creator", { code: $("#creatorIn").value });
      me.creator = r.creator; toast(`Code ${r.creator} applied: -${r.discount}% on your plans`);
      renderAccount(); renderShop();
    } catch (err) { $("#shopErr").textContent = err.message; }
  };

  function renderDownload() {
    $("#dlInfo").textContent = me.active ? "Windows 10 / 11 · 64-bit · ready to download" : "A plan is needed to download: buy one or redeem a license key";
    $("#dlBtn").textContent = me.active ? "Download" : "See plans";
  }
  $("#dlBtn").onclick = async () => {
    if (!me.active) { location.hash = "#shop"; return; }
    $("#dlErr").textContent = "";
    // lien personnel, valable quelques minutes : le fichier n'est pas public
    try {
      const r = await api("/v1/download");
      location.href = r.url;
      toast("Downloading Ak27 " + r.version);
      $("#dlInfo").textContent = "Ak27 " + r.version + " · SHA-256 " + r.sha256;
    }
    catch (err) { $("#dlErr").textContent = err.message; }
  };

  async function renderChangelog() {
    const box = $("#changes");
    box.innerHTML = `<div class="empty">Loading…</div>`;
    try {
      const list = await api("/v1/changelog");
      box.innerHTML = list.length ? list.map(c => `<article class="change"><header><span class="ver">${esc(c.version)}</span><span class="date">${esc(day(c.time))}</span>${c.important ? `<span class="imp">Important</span>` : ""}</header>
        <div class="notes">${esc(c.notes).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^## (.+)$/gm, "<b>$1</b>")}</div></article>`).join("")
        : `<div class="empty">No update yet.</div>`;
    } catch (err) { box.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
  }

  $("#pwForm").onsubmit = async e => {
    e.preventDefault(); $("#pwErr").textContent = "";
    try {
      const r = await api("/v1/me/password", { old: $("#pwOld").value, new: $("#pwNew").value });
      token = r.token; store.set(token); e.target.reset(); toast("Password changed");
    } catch (err) { $("#pwErr").textContent = err.message; }
  };

  // ---------- pages (#account, #shop...)
  const titles = { account: "Account", shop: "Shop", download: "Download", changelog: "Changelog", security: "Security", support: "Support" };
  function route() {
    if (!me) return;
    let p = (location.hash || "#account").slice(1);
    if (!titles[p]) p = "account";
    $$(".page").forEach(x => x.classList.toggle("on", x.dataset.page === p));
    $$("#nav a").forEach(a => a.classList.toggle("on", a.dataset.p === p));
    $("#crumb").textContent = titles[p];
    if (p === "shop") renderShop();
    if (p === "download") renderDownload();
    if (p === "changelog") renderChangelog();
  }
  addEventListener("hashchange", route);

  // ---------- petales violets qui tombent
  (() => {
    const cv = $("#petals"), g = cv.getContext("2d");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let W, H, ps = [];
    const size = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; };
    size(); addEventListener("resize", size);
    for (let i = 0; i < 26; i++) ps.push({ x: Math.random() * W, y: Math.random() * H, s: 4 + Math.random() * 6, v: .3 + Math.random() * .7, a: Math.random() * 6.28, w: .5 + Math.random() });
    const tick = () => {
      g.clearRect(0, 0, W, H);
      for (const p of ps) {
        p.y += p.v; p.x += Math.sin(p.a += .01) * p.w * .4;
        if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; }
        g.save(); g.translate(p.x, p.y); g.rotate(p.a);
        g.fillStyle = "rgba(216,180,254,.55)";
        for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.ellipse(p.s * .5, 0, p.s * .5, p.s * .28, 0, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = "rgba(255,255,255,.7)"; g.beginPath(); g.arc(0, 0, p.s * .15, 0, 7); g.fill();
        g.restore();
      }
      requestAnimationFrame(tick);
    };
    tick();
  })();

  // ---------- demarrage
  if (location.hash.startsWith("#reset=")) {
    // lien "mot de passe oublie" recu par email
    resetToken = decodeURIComponent(location.hash.slice(7));
    history.replaceState(null, "", location.pathname + location.search);
    showAuth(); setMode("reset");
  } else if (token || DEMO) openDash().catch(() => showAuth());
  else showAuth();
})();
