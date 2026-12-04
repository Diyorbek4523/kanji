// MIRAI 未来 — GitHub Pages + Firebase (Auth + Firestore)
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider, deleteUser,
  setPersistence, browserLocalPersistence,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, updateDoc, setDoc, collection, query, orderBy, limit, writeBatch,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { firebaseConfig, ADMIN_USERNAME, SITE_NAME } from "./firebase-config.js?v=17";
import { KANJI } from "./kanji-data.js?v=17";
import { t, LANG, LANGS, setLang } from "./i18n.js?v=17";
import { READINGS } from "./reading-data.js?v=17";
import { VOCAB } from "./vocab-data.js?v=17";
import { SENTENCES } from "./sentence-data.js?v=17";
import { KINDS, kindUpd, kindLocal, syncStats, startTimeTracker } from "./stats.js?v=17";
import { initReading, viewReadHome, viewReadQuiz, viewReadResult, readLabel } from "./reading.js?v=17";
import { initPractice, viewVocabHome, viewVocabQuiz, viewSentHome, viewSentQuiz, describeAnswer, qtLabel, kindLabel, lessonsLabel, practiceSummaries } from "./practice.js?v=17";

// ---------------- Sozlamalar ----------------
const VOCAB_N = VOCAB.length, SENT_N = SENTENCES.length;
const MASTER_STREAK = 3;   // ketma-ket 3 marta to'g'ri = o'zlashtirilgan
const REVIEW_CLEAR = 2;    // xato kanji ketma-ket 2 marta to'g'ri topilsa ro'yxatdan chiqadi
const EMAIL_DOMAIN = "kanjidojo.app";
const UNITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const MODE_KEYS = ["k2h", "h2k", "p2k", "k2m", "mix"];
const modeName = m => t("km_" + m);
const KMAP = {}; KANJI.forEach(k => KMAP[k.id] = k);
const UNIT_IDS = {}; UNITS.forEach(u => UNIT_IDS[u] = KANJI.filter(k => k.u === u).map(k => k.id));

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);
setPersistence(auth, browserLocalPersistence).catch(() => {});

// ---------------- Yordamchilar ----------------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const readings = k => k.kun.length ? k.on.join("・") + " ／ " + k.kun.join("・") : k.on.join("・");
const fmtDt = ts => {
  if (!ts) return "—";
  const d = new Date(ts); const p = n => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fmtDur = s => `${Math.floor((s || 0) / 60)}:${String((s || 0) % 60).padStart(2, "0")}`;
const unitsLabel = u => (!u || u.length === 10) ? t("units_all") : u.join(", ");
const scoreCls = (c, tt) => "s" + Math.floor(pct(c, tt) / 25);
const parseUnits = s => { const u = [...new Set(String(s || "").split(/[^0-9]+/).map(Number).filter(n => n >= 1 && n <= 10))].sort((a, b) => a - b); return u.length ? u : UNITS.slice(); };
const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
const resultTitle = p => p >= 90 ? t("res_90") : p >= 70 ? t("res_70") : p >= 50 ? t("res_50") : t("res_0");

const app = $("#app");
let flashMsg = null;
const flash = (m, cat = "ok") => { flashMsg = { m, cat }; };
const go = h => { if (location.hash === h) route(); else location.hash = h; };

// ---------------- Holat ----------------
const S = { user: null, profile: null, kstats: null, ready: false };

async function loadProfile() {
  const snap = await getDoc(doc(db, "users", S.user.uid));
  S.profile = snap.exists() ? snap.data() : null;
  return S.profile;
}
async function loadKstats(uid = S.user.uid) {
  const snap = await getDoc(doc(db, "users", uid, "meta", "kstats"));
  const k = snap.exists() ? (snap.data().k || {}) : {};
  if (uid === S.user.uid) S.kstats = k;
  return k;
}

function overview(ks) {
  ks = ks || {};
  const units = UNITS.map(u => {
    const ids = UNIT_IDS[u]; let right = 0, tot = 0, mastered = 0, review = 0;
    ids.forEach(i => { const s = ks[i]; if (!s) return; right += s.r; tot += s.seen;
      if (s.s >= MASTER_STREAK && !s.rv) mastered++; if (s.rv) review++; });
    return { u, n: ids.length, mastered, review, acc: pct(right, tot), tried: tot > 0 };
  });
  const review = Object.keys(ks).filter(i => ks[i].rv && KMAP[i]).map(i => KMAP[i]).sort((a, b) => ks[b.id].w - ks[a.id].w);
  const weak = Object.keys(ks).filter(i => ks[i].w && KMAP[i]).sort((a, b) => (ks[b].w - ks[a].w) || (ks[a].r - ks[b].r)).slice(0, 15).map(i => [KMAP[i], ks[i]]);
  let right = 0, tot = 0; Object.values(ks).forEach(s => { right += s.r; tot += s.seen; });
  return { units, review, weak, mastered: units.reduce((a, x) => a + x.mastered, 0), acc: pct(right, tot), answered: tot };
}

// ---------------- Header ----------------
function renderHeader(active) {
  const me = S.profile;
  // Asosiy sahifada menyu yo'q; bo'lim ichida — "← Asosiy", bo'lim nomi va bo'lim ichki qismlari
  const SEC = {
    kanji: ["漢字", t("nav_kanji"), [["kanji", "#/kanji", "✍️ " + t("sub_test")], ["study", "#/study", "🗂 " + t("nav_study")]]],
    vocab: ["語彙", t("nav_vocab"), [["vocab", "#/vocab", "✍️ " + t("sub_test")], ["vocab-list", "#/vocab?v=list", "📖 " + t("sub_words")]]],
    sent: ["文", t("nav_sent"), [["sent", "#/sent", "✍️ " + t("sub_test")], ["sent-list", "#/sent?v=list", "📖 " + t("sub_grammar")]]],
    read: ["読解", t("nav_read"), []],
    history: ["成績", t("nav_history"), []],
    admin: ["管理", t("nav_admin"), []],
  };
  const secOf = { kanji: "kanji", study: "kanji", vocab: "vocab", "vocab-list": "vocab", sent: "sent", "sent-list": "sent", read: "read", history: "history", admin: "admin" };
  const sec = me && SEC[secOf[active]];
  $("#nav").innerHTML = sec ? `
    <a href="#/" class="nav-back">← ${t("nav_home")}</a>
    <span class="nav-sec"><b>${sec[0]}</b><span class="lbl">${esc(sec[1])}</span></span>
    ${sec[2].map(([k, h, l]) => `<a href="${h}" class="nav-sub ${active === k ? "on" : ""}">${l}</a>`).join("")}` : "";
  $("#nav").classList.toggle("empty", !sec);
  $("#usermenu").hidden = !me;
  $("#fb-link").hidden = !me; $("#fb-link").textContent = "💬 " + t("fb_link");
  $("#um-hist").textContent = "成績 · " + t("nav_history");
  $("#um-pfx").hidden = !(me && me.top3); $("#um-pfx").textContent = "🏷 " + t("pfx_menu");
  if (me) $("#um-name").textContent = me.username;
  $("#um-pw").textContent = t("change_pw");
  $("#logout").textContent = t("logout");
  const dark = document.documentElement.dataset.theme === "dark";
  $("#themesw").textContent = dark ? "☀️" : "🌙";
  $("#themesw").title = t(dark ? "theme_light" : "theme_dark");
  $("#langsw").innerHTML = LANGS.map(l => `<button type="button" data-lang="${l}" class="${l === LANG() ? "on" : ""}">${l.toUpperCase()}</button>`).join("");
}

let curActive = null;
function page(html, active) {
  curActive = active;
  renderHeader(active);
  const f = flashMsg ? `<div class="flash ${flashMsg.cat}">${esc(flashMsg.m)}</div>` : "";
  flashMsg = null;
  app.innerHTML = f + html;
  addEyes(app);
  window.scrollTo(0, 0);
}
// Parol maydonlariga 👁 tugmasi: bosilsa yozilgan parol ko'rinadi
const EYE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
function addEyes(root) {
  root.querySelectorAll("input[type=password]").forEach(inp => {
    const w = document.createElement("span"); w.className = "pw-wrap";
    inp.replaceWith(w); w.append(inp);
    const b = document.createElement("button");
    b.type = "button"; b.className = "pw-eye"; b.innerHTML = EYE; b.title = t("pw_show"); b.setAttribute("aria-label", t("pw_show"));
    b.onclick = e => {
      e.preventDefault();
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      b.innerHTML = show ? EYE_OFF : EYE; b.title = t(show ? "pw_hide" : "pw_show"); b.setAttribute("aria-label", b.title);
      b.classList.toggle("on", show);
    };
    w.append(b);
  });
}
const loading = () => { app.innerHTML = `<div class="card narrow center"><div class="big-kanji spin">待</div><p class="muted">${t("loading")}</p></div>`; };
const errorPage = (msg, k = "無") => page(`<div class="card narrow center"><div class="big-kanji">${k}</div><p>${esc(msg)}</p><a class="btn" href="#/">${t("to_home")}</a></div>`);

// ---------------- Brend: MIRAI 未来 ----------------
const TORII = `<path d="M8 24Q50 35 92 24L90 33Q50 42 10 33Z"/><rect x="17" y="46" width="66" height="7" rx="1"/><path d="M27 35h9l1.5 50h-12z"/><path d="M64 35h9l1.5 50h-12z"/><rect x="46.5" y="36" width="7" height="11"/>`;
// sakura guli (5 gulbarg)
const flower = (x, y, r, rot = 0, o = 1) => `<g transform="translate(${x} ${y}) rotate(${rot})" opacity="${o}">${[0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="${-r * .62}" rx="${r * .52}" ry="${r * .66}" transform="rotate(${a})" fill="#F4C9CF"/>`).join("")}<circle r="${r * .28}" fill="#D9707F"/></g>`;
const HERO_SVG = `<svg class="hero-svg" viewBox="0 0 600 470" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A2440"/><stop offset=".45" stop-color="#6E4A6A"/><stop offset=".78" stop-color="#D99A97"/><stop offset="1" stop-color="#F1D6CB"/></linearGradient>
    <linearGradient id="fuji" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A4262"/><stop offset="1" stop-color="#2E2A40"/></linearGradient>
    <linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F8F6EF" stop-opacity="0"/><stop offset="1" stop-color="#F8F6EF"/></linearGradient>
  </defs>
  <rect width="600" height="470" fill="url(#sky)"/>
  <g fill="#fff" opacity=".7"><circle cx="80" cy="60" r="1.4"/><circle cx="520" cy="40" r="1.2"/><circle cx="450" cy="95" r="1"/><circle cx="150" cy="120" r="1"/><circle cx="560" cy="150" r="1.3"/></g>
  <circle cx="300" cy="262" r="104" fill="#D73A31"/>
  <g fill="#F8F6EF" transform="translate(220 192) scale(1.6)">${TORII}</g>
  <path d="M455 470L560 392L650 450V470Z" fill="#5A4E6C" opacity=".55"/><path d="M-40 470L60 405L150 470Z" fill="#5A4E6C" opacity=".45"/>
  <path d="M50 480L248 356Q300 341 352 356L550 480Z" fill="url(#fuji)"/>
  <path d="M248 356Q300 341 352 356L384 377L362 372L342 389L321 374L300 391L279 374L258 389L238 372L216 377Z" fill="#F8F6EF"/>
  <rect y="405" width="600" height="65" fill="url(#mist)"/>
  <path d="M-10 18C40 28 80 50 110 90M50 32C60 62 58 92 48 120M110 90C120 110 122 130 118 150" stroke="#4A3430" stroke-width="5" fill="none" stroke-linecap="round"/>
  ${flower(110, 90, 13, 10)}${flower(84, 62, 11, 40)}${flower(48, 120, 12, 5)}${flower(118, 150, 11, 25)}${flower(30, 40, 10, 60)}${flower(60, 88, 9, 15, .9)}
  <path d="M610 300C565 292 528 272 500 240M548 280C556 252 553 232 543 217" stroke="#4A3430" stroke-width="4" fill="none" stroke-linecap="round"/>
  ${flower(502, 242, 11, 20)}${flower(542, 218, 10, 50)}${flower(568, 292, 11, 0)}${flower(528, 268, 8, 35, .9)}
  ${flower(420, 150, 5, 30, .8)}${flower(175, 200, 4, 10, .7)}${flower(445, 330, 4, 70, .7)}${flower(150, 290, 5, 45, .75)}
</svg>`;

// ---------------- Kirish / ro'yxatdan o'tish ----------------
function viewAuth(mode) {
  const reg = mode === "register";
  page(`
  <div class="auth">
    <div class="auth-hero">
      ${HERO_SVG}
      <div class="ah-brand">
        <div class="ah-logo"><span class="ah-name">MIRAI</span><span class="ah-bar"></span><span class="ah-jp">未来</span></div>
        <div class="ah-sub">JAPANESE LEARNING PLATFORM</div>
      </div>
      <div class="ah-tag"><span class="ah-pill">🌸 Learn Japanese. Build Your Mirai.</span></div>
    </div>
    <form class="card auth-card" id="authf">
      <div class="kicker jp">${reg ? "はじめまして" : "ようこそ"}</div>
      <h1>${reg ? t("register") : t("login")}</h1>
      <div id="autherr"></div>
      <label>${t("username")}<input name="username" autocomplete="username" required autofocus></label>
      <label>${t("password")}${reg ? ` <small>${t("min6")}</small>` : ""}<input type="password" name="password" autocomplete="${reg ? "new-password" : "current-password"}" required></label>
      ${reg ? `<label>${t("password2")}<input type="password" name="password2" autocomplete="new-password" required></label>` : ""}
      <button class="btn primary wide" id="authbtn">${reg ? t("create_profile") : t("login")}</button>
      <p class="switch">${reg ? `${t("have_profile")} <a href="#/login">${t("login")}</a>` : `${t("no_profile")} <a href="#/register">${t("register_link")}</a>`}</p>
    </form>
  </div>`);
  const f = $("#authf"), err = m => { $("#autherr").innerHTML = `<div class="flash error">${esc(m)}</div>`; $("#authbtn").disabled = false; };
  f.onsubmit = async e => {
    e.preventDefault();
    const username = f.username.value.trim(), lc = username.toLowerCase(), pw = f.password.value;
    $("#authbtn").disabled = true;
    if (!USERNAME_RE.test(username)) return err(t("err_username"));
    try {
      const un = await getDoc(doc(db, "usernames", lc));
      if (reg) {
        if (pw.length < 6) return err(t("err_pw_short"));
        if (pw !== f.password2.value) return err(t("err_pw_mismatch"));
        if (un.exists()) return err(t("err_taken"));
        const email = `${lc}-${Math.random().toString(36).slice(2, 8)}@${EMAIL_DOMAIN}`;
        S.registering = true;
        let cred;
        try { cred = await createUserWithEmailAndPassword(auth, email, pw); }
        catch (e1) { S.registering = false; throw e1; }
        const uid = cred.user.uid, now = Date.now();
        const b = writeBatch(db);
        b.set(doc(db, "usernames", lc), { uid, email });
        b.set(doc(db, "users", uid), {
          username, username_lc: lc, email, isAdmin: lc === ADMIN_USERNAME.toLowerCase(), disabled: false,
          createdAt: now, lastSeen: now, attempts: 0, total: 0, correct: 0, mastered: 0, review: 0,
        });
        try { await b.commit(); }
        catch (e2) {
          console.error(e2); await deleteUser(cred.user).catch(() => {}); S.registering = false;
          return err(t("err_taken2"));
        }
        S.registering = false;
        flash(t("welcome", username));
        await onAuth(cred.user);
      } else {
        if (!un.exists()) return err(t("err_login"));
        await signInWithEmailAndPassword(auth, un.data().email, pw);
      }
    } catch (e) {
      console.error(e);
      const c = e.code || "";
      if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) err(t("err_login"));
      else if (c.includes("too-many-requests")) err(t("err_many"));
      else if (c.includes("network")) err(t("err_network"));
      else err(t("error") + ": " + (e.message || c));
    }
  };
}

function viewPassword() {
  page(`<form class="card narrow" id="pwf"><h1>${t("change_pw")}</h1><div id="pwerr"></div>
    <label>${t("pw_current")}<input type="password" name="old" required autocomplete="current-password"></label>
    <label>${t("pw_new")}<input type="password" name="n1" required autocomplete="new-password"></label>
    <label>${t("pw_new2")}<input type="password" name="n2" required autocomplete="new-password"></label>
    <button class="btn primary wide">${t("save")}</button></form>`);
  const f = $("#pwf"), err = m => $("#pwerr").innerHTML = `<div class="flash error">${esc(m)}</div>`;
  f.onsubmit = async e => {
    e.preventDefault();
    if (f.n1.value.length < 6) return err(t("err_pw_short"));
    if (f.n1.value !== f.n2.value) return err(t("err_pw_mismatch"));
    try {
      await reauthenticateWithCredential(S.user, EmailAuthProvider.credential(S.user.email, f.old.value));
      await updatePassword(S.user, f.n1.value);
      flash(t("pw_changed")); go("#/");
    } catch (e) { err((e.code || "").includes("credential") || (e.code || "").includes("wrong-password") ? t("err_pw_current") : t("error") + ": " + e.message); }
  };
}

// ---------------- Bosh sahifa ----------------
async function viewHome() {
  loading();
  const me = S.profile;
  const [ks, recentSnap, topSnap] = await Promise.all([
    loadKstats(),
    getDocs(query(collection(db, "users", S.user.uid, "attempts"), orderBy("createdAt", "desc"), limit(5))),
    getDocs(query(collection(db, "users"), orderBy("mastered", "desc"), limit(15))),
  ]);
  const ov = overview(ks);
  const recent = recentSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const top = topSnap.docs.map(d => d.data()).filter(u => u.attempts > 0 && !u.disabled)
    .sort((a, b) => (b.mastered - a.mastered) || (b.correct - a.correct)).slice(0, 10);
  const modeInfo = {
    k2h: ["日", "にち・ひ"], h2k: ["にち・ひ", "日"], p2k: ["☀️", "日"], k2m: ["日", t("demo_day")], mix: ["🎲", ""],
  };
  page(`
  <section class="hero">
    <div><h1>${t("nav_kanji")} · 漢字</h1><p class="muted">${t("home_sub")}</p></div>
    <div class="kpis">
      <div class="kpi"><b>${ov.mastered}<small>/112</small></b><span>${t("mastered")}</span></div>
      <div class="kpi"><b>${ov.acc}<small>%</small></b><span>${t("accuracy")}</span></div>
      <div class="kpi"><b>${me.attempts || 0}</b><span>${t("tests_done")}</span></div>
    </div>
  </section>
  ${ov.review.length ? `
  <a class="review-banner" href="#/quiz?review=1&mode=mix&opts=8&n=112">
    <div class="rb-kanji">${ov.review.slice(0, 12).map(k => `<span>${k.k}</span>`).join("")}${ov.review.length > 12 ? `<em>+${ov.review.length - 12}</em>` : ""}</div>
    <div class="rb-text"><b>${t("work_mistakes")}</b><span>${t("kanji_mistakes_n", ov.review.length)}</span></div>
    <span class="btn primary">${t("start")} →</span>
  </a>` : ""}
  <form class="card setup" id="setup">
    <div class="setup-head"><h2>1. ${t("units")}</h2>
      <div class="quick"><button type="button" data-sel="all" class="chip-btn">${t("all")}</button><button type="button" data-sel="1-5" class="chip-btn">1–5</button><button type="button" data-sel="6-10" class="chip-btn">6–10</button><button type="button" data-sel="none" class="chip-btn ghost">${t("clear")}</button></div>
    </div>
    <div class="units">${ov.units.map((u, i) => `
      <label class="unit"><input type="checkbox" name="u" value="${u.u}" ${i === 0 ? "checked" : ""}>
        <span class="unit-box">
          <span class="unit-top"><b>${t("unit")} ${u.u}</b><small>${t("n_items", u.n)}</small></span>
          <span class="unit-k">${UNIT_IDS[u.u].slice(0, 7).map(i => KMAP[i].k).join("")}${UNIT_IDS[u.u].length > 7 ? "…" : ""}</span>
          <span class="bar"><i style="width:${pct(u.mastered, u.n)}%"></i></span>
          <span class="unit-foot">${u.mastered}/${u.n} ${t("mastered")}${u.review ? ` · <em>${t("n_mistakes", u.review)}</em>` : ""}</span>
        </span></label>`).join("")}
    </div>
    <h2>2. ${t("q_type")}</h2>
    <div class="modes">${MODE_KEYS.map(key => `
      <label class="mode"><input type="radio" name="mode" value="${key}" ${key === "mix" ? "checked" : ""}>
        <span class="mode-box"><span class="mode-demo"><b>${modeInfo[key][0]}</b>${modeInfo[key][1] ? `<i>→</i><b>${modeInfo[key][1]}</b>` : ""}</span>
        <strong>${modeName(key)}</strong><small>${t("kmd_" + key)}</small></span></label>`).join("")}
    </div>
    <div class="two">
      <div><h2>3. ${t("n_options")}</h2>
        <div class="seg">${[4, 6, 8, 10, 12].map(n => `<label><input type="radio" name="opts" value="${n}" ${n === 8 ? "checked" : ""}><span>${n}</span></label>`).join("")}</div>
        <p class="hint">${t("opts_hint")}</p></div>
      <div><h2>4. ${t("n_questions")}</h2>
        <div class="seg">${[[10, "10"], [20, "20"], [30, "30"], [50, "50"], [112, t("all")]].map(([n, l]) => `<label><input type="radio" name="n" value="${n}" ${n === 20 ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
        <p class="hint">${t("nq_hint")}</p></div>
    </div>
    <div class="setup-go"><span id="sel-info" class="muted"></span><button class="btn primary big" id="go">${t("start_test")} →</button></div>
  </form>
  <div class="two">
    <section class="card"><h2>${t("recent_tests")}</h2>
      ${recent.length ? `<table class="tbl">${recent.map(a => `<tr>
        <td><a href="#/result/${S.user.uid}/${a.id}">${fmtDt(a.createdAt)}</a></td>
        <td>${esc(attLabel(a))}</td>
        <td class="r"><span class="score ${scoreCls(a.correct, a.total)}">${a.correct}/${a.total}</span></td></tr>`).join("")}</table>`
      : `<p class="muted">${t("no_tests_yet")}</p>`}
    </section>
    <section class="card"><h2>${t("rating")} 🏆</h2>
      ${top.length ? `<table class="tbl">${top.map((x, i) => `<tr class="${x.username === me.username ? "me" : ""}">
        <td class="rank">${i + 1}</td><td>${esc(x.username)}</td>
        <td class="r"><b>${x.mastered}</b> <small class="muted">kanji · ${pct(x.correct, x.total)}%</small></td></tr>`).join("")}</table>`
      : `<p class="muted">${t("rating_empty")}</p>`}
    </section>
  </div>`, "kanji");

  const form = $("#setup"), boxes = [...form.querySelectorAll("input[name=u]")];
  try {
    const saved = JSON.parse(localStorage.getItem("kanjiSetup") || "null");
    if (saved) {
      boxes.forEach(b => b.checked = saved.u.includes(b.value));
      ["mode", "opts", "n"].forEach(k => { const el = form.querySelector(`input[name=${k}][value="${saved[k]}"]`); if (el) el.checked = true; });
    }
  } catch (e) {}
  const upd = () => {
    const sel = boxes.filter(b => b.checked).map(b => +b.value);
    const cnt = sel.reduce((s, u) => s + UNIT_IDS[u].length, 0);
    $("#sel-info").textContent = sel.length ? t("sel_units", sel.length, cnt) : t("pick_unit");
    $("#go").disabled = !sel.length;
  };
  form.querySelectorAll("[data-sel]").forEach(b => b.onclick = () => {
    const v = b.dataset.sel;
    boxes.forEach(x => { const u = +x.value; x.checked = v === "all" || (v === "1-5" && u <= 5) || (v === "6-10" && u >= 6); });
    upd();
  });
  form.onchange = upd;
  form.onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(form), u = fd.getAll("u");
    try { localStorage.setItem("kanjiSetup", JSON.stringify({ u, mode: fd.get("mode"), opts: fd.get("opts"), n: fd.get("n") })); } catch (e2) {}
    go(`#/quiz?u=${u.join(",")}&mode=${fd.get("mode")}&opts=${fd.get("opts")}&n=${fd.get("n")}`);
  };
  upd();
}


// ---------------- Asosiy sahifa (hub): bo'limlar + liderlar ----------------
const FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLScRHQaIzMTQvO6BI21BFxOAA8Tra7fcvfBgtXlNr7_QSgtC5w/viewform?usp=publish-editor";
const fmtTime = sec => { const m = Math.round((sec || 0) / 60); return m >= 60 ? t("t_hm", Math.floor(m / 60), m % 60) : t("t_m", m); };
const kd = (u, k) => (u.kinds && u.kinds[k]) || { n: 0, q: 0, c: 0 };
const countMastered = ks => Object.values(ks || {}).filter(s => s.s >= MASTER_STREAK && !s.rv).length;
async function loadMeta(name) { try { const s = await getDoc(doc(db, "users", S.user.uid, "meta", name)); return s.exists() ? (s.data().k || {}) : {}; } catch (e) { return {}; } }

// Prefiks (laqab) va oltin nom
const PFX_COLORS = ["#D73A31", "#E0728A", "#E8833A", "#3F8A5F", "#2A8C8C", "#3B6FD8", "#7B52C9", "#5E5A54"];
const pfxColor = c => PFX_COLORS.includes(c) ? c : PFX_COLORS[0];
function nameHTML(u) {
  const pf = u.prefix && u.top3 ? `<span class="pfx" style="--pc:${pfxColor(u.pfxColor)}">${esc(u.prefix)}</span>` : "";
  const nm = u.gold && u.goldOn ? `<span class="gold-name">${esc(u.username)}</span>` : esc(u.username);
  return pf + nm;
}

function boards(users) {
  const act = users.filter(u => !u.disabled && (u.attempts || 0) > 0);
  const overall = act.slice().sort((a, b) => (b.attempts || 0) - (a.attempts || 0) || (b.time || 0) - (a.time || 0) || (b.total || 0) - (a.total || 0));
  const kanji = act.filter(u => (u.mastered || 0) > 0 || kd(u, "kanji").c > 0)
    .sort((a, b) => (b.mastered || 0) - (a.mastered || 0) || kd(b, "kanji").c - kd(a, "kanji").c);
  const cat = k => act.filter(u => kd(u, k).c > 0).sort((a, b) => kd(b, k).c - kd(a, k).c || kd(b, k).n - kd(a, k).n);
  return { overall, kanji, vocab: cat("vocab"), sent: cat("sent"), read: cat("read") };
}
const MEDAL = ["🥇", "🥈", "🥉"];
function boardHTML(key, list) {
  const top = key === "overall" ? 10 : 5;
  const meIdx = list.findIndex(u => u.uid === S.user.uid);
  const row = (u, i) => {
    const k = kd(u, key);
    const val = key === "overall"
      ? `<td class="r"><b>${u.attempts || 0}</b><small>${t("lb_tests")}</small></td><td class="r hide-m">${u.total || 0}<small>${t("lb_q")}</small></td><td class="r">${u.time ? fmtTime(u.time) : "—"}</td>`
      : key === "kanji"
        ? `<td class="r"><b>${u.mastered || 0}</b><small>/112</small></td><td class="r hide-m">${k.n || "—"}<small>${k.n ? t("lb_tests") : ""}</small></td><td class="r">${k.q ? pct(k.c, k.q) : pct(u.correct, u.total)}%</td>`
        : `<td class="r"><b>${k.c}</b><small>${t("lb_points")}</small></td><td class="r hide-m">${k.n}<small>${t("lb_tests")}</small></td><td class="r">${pct(k.c, k.q)}%</td>`;
    return `<tr class="${u.uid === S.user.uid ? "me" : ""}"><td class="rank">${MEDAL[i] || i + 1}</td><td class="lb-name">${nameHTML(u)}</td>${val}</tr>`;
  };
  const head = key === "overall"
    ? `<tr><th></th><th></th><th class="r">${t("lb_h_tests")}</th><th class="r hide-m">${t("lb_h_q")}</th><th class="r">${t("lb_h_time")}</th></tr>`
    : key === "kanji"
      ? `<tr><th></th><th></th><th class="r">${t("mastered")}</th><th class="r hide-m">${t("lb_h_tests")}</th><th class="r">${t("accuracy")}</th></tr>`
      : `<tr><th></th><th></th><th class="r">${t("lb_h_points")}</th><th class="r hide-m">${t("lb_h_tests")}</th><th class="r">${t("accuracy")}</th></tr>`;
  if (!list.length) return `<p class="muted lb-empty">${t("lb_empty")}</p>`;
  return `<p class="muted lb-desc">${t("lb_d_" + key)}</p>
    <div class="tbl-wrap"><table class="tbl lb">${head}${list.slice(0, top).map(row).join("")}
    ${meIdx >= top ? `<tr class="lb-gap"><td colspan="5">⋯</td></tr>${row(list[meIdx], meIdx)}` : ""}</table></div>
    ${meIdx < 0 ? `<p class="muted small lb-you">${t("lb_not_yet")}</p>` : ""}`;
}

// Admin kirganda: hali yig'ilmagan foydalanuvchilar statistikasini (bo'limlar, vaqt) eski testlardan to'ldirish
let backfillDone = false;
async function adminBackfill(users, onDone) {
  if (backfillDone || !S.profile.isAdmin) return;
  backfillDone = true;
  const todo = users.filter(u => !u.statsV && (u.attempts || 0) > 0 && u.uid !== S.user.uid);
  let changed = 0;
  for (const u of todo) {
    try {
      const snap = await getDocs(collection(db, "users", u.uid, "attempts"));
      const kinds = {}; let time = 0, last = 0; const days = new Set();
      snap.forEach(d => {
        const a = d.data(), k = a.kind || "kanji";
        const x = kinds[k] || (kinds[k] = { n: 0, q: 0, c: 0 });
        x.n++; x.q += a.total || 0; x.c += a.correct || 0; time += a.duration || 0;
        if (a.createdAt) { const dt = new Date(a.createdAt); days.add(dt.toDateString()); last = Math.max(last, a.createdAt); }
      });
      const ld = last ? new Date(last) : new Date();
      const upd = { kinds, time: Math.max(time, u.time || 0), days: Math.max(days.size, 1), statsV: 1,
        lastDay: `${ld.getFullYear()}-${String(ld.getMonth() + 1).padStart(2, "0")}-${String(ld.getDate()).padStart(2, "0")}` };
      await updateDoc(doc(db, "users", u.uid), upd);
      Object.assign(u, upd); changed++;
    } catch (e) { console.warn("backfill", u.username, e); }
  }
  if (changed && onDone) onDone();
}

// Reyting kuzatuvi: top 3 ga kirish (prefiks huquqi) va 1-o'rinda 1 hafta turish (oltin nom)
async function trackRanks(B) {
  const me = S.profile, uref = doc(db, "users", S.user.uid);
  const idx = B.overall.findIndex(u => u.uid === S.user.uid);
  if (idx >= 0 && idx < 3 && !me.top3) { await updateDoc(uref, { top3: true }); me.top3 = true; renderHeader(curActive); }
  const leader = B.overall[0]; if (!leader) return;
  const ref = doc(db, "board", "top1");
  const snap = await getDoc(ref); const d = snap.exists() ? snap.data() : null; const now = Date.now();
  if (!d || d.uid !== leader.uid) await setDoc(ref, { uid: leader.uid, since: now, name: leader.username });
  else if (leader.uid === S.user.uid && now - d.since >= 7 * 864e5 && !me.gold) { await updateDoc(uref, { gold: true }); me.gold = true; }
}
function pendingReward() {
  const me = S.profile;
  if (me.gold && !me.goldAsked) return showGold();
  let later = false; try { later = !!sessionStorage.getItem("pfxLater"); } catch (e) {}
  if (me.top3 && !me.prefix && !me.pfxAsked && !later) return showPrefix(true);
}

async function viewHub() {
  loading();
  const me = S.profile;
  const [usnap, ks, vs, ss, rs] = await Promise.all([getDocs(collection(db, "users")), loadKstats(), loadMeta("vstats"), loadMeta("sstats"), loadMeta("rstats")]);
  const users = usnap.docs.map(d => ({ uid: d.id, ...d.data() }));
  let B = boards(users);
  const myRank = B.overall.findIndex(u => u.uid === S.user.uid) + 1;
  const read = Object.keys(rs).filter(id => READINGS.some(r => r.id === id)).length;
  const secs = [
    ["#/kanji", "漢字", t("nav_kanji"), t("hub_kanji_d"), `${countMastered(ks)}/112 ${t("mastered")}`, countMastered(ks) / 112],
    ["#/vocab", "語彙", t("nav_vocab"), t("hub_vocab_d", VOCAB_N), `${countMastered(vs)}/${VOCAB_N} ${t("mastered")}`, countMastered(vs) / VOCAB_N],
    ["#/sent", "文", t("nav_sent"), t("hub_sent_d", SENT_N), `${countMastered(ss)}/${SENT_N} ${t("mastered")}`, countMastered(ss) / SENT_N],
    ["#/read", "読解", t("nav_read"), t("hub_read_d", READINGS.length), `${read}/${READINGS.length} ${t("r_done")}`, read / READINGS.length],
    ["#/history", "成績", t("nav_history"), t("hub_hist_d"), t("hub_tests_n", me.attempts || 0), -1],
  ];
  if (me.isAdmin) secs.push(["#/admin", "管理", t("nav_admin"), t("hub_admin_d", users.length), "", -1]);
  const tabs = [["overall", "総合", t("lb_overall")], ["kanji", "漢字", t("nav_kanji")], ["vocab", "語彙", t("nav_vocab")], ["sent", "文", t("nav_sent")], ["read", "読解", t("nav_read")]];
  let curTab = "overall";
  page(`
  <section class="hero">
    <div><h1>おかえり、${nameHTML(me)}!</h1><p class="muted">${t("hub_sub")}</p>
      ${me.top3 ? `<button type="button" class="link-btn" id="pfx-edit">🏷 ${me.prefix ? t("pfx_menu") : t("pfx_set")}</button>` : ""}</div>
    <div class="kpis">
      <div class="kpi"><b>${me.attempts || 0}</b><span>${t("tests_done")}</span></div>
      <div class="kpi"><b>${fmtTime(me.time)}</b><span>${t("hub_time")}</span></div>
      <div class="kpi"><b>${myRank ? `#${myRank}` : "—"}</b><span>${t("hub_rank")}</span></div>
    </div>
  </section>
  ${!me.fbDone ? `<button type="button" class="fb-strip" id="fb-strip"><span class="fb-ico">💬</span><span><b>${t("fb_strip_t")}</b><small>${t("fb_strip_d")}</small></span><span class="btn sm primary">${t("fb_open")} →</span></button>` : ""}
  <div class="hub-grid c3">${secs.map(([h, k, title, d, prog, f]) => `
    <a class="card hub-card" href="${h}">
      <span class="hc-k">${k}</span>
      <span class="hc-t">${esc(title)}</span>
      <span class="hc-d muted">${esc(d)}</span>
      ${f >= 0 ? `<span class="bar"><i style="width:${Math.round(f * 100)}%"></i></span><span class="hc-p muted">${esc(prog)}</span>` : prog ? `<span class="hc-p muted">${esc(prog)}</span>` : ""}
      <span class="hc-go">→</span>
    </a>`).join("")}</div>
  <section class="card lb-card">
    <div class="sec-head"><h2>🏆 ${t("lb_title")} <span class="jp-h">・ランキング</span></h2></div>
    <div class="lb-tabs2" id="lbtabs">${tabs.map(([k, j, l], i) => `<button type="button" data-k="${k}" class="${i ? "" : "on"}"><b>${j}</b><span>${esc(l)}</span></button>`).join("")}</div>
    <div id="lb">${boardHTML("overall", B.overall)}</div>
  </section>`, "hub");
  $("#lbtabs").onclick = e => {
    const a = e.target.closest("[data-k]"); if (!a) return;
    curTab = a.dataset.k;
    $("#lbtabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === a));
    $("#lb").innerHTML = boardHTML(curTab, B[curTab]);
  };
  const st = $("#fb-strip"); if (st) st.onclick = () => showFeedback(true);
  const pe = $("#pfx-edit"); if (pe) pe.onclick = () => showPrefix(false);
  adminBackfill(users, () => { B = boards(users); const el = $("#lb"); if (el) el.innerHTML = boardHTML(curTab, B[curTab]); });
  try { await trackRanks(B); pendingReward(); } catch (e) { console.warn("ranks", e); }
}

function showPrefix(congrats) {
  const me = S.profile;
  document.getElementById("pfxm")?.remove();
  const cur = pfxColor(me.pfxColor);
  const m = document.createElement("div");
  m.className = "modal pfxm"; m.id = "pfxm";
  m.innerHTML = `<div class="modal-bg" data-x></div>
    <div class="modal-box fb-box pfx-box" role="dialog" aria-modal="true">
      ${congrats ? `<div class="pfx-conf" aria-hidden="true">🎉</div><div class="kicker jp center">おめでとう</div><h2 class="center">${t("pfx_congrats_t", esc(me.username))}</h2><p class="center">${t("pfx_congrats")}</p>`
        : `<div class="fb-top"><span class="fb-seal">称</span><div><div class="kicker jp">称号</div><h2>${t("pfx_edit_t")}</h2></div></div>`}
      <label class="pfx-lab">${t("pfx_text")}<input id="pfx-in" maxlength="14" value="${esc(me.prefix || "")}" placeholder="${t("pfx_ph")}" autocomplete="off"></label>
      <div class="pfx-lab">${t("pfx_color")}</div>
      <div class="pfx-colors">${PFX_COLORS.map(c => `<label><input type="radio" name="pc" value="${c}" ${c === cur ? "checked" : ""}><span style="--pc:${c}"></span></label>`).join("")}</div>
      ${me.gold ? `<label class="toggle pfx-goldt"><input type="checkbox" id="pfx-gold" ${me.goldOn ? "checked" : ""}> 👑 ${t("pfx_gold_on")}</label>` : `<p class="muted small">👑 ${t("pfx_gold_hint")}</p>`}
      <div class="pfx-prev"><span class="muted small">${t("pfx_preview")}:</span> <span class="lb-name" id="pfx-prev"></span></div>
      <div class="fb-actions">
        <button type="button" class="btn primary" id="pfx-save">${t("save")}</button>
        ${me.prefix ? `<button type="button" class="btn ghost" id="pfx-del">${t("pfx_remove")}</button>` : ""}
        <button type="button" class="btn ghost" data-x>${congrats ? t("fb_later") : t("close")}</button>
      </div>
    </div>`;
  document.body.append(m);
  const inp = $("#pfx-in", m);
  const val = () => ({ prefix: inp.value.trim().slice(0, 14), pfxColor: (m.querySelector("input[name=pc]:checked") || {}).value || PFX_COLORS[0], goldOn: me.gold ? !!($("#pfx-gold", m) || {}).checked : false });
  const prev = () => { const v = val(); $("#pfx-prev", m).innerHTML = nameHTML({ ...me, ...v, prefix: v.prefix || "", top3: true }); };
  m.addEventListener("input", prev); m.addEventListener("change", prev); prev();
  m.querySelectorAll("[data-x]").forEach(x => x.onclick = () => { if (congrats) { try { sessionStorage.setItem("pfxLater", "1"); } catch (e) {} } m.remove(); });
  const save = async v => {
    try { await updateDoc(doc(db, "users", S.user.uid), { ...v, pfxAsked: true }); Object.assign(me, v, { pfxAsked: true }); m.remove(); flash(t("pfx_saved")); route(); }
    catch (e) { alert(t("error") + ": " + e.message); }
  };
  $("#pfx-save", m).onclick = () => save(val());
  const del = $("#pfx-del", m); if (del) del.onclick = () => save({ prefix: "", goldOn: val().goldOn });
  setTimeout(() => inp.focus(), 50);
}
function showGold() {
  const me = S.profile;
  const m = document.createElement("div");
  m.className = "modal pfxm"; m.id = "pfxm";
  m.innerHTML = `<div class="modal-bg"></div>
    <div class="modal-box fb-box pfx-box gold-box" role="dialog" aria-modal="true">
      <div class="pfx-conf" aria-hidden="true">👑</div><div class="kicker jp center">チャンピオン</div>
      <h2 class="center">${t("gold_t")}</h2><p class="center">${t("gold_text")}</p>
      <div class="pfx-prev center"><span class="lb-name">${nameHTML({ ...me, goldOn: true })}</span></div>
      <div class="fb-actions"><button type="button" class="btn primary" id="g-on">👑 ${t("gold_on")}</button><button type="button" class="btn ghost" id="g-off">${t("gold_off")}</button></div>
    </div>`;
  document.body.append(m);
  const set = async on => {
    try { await updateDoc(doc(db, "users", S.user.uid), { goldOn: on, goldAsked: true }); Object.assign(me, { goldOn: on, goldAsked: true }); } catch (e) { console.warn(e); }
    m.remove(); route();
  };
  $("#g-on", m).onclick = () => set(true); $("#g-off", m).onclick = () => set(false);
}

// ---------------- Fikr bildirish (Google Forma) ----------------
let fbShown = false;
function maybeFeedback() {
  if (fbShown || !S.profile || S.profile.fbDone || document.getElementById("pfxm")) return;
  if (/^#\/(quiz|vquiz|squiz|rquiz)/.test(location.hash)) return;
  try { if (sessionStorage.getItem("fbLater")) return; } catch (e) {}
  showFeedback(false);
}
function showFeedback(manual) {
  fbShown = true;
  document.getElementById("fbm")?.remove();
  const done = !!S.profile.fbDone;
  const m = document.createElement("div");
  m.className = "modal fbm"; m.id = "fbm";
  m.innerHTML = `<div class="modal-bg" data-later></div>
    <div class="modal-box fb-box" role="dialog" aria-modal="true" aria-labelledby="fb-h">
      <div class="fb-top"><span class="fb-seal">声</span><div><div class="kicker jp">ご意見</div><h2 id="fb-h">${t("fb_title")}</h2></div></div>
      <p>${t("fb_text")}</p>
      <p class="muted small">${t("fb_optional")}</p>
      <div class="fb-actions">
        <a class="btn primary" id="fb-open" href="${FORM_URL}" target="_blank" rel="noopener">📝 ${t("fb_open")}</a>
        <button type="button" class="btn ok" id="fb-done" ${done ? "" : "hidden"}>✓ ${t("fb_done_btn")}</button>
        <button type="button" class="btn ghost" id="fb-later" data-later>${done || manual ? t("close") : t("fb_later")}</button>
      </div>
      <p class="muted small fb-after" id="fb-after" hidden>${t("fb_after")}</p>
    </div>`;
  document.body.append(m);
  const close = () => { m.remove(); };
  m.querySelectorAll("[data-later]").forEach(x => x.onclick = () => {
    if (!S.profile.fbDone) { try { sessionStorage.setItem("fbLater", "1"); } catch (e) {} }
    close();
  });
  $("#fb-open", m).onclick = () => {
    $("#fb-done", m).hidden = false; $("#fb-after", m).hidden = S.profile.fbDone;
    $("#fb-open", m).innerHTML = "📝 " + t("fb_reopen"); $("#fb-open", m).classList.remove("primary");
    $("#fb-done", m).classList.add("primary");
  };
  $("#fb-done", m).onclick = async () => {
    try { await updateDoc(doc(db, "users", S.user.uid), { fbDone: true }); S.profile.fbDone = true; } catch (e) { console.warn(e); }
    m.querySelector(".fb-box").innerHTML = `<div class="fb-thanks"><div class="fb-seal big">謝</div><h2>${t("fb_thanks_t")}</h2><p class="muted">${t("fb_thanks")}</p><button type="button" class="btn primary" id="fb-ok">OK</button></div>`;
    $("#fb-ok", m).onclick = () => { close(); if (!location.hash || location.hash === "#/") route(); };
  };
  const onKey = e => { if (e.key === "Escape" && document.getElementById("fbm")) { $("[data-later]", m).click(); removeEventListener("keydown", onKey); } };
  addEventListener("keydown", onKey);
}

// ---------------- Kanji kartochkasi ----------------
function cardHTML(k, extra = "") {
  return `
    <div class="kc-main"><div class="kc-kanji">${esc(k.k)}</div><div class="kc-pic">${k.p}</div></div>
    <div class="kc-body">
      <div class="kc-mean">${esc(k.m)} <span class="kc-unit">${t("unit")} ${k.u} · №${k.id}</span></div>
      <div class="kc-read"><span class="lab">ON</span>${k.on.map(esc).join("・")}</div>
      <div class="kc-read"><span class="lab kun">KUN</span>${k.kun.length ? k.kun.map(esc).join("・") : "—"}</div>
      <div class="kc-ex"><b>${esc(k.ex.w)}</b> <span>${esc(k.ex.r)}</span> — ${esc(k.ex.m)}</div>
      <div class="kc-mn">💡 ${esc(k.mn)}</div>
      <button type="button" class="btn sm ghost kc-say" data-say="${k.id}">🔊 ${t("listen")}</button>
      ${extra}
    </div>`;
}
function speak(k) {
  if (!("speechSynthesis" in window)) return;
  const parts = [...k.kun.map(x => x.replace(/[()]/g, "")), ...k.on].filter(x => x && x !== "だち");
  const u = new SpeechSynthesisUtterance(parts.join("、") + "。" + k.ex.r);
  u.lang = "ja-JP"; u.rate = 0.85;
  const v = speechSynthesis.getVoices().find(v => (v.lang || "").toLowerCase().startsWith("ja")); if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
document.addEventListener("click", e => { const b = e.target.closest("[data-say]"); if (b) speak(KMAP[b.dataset.say]); });
if ("speechSynthesis" in window) speechSynthesis.getVoices();

// ---------------- Test ----------------
let quizCleanup = null;
async function viewQuiz(params) {
  loading();
  const review = params.get("review") === "1";
  const mode = MODE_KEYS.includes(params.get("mode")) ? params.get("mode") : "mix";
  const nOpt = Math.max(4, Math.min(12, parseInt(params.get("opts")) || 8));
  const nQ = Math.max(5, Math.min(112, parseInt(params.get("n")) || 20));
  let units = parseUnits(params.get("u"));
  let pool;
  if (review) {
    const ks = await loadKstats();
    pool = overview(ks).review;
    if (!pool.length) { flash(t("no_mistakes_kanji")); return go("#/kanji"); }
    units = [...new Set(pool.map(k => k.u))].sort((a, b) => a - b);
  } else pool = KANJI.filter(k => units.includes(k.u));
  const cfg = { mode, opts: nOpt, n: nQ, units, review };

  page(`
  <div class="quiz" id="quiz">
    <div class="qbar">
      <div class="qmeta"><span id="q-count">—</span><span class="dot">·</span><span>${review ? t("work_mistakes") : t("unit") + " " + units.join(", ")}</span></div>
      <div class="qmeta r"><span class="pill ok" id="q-ok">✓ 0</span><span class="pill bad" id="q-bad">✗ 0</span><span class="pill" id="q-time">0:00</span></div>
    </div>
    <div class="progress"><i id="q-prog"></i></div>
    <div class="card qcard">
      <div class="qtype" id="q-type"></div>
      <div class="prompt" id="q-prompt"></div>
      <div class="opts" id="q-opts"></div>
      <div class="explain" id="q-explain" hidden></div>
      <div class="qfoot">
        <label class="toggle"><input type="checkbox" id="auto" checked> ${t("auto_next")}</label>
        <div><button class="btn ghost" id="finish">${t("finish")}</button><button class="btn primary" id="next" disabled>${t("next")} →</button></div>
      </div>
    </div>
    <p class="hint center">${t("kbd_hint")}</p>
  </div>
  <div class="card narrow center" id="saving" hidden><div class="big-kanji spin">終</div><p>${t("saving")}</p></div>`, "kanji");

  const TYPES = ["k2h", "h2k", "p2k", "k2m"];
  const answerOf = (k, tp) => tp === "k2h" ? readings(k) : tp === "k2m" ? k.m : k.k;
  const promptOf = (k, tp) => tp === "h2k" ? readings(k) : tp === "p2k" ? k.p + k.m : k.k;
  const unitPool = KANJI.filter(k => units.includes(k.u));
  function buildOptions(k, tp) {
    const right = answerOf(k, tp), pkey = promptOf(k, tp), want = nOpt - 1, chosen = [], seen = new Set([right]);
    const tryAdd = c => {
      if (chosen.length >= want || c.id === k.id) return;
      const a = answerOf(c, tp);
      if (seen.has(a) || promptOf(c, tp) === pkey) return;
      if (tp === "h2k" && readings(c) === readings(k)) return;
      seen.add(a); chosen.push(c);
    };
    shuffle(KANJI.filter(c => c.u === k.u)).slice(0, Math.ceil(want / 2)).forEach(tryAdd);
    shuffle(unitPool).forEach(tryAdd);
    shuffle(KANJI).forEach(tryAdd);
    return shuffle([k, ...chosen]).map(c => ({ id: c.id, text: answerOf(c, tp) }));
  }
  const questions = shuffle(pool).slice(0, Math.min(nQ, pool.length)).map(k => {
    const tp = mode === "mix" ? TYPES[Math.floor(Math.random() * 4)] : mode;
    return { k, t: tp, options: buildOptions(k, tp) };
  });

  const el = { count: $("#q-count"), ok: $("#q-ok"), bad: $("#q-bad"), time: $("#q-time"), prog: $("#q-prog"), type: $("#q-type"),
    prompt: $("#q-prompt"), opts: $("#q-opts"), explain: $("#q-explain"), next: $("#next"), finish: $("#finish"), auto: $("#auto") };
  try { el.auto.checked = localStorage.getItem("kanjiAuto") !== "0"; } catch (e) {}
  el.auto.onchange = () => { try { localStorage.setItem("kanjiAuto", el.auto.checked ? "1" : "0"); } catch (e) {} };

  let idx = 0, answered = false, okN = 0, badN = 0, autoTimer = null, saving = false;
  const results = [], t0 = Date.now();
  const timer = setInterval(() => { el.time.textContent = fmtDur(Math.floor((Date.now() - t0) / 1000)); }, 1000);

  function render() {
    const q = questions[idx], k = q.k;
    answered = false; el.next.disabled = true; el.explain.hidden = true;
    el.count.textContent = `${idx + 1} / ${questions.length}`;
    el.prog.style.width = `${(idx / questions.length) * 100}%`;
    el.type.textContent = t("kq_" + q.t);
    if (q.t === "k2h" || q.t === "k2m") el.prompt.innerHTML = `<div class="p-kanji">${esc(k.k)}</div>`;
    else if (q.t === "h2k") el.prompt.innerHTML = `<div class="p-read">${esc(readings(k))}</div>`;
    else el.prompt.innerHTML = `<div class="p-pic">${k.p}</div><div class="p-mean">${esc(k.m)}</div>`;
    const big = q.t === "h2k" || q.t === "p2k";
    el.opts.className = "opts " + (big ? "kanji-opts" : q.t === "k2h" ? "read-opts" : "mean-opts") + " n" + q.options.length;
    el.opts.innerHTML = q.options.map((o, i) => `<button class="opt" data-i="${i}">${i < 10 ? `<kbd>${(i + 1) % 10}</kbd>` : ""}<span>${esc(o.text)}</span></button>`).join("");
  }
  function choose(i) {
    if (answered || saving) return;
    const q = questions[idx], opt = q.options[i]; if (!opt) return;
    answered = true;
    const ok = opt.id === q.k.id;
    ok ? okN++ : badN++;
    el.ok.textContent = `✓ ${okN}`; el.bad.textContent = `✗ ${badN}`;
    results.push({ k: q.k.id, qt: q.t, ok, ch: opt.text });
    [...el.opts.children].forEach((b, j) => { b.disabled = true;
      b.classList.add(q.options[j].id === q.k.id ? "right" : j === i ? "wrong" : "dim"); });
    const w = KMAP[opt.id];
    const extra = ok ? "" : `<div class="kc-wrong">${t("you_chose")}: <b>${esc(w.k)}</b> — ${esc(readings(w))} — ${esc(w.m)}</div>`;
    el.explain.className = "explain kcard " + (ok ? "is-ok" : "is-bad");
    el.explain.innerHTML = `<div class="verdict">${ok ? t("correct") : t("wrong_here")}</div>` + cardHTML(q.k, extra);
    el.explain.hidden = false; el.next.disabled = false;
    el.next.textContent = idx + 1 < questions.length ? t("next") + " →" : t("see_result") + " →";
    if (ok && el.auto.checked) autoTimer = setTimeout(next, 1100); else el.next.focus();
  }
  function next() {
    clearTimeout(autoTimer);
    if (!answered) return;
    if (idx + 1 < questions.length) { idx++; render(); } else finish();
  }
  async function finish() {
    if (saving) return;
    if (!results.length) return go("#/kanji");
    saving = true; clearInterval(timer);
    $("#quiz").hidden = true; $("#saving").hidden = false;
    try {
      const aid = await saveAttempt(cfg, results, Math.round((Date.now() - t0) / 1000));
      go(`#/result/${S.user.uid}/${aid}`);
    } catch (e) {
      console.error(e);
      $("#saving").innerHTML = `<p>${t("save_failed")}: ${esc(e.message)}</p><button class="btn primary" id="retry">${t("retry")}</button>`;
      $("#retry").onclick = () => { saving = false; $("#saving").innerHTML = `<div class="big-kanji spin">終</div><p>${t("saving")}</p>`; finish(); };
    }
  }
  el.opts.onclick = e => { const b = e.target.closest(".opt"); if (b) choose(+b.dataset.i); };
  el.next.onclick = next;
  el.finish.onclick = () => { if (!results.length || confirm(t("confirm_finish"))) finish(); };
  const onKey = e => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "Enter") { e.preventDefault(); next(); return; }
    if (/^[0-9]$/.test(e.key)) choose(e.key === "0" ? 9 : +e.key - 1);
  };
  document.addEventListener("keydown", onKey);
  quizCleanup = () => { document.removeEventListener("keydown", onKey); clearInterval(timer); clearTimeout(autoTimer); };
  if (!questions.length) { el.prompt.textContent = t("no_questions"); return; }
  render();
}

async function saveAttempt(cfg, results, duration) {
  const uid = S.user.uid, now = Date.now();
  const ks = await loadKstats();
  for (const a of results) {
    const s = ks[a.k] || (ks[a.k] = { seen: 0, r: 0, w: 0, s: 0, rv: 0 });
    s.seen++; s.t = now;
    if (a.ok) { s.r++; s.s++; if (s.rv && s.s >= REVIEW_CLEAR) s.rv = 0; }
    else { s.w++; s.s = 0; s.rv = 1; }
  }
  const ov = overview(ks);
  const correct = results.filter(a => a.ok).length;
  const aref = doc(collection(db, "users", uid, "attempts"));
  const p = S.profile;
  const b = writeBatch(db);
  b.set(aref, { createdAt: now, mode: cfg.mode, units: cfg.units, opts: cfg.opts, total: results.length, correct,
    duration, review: !!cfg.review, answers: results });
  b.set(doc(db, "users", uid, "meta", "kstats"), { k: ks });
  const upd = { attempts: (p.attempts || 0) + 1, total: (p.total || 0) + results.length, correct: (p.correct || 0) + correct,
    mastered: ov.mastered, review: ov.review.length, lastSeen: now };
  b.update(doc(db, "users", uid), { ...upd, ...kindUpd("kanji", results.length, correct) });
  await b.commit();
  Object.assign(S.profile, upd); kindLocal(S.profile, "kanji", results.length, correct);
  return aref.id;
}

// ---------------- Natija ----------------
function attLabel(a) {
  const k = a.kind || "kanji";
  if (k === "read") return t("nav_read") + " · " + (a.mode === "exam" ? t("r_exam") : readLabel(a));
  if (k === "kanji") return a.review ? "Kanji · " + t("mistakes_l") : "Kanji · " + t("unit") + " " + unitsLabel(a.units);
  return kindLabel(k) + (a.review ? " · " + t("mistakes_l") : " · " + t("lessons_n", lessonsLabel(a.units)));
}
const modeLabel = a => a.kind === "read" ? `⏱ ${a.tl || "—"} ${t("r_min_short")}${a.timeout ? " · ⏰" : ""}` : (a.kind || "kanji") === "kanji" ? (MODE_KEYS.includes(a.mode) ? modeName(a.mode) : a.mode)
  : String(a.mode || "").split(",").map(m => m === "mix" ? t("km_mix") : qtLabel(m)).join(", ");
const qtAny = qt => MODE_KEYS.includes(qt) ? modeName(qt) : qtLabel(qt);

async function viewPracticeResult(uid, aid, a, usnap) {
  const p = pct(a.correct, a.total), wrong = a.answers.filter(x => !x.ok), mine = uid === S.user.uid, kind = a.kind;
  const base = kind === "vocab" ? "#/vquiz" : "#/squiz";
  const again = kind === "vocab" ? `${base}?l=${(a.units || []).join(",")}&mode=${a.mode}&opts=${a.opts}&n=${a.total}`
    : `${base}?l=${(a.units || []).join(",")}&t=${a.mode}&opts=${a.opts}&n=${a.total}`;
  const reviewUrl = kind === "vocab" ? "#/vquiz?review=1&mode=mix&opts=8&n=100" : "#/squiz?review=1&t=u2j,j2u,order,fill&opts=6&n=100";
  page(`
  <section class="card result-head">
    <div class="ring" style="--p:${p}"><div><b>${p}%</b><span>${a.correct}/${a.total}</span></div></div>
    <div class="rh-text"><h1>${resultTitle(p)}</h1>
      <p class="muted">${usnap ? `<b>${esc(usnap.data()?.username)}</b> · ` : ""}${fmtDt(a.createdAt)} · ${esc(attLabel(a))} · ${esc(modeLabel(a))} · ${t("time")} ${fmtDur(a.duration)}</p>
      <div class="actions">
        ${mine && wrong.length ? `<a class="btn primary" href="${reviewUrl}">${t("work_mistakes")}</a>` : ""}
        ${mine && !a.review ? `<a class="btn" href="${again}">${t("again")}</a>` : ""}
        <a class="btn ghost" href="${mine ? (kind === "vocab" ? "#/vocab" : "#/sent") : "#/admin/user/" + uid}">← ${t("back")}</a>
      </div></div>
  </section>
  ${wrong.length ? `<h2 class="sec">${t("mistakes_repeat")}</h2>
  <div class="wrong-list">${wrong.map(x => { const d = describeAnswer(kind, x); return `
    <div class="card wcard2"><div class="w2-main">${d.main}</div><div class="w2-sub">${d.sub}</div>
      <div class="wc">${t("your_answer")}: <s>${esc(x.ch)}</s> · <span class="muted">${esc(qtLabel(x.qt))}</span></div>${d.gram || ""}</div>`; }).join("")}
  </div>` : ""}
  <h2 class="sec">${t("all_answers")}</h2>
  <div class="card"><div class="tbl-wrap"><table class="tbl"><tr><th>#</th><th>${kind === "vocab" ? t("word") : t("sentence")}</th><th>${t("type")}</th><th>${t("answer")}</th><th class="r">${t("result")}</th></tr>
    ${a.answers.map((x, i) => { const d = describeAnswer(kind, x); return `<tr><td class="muted">${i + 1}</td><td><div class="jp-s">${d.main}</div><small class="muted">${d.sub}</small></td>
      <td>${esc(qtLabel(x.qt))}</td><td>${esc(x.ch)}</td>
      <td class="r">${x.ok ? `<span class="tag ok">✓</span>` : `<span class="tag bad">✗</span>`}</td></tr>`; }).join("")}
  </table></div></div>`, mine ? "history" : "admin");
}

async function viewResult(uid, aid) {
  loading();
  if (uid !== S.user.uid && !S.profile.isAdmin) return errorPage(t("no_access_result"), "禁");
  const [snap, usnap] = await Promise.all([getDoc(doc(db, "users", uid, "attempts", aid)),
    uid === S.user.uid ? Promise.resolve(null) : getDoc(doc(db, "users", uid))]);
  if (!snap.exists()) return errorPage(t("result_not_found"));
  if (snap.data().kind === "read") return viewReadResult(uid, snap.data(), usnap, { resultTitle, fmtDt, fmtDur });
  if (snap.data().kind && snap.data().kind !== "kanji") return viewPracticeResult(uid, aid, snap.data(), usnap);
  const a = snap.data(), p = pct(a.correct, a.total), wrong = a.answers.filter(x => !x.ok), mine = uid === S.user.uid;
  page(`
  <section class="card result-head">
    <div class="ring" style="--p:${p}"><div><b>${p}%</b><span>${a.correct}/${a.total}</span></div></div>
    <div class="rh-text"><h1>${resultTitle(p)}</h1>
      <p class="muted">${usnap ? `<b>${esc(usnap.data()?.username)}</b> · ` : ""}${fmtDt(a.createdAt)} · ${esc(attLabel(a))} · ${esc(modeLabel(a))} · ${t("n_opts_short", a.opts)} · ${t("time")} ${fmtDur(a.duration)}</p>
      <div class="actions">
        ${mine && wrong.length ? `<a class="btn primary" href="#/quiz?review=1&mode=mix&opts=${a.opts}&n=112">${t("work_mistakes")} (${wrong.length})</a>` : ""}
        ${mine && !a.review ? `<a class="btn" href="#/quiz?u=${a.units.join(",")}&mode=${a.mode}&opts=${a.opts}&n=${a.total}">${t("again")}</a>` : ""}
        <a class="btn ghost" href="${mine ? "#/" : "#/admin/user/" + uid}">${mine ? t("to_home") : "← " + t("back")}</a>
      </div></div>
  </section>
  ${wrong.length ? `<h2 class="sec">${t("kanji_mistakes_repeat")}</h2>
  <div class="wrong-grid">${wrong.map(x => { const k = KMAP[x.k]; return `
    <div class="card wcard"><div class="wk">${k.k}</div><div>
      <div class="wm">${k.p} ${esc(k.m)}</div><div class="wr">${esc(readings(k))}</div>
      <div class="wc">${t("you_chose")}: <s>${esc(x.ch)}</s></div><div class="wmn">💡 ${esc(k.mn)}</div></div></div>`; }).join("")}
  </div>` : ""}
  <h2 class="sec">${t("all_answers")}</h2>
  <div class="card"><table class="tbl"><tr><th>#</th><th>Kanji</th><th>${t("q_type")}</th><th>${t("answer")}</th><th class="r">${t("result")}</th></tr>
    ${a.answers.map((x, i) => `<tr><td class="muted">${i + 1}</td><td class="jk">${KMAP[x.k].k}</td><td>${esc(qtAny(x.qt))}</td><td>${esc(x.ch)}</td>
      <td class="r">${x.ok ? `<span class="tag ok">✓</span>` : `<span class="tag bad">✗</span>`}</td></tr>`).join("")}
  </table></div>`, mine ? "history" : "admin");
}

// ---------------- Natijalar tarixi (o'zim yoki admin ko'rinishi) ----------------
async function viewHistory(uid) {
  loading();
  const adminView = uid !== S.user.uid;
  if (adminView && !S.profile.isAdmin) return errorPage(t("admin_only"), "禁");
  const [usnap, ks, asnap, ps] = await Promise.all([
    getDoc(doc(db, "users", uid)), loadKstats(uid),
    getDocs(query(collection(db, "users", uid, "attempts"), orderBy("createdAt", "desc"), limit(100))),
    practiceSummaries(uid),
  ]);
  if (!usnap.exists()) return errorPage(t("user_not_found"));
  const who = usnap.data(), ov = overview(ks), atts = asnap.docs.map(d => ({ id: d.id, ...d.data() }));
  page(`
  ${adminView ? `<p><a href="#/admin">← ${t("admin_panel")}</a></p>
  <section class="card admin-user">
    <div><h1>${esc(who.username)} ${who.isAdmin ? `<span class="tag">admin</span>` : ""} ${who.disabled ? `<span class="tag bad">${t("blocked")}</span>` : ""}</h1>
      <p class="muted">${t("registered")}: ${fmtDt(who.createdAt)} · ${t("last_active")}: ${fmtDt(who.lastSeen)}</p></div>
    <div class="admin-actions">
      <button class="btn sm ghost" data-act="toggle_admin">${who.isAdmin ? t("revoke_admin") : t("make_admin")}</button>
      <button class="btn sm ghost" data-act="toggle_block">${who.disabled ? t("unblock") : t("block")}</button>
      <button class="btn sm ghost" data-act="reset_stats">${t("reset_stats")}</button>
      ${who.prefix ? `<button class="btn sm ghost" data-act="clear_prefix">🏷 ${t("pfx_clear")}</button>` : ""}
      <button class="btn sm danger" data-act="delete">${t("delete")}</button>
    </div>
  </section>` : `<h1>${t("nav_history")}</h1>`}
  <div class="kpis row">
    <div class="kpi"><b>${ov.mastered}<small>/112</small></b><span>${t("mastered")}</span></div>
    <div class="kpi"><b>${ov.acc}<small>%</small></b><span>${t("total_accuracy")}</span></div>
    <div class="kpi"><b>${ov.answered}</b><span>${t("answered")}</span></div>
    <div class="kpi"><b>${who.attempts || 0}</b><span>${t("tests")}</span></div>
  </div>
  <div class="two">
    ${[["vocab", t("nav_vocab"), ps.vocab, "#/vquiz?review=1&mode=mix&opts=8&n=100", "#/vocab"], ["sent", t("nav_sent"), ps.sent, "#/squiz?review=1&t=u2j,j2u,order,fill&opts=6&n=100", "#/sent"]].map(([k, title, sm, rv, home]) => `
    <section class="card"><div class="sec-head"><h2>${title}</h2>${!adminView ? `<a class="btn sm" href="${home}">${t("open")}</a>` : ""}</div>
      <p>${t("summary_line", sm.mastered, sm.acc, sm.answered)}</p>
      ${sm.review.length ? `<p class="muted">${t("in_mistakes", sm.review.length)} ${!adminView ? `· <a href="${rv}">${t("mistakes_test")}</a>` : ""}</p>
        <div class="kanji-chips small-chips">${sm.review.slice(0, 20).map(it => `<span class="kchip"><small>${esc(k === "vocab" ? it.kana : it.uz)}</small></span>`).join("")}</div>` : `<p class="muted">${t("no_mistakes")}</p>`}
    </section>`).join("")}
  </div>
  <section class="card"><h2>${t("kanji_by_unit")}</h2><div class="unit-rows">
    ${ov.units.map(u => `<div class="urow"><b>${t("unit")} ${u.u}</b><span class="bar"><i style="width:${pct(u.mastered, u.n)}%"></i></span>
      <span>${u.mastered}/${u.n}</span><span class="muted">${u.tried ? t("pct_accuracy", u.acc) : t("not_started")}</span>
      ${adminView ? "<span></span>" : `<a href="#/study?units=${u.u}">${t("study_l")}</a>`}</div>`).join("")}
  </div></section>
  <section class="card">
    <div class="sec-head"><h2>${t("kanji_mistakes_list")} <small class="muted">(${ov.review.length})</small></h2>
      ${ov.review.length && !adminView ? `<a class="btn primary sm" href="#/quiz?review=1&mode=mix&opts=8&n=112">${t("mistakes_test")}</a>` : ""}</div>
    ${ov.review.length ? `<div class="kanji-chips">${ov.review.map(k => `<span class="kchip" title="${esc(k.m)} — ${esc(readings(k))}"><b>${k.k}</b><small>${esc(k.m)}</small><em>✗${ks[k.id].w}</em></span>`).join("")}</div>
      <p class="hint">${t("kanji_clear_hint")}</p>` : `<p class="muted">${t("no_mistakes")} 🎉</p>`}
  </section>
  ${ov.weak.length ? `<section class="card"><h2>${t("weak_kanji")}</h2><table class="tbl">
    <tr><th>Kanji</th><th>${t("meaning")}</th><th>${t("reading")}</th><th class="r">${t("right_l")}</th><th class="r">${t("wrong_l")}</th></tr>
    ${ov.weak.map(([k, s]) => `<tr><td class="jk">${k.k}</td><td>${esc(k.m)}</td><td>${esc(readings(k))}</td><td class="r">${s.r}</td><td class="r"><b class="red">${s.w}</b></td></tr>`).join("")}
  </table></section>` : ""}
  <section class="card"><h2>${t("test_history")}</h2>
    ${atts.length ? `<div class="tbl-wrap"><table class="tbl"><tr><th>${t("date")}</th><th>${t("section")}</th><th>${t("type")}</th><th>${t("options")}</th><th>${t("time")}</th><th class="r">${t("result")}</th></tr>
      ${atts.map(a => `<tr><td><a href="#/result/${uid}/${a.id}">${fmtDt(a.createdAt)}</a></td><td>${esc(attLabel(a))}</td>
        <td>${esc(modeLabel(a))}</td><td>${a.opts}</td><td>${fmtDur(a.duration)}</td>
        <td class="r"><span class="score ${scoreCls(a.correct, a.total)}">${a.correct}/${a.total} · ${pct(a.correct, a.total)}%</span></td></tr>`).join("")}
    </table></div>` : `<p class="muted">${t("no_tests")}</p>`}
  </section>`, adminView ? "admin" : "history");

  if (adminView) app.querySelectorAll("[data-act]").forEach(b => b.onclick = () => adminAction(uid, who, b.dataset.act, atts));
}

async function adminAction(uid, who, act) {
  const self = uid === S.user.uid;
  try {
    if (act === "toggle_admin") {
      if (self) return alert(t("err_self_admin"));
      await updateDoc(doc(db, "users", uid), { isAdmin: !who.isAdmin });
      flash(t("admin_changed"));
    } else if (act === "toggle_block") {
      if (self) return alert(t("err_self_block"));
      await updateDoc(doc(db, "users", uid), { disabled: !who.disabled });
      flash(who.disabled ? t("unblocked") : t("blocked_msg"));
    } else if (act === "clear_prefix") {
      await updateDoc(doc(db, "users", uid), { prefix: "", goldOn: false });
      flash(t("pfx_cleared", who.username));
    } else if (act === "reset_stats" || act === "delete") {
      if (act === "delete" && self) return alert(t("err_self_delete"));
      if (!confirm(act === "delete" ? t("confirm_delete", who.username) : t("confirm_reset", who.username))) return;
      const all = await getDocs(collection(db, "users", uid, "attempts"));
      const refs = [...all.docs.map(d => d.ref), ...["kstats", "vstats", "sstats", "rstats"].map(m => doc(db, "users", uid, "meta", m))];
      for (let i = 0; i < refs.length; i += 400) {
        const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit();
      }
      if (act === "delete") {
        const b = writeBatch(db);
        b.delete(doc(db, "usernames", who.username_lc)); b.delete(doc(db, "users", uid));
        await b.commit();
        flash(t("deleted_msg", who.username));
        return go("#/admin");
      }
      await updateDoc(doc(db, "users", uid), { attempts: 0, total: 0, correct: 0, mastered: 0, review: 0, kinds: {}, statsV: 1 });
      flash(t("reset_msg", who.username));
    }
    route();
  } catch (e) { console.error(e); alert(t("error") + ": " + e.message); }
}

// ---------------- Admin panel ----------------
async function viewAdmin() {
  if (!S.profile.isAdmin) return errorPage(t("admin_only"), "禁");
  loading();
  const snap = await getDocs(collection(db, "users"));
  const users = snap.docs.map(d => ({ uid: d.id, ...d.data() })).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  const tot = users.reduce((s, u) => ({ n: s.n + (u.attempts || 0), t: s.t + (u.total || 0), c: s.c + (u.correct || 0) }), { n: 0, t: 0, c: 0 });
  page(`<h1>${t("admin_panel")}</h1>
  <div class="kpis row">
    <div class="kpi"><b>${users.length}</b><span>${t("users_l")}</span></div>
    <div class="kpi"><b>${tot.n}</b><span>${t("tests_done")}</span></div>
    <div class="kpi"><b>${tot.t}</b><span>${t("answers_l")}</span></div>
    <div class="kpi"><b>${pct(tot.c, tot.t)}<small>%</small></b><span>${t("avg_accuracy")}</span></div>
  </div>
  <section class="card"><h2>${t("users")}</h2><div class="tbl-wrap"><table class="tbl">
    <tr><th>${t("username")}</th><th>${t("registered")}</th><th>${t("last_active")}</th><th class="r">${t("tests")}</th><th class="r">${t("accuracy")}</th><th class="r">${t("mastered_kanji")}</th><th class="r">${t("mistakes_h")}</th><th></th></tr>
    ${users.map(u => `<tr><td><b>${nameHTML(u)}</b> ${u.isAdmin ? `<span class="tag">admin</span>` : ""}${u.disabled ? ` <span class="tag bad">${t("blocked")}</span>` : ""}${u.fbDone ? ` <span class="tag ok" title="${t("fb_done")}">💬</span>` : ""}</td>
      <td class="muted">${fmtDt(u.createdAt)}</td><td>${fmtDt(u.lastSeen)}</td><td class="r">${u.attempts || 0}</td>
      <td class="r">${pct(u.correct, u.total)}%</td><td class="r">${u.mastered || 0}/112</td><td class="r">${u.review || 0}</td>
      <td class="r"><a class="btn sm" href="#/admin/user/${u.uid}">${t("details")}</a></td></tr>`).join("")}
  </table></div></section>
  <section class="card"><div class="sec-head"><h2>${t("hardest_kanji")}</h2><button class="btn sm" id="hardbtn">${t("calculate")}</button></div>
    <div id="hard"><p class="muted">${t("hardest_hint")}</p></div></section>`, "admin");
  $("#hardbtn").onclick = async () => {
    $("#hard").innerHTML = `<p class="muted">${t("calculating")}</p>`;
    const agg = {};
    const all = await Promise.all(users.filter(u => u.attempts).map(u => loadKstats(u.uid).catch(() => ({}))));
    all.forEach(ks => Object.entries(ks).forEach(([id, s]) => { const a = agg[id] || (agg[id] = { w: 0, s: 0 }); a.w += s.w; a.s += s.seen; }));
    const hard = Object.entries(agg).filter(([, a]) => a.w).sort((x, y) => (y[1].w / y[1].s - x[1].w / x[1].s) || (y[1].w - x[1].w)).slice(0, 20);
    $("#hard").innerHTML = hard.length ? `<div class="kanji-chips">${hard.map(([id, a]) => `<span class="kchip"><b>${KMAP[id].k}</b><small>${esc(KMAP[id].m)}</small><em>${t("pct_wrong", pct(a.w, a.s))}</em></span>`).join("")}</div>` : `<p class="muted">${t("no_data")}</p>`;
  };
}

// ---------------- Yodlash ----------------
async function viewStudy(params) {
  loading();
  const ks = await loadKstats();
  let sel = new Set(parseUnits(params.get("units") || "1"));
  page(`
  <div class="study-head"><div><h1>${t("nav_study")}</h1><p class="muted">${t("study_sub")}</p></div>
    <div class="study-tools"><label class="toggle"><input type="checkbox" data-show="pic" checked> ${t("picture")}</label><label class="toggle"><input type="checkbox" data-show="read" checked> ${t("reading")}</label><label class="toggle"><input type="checkbox" data-show="mean" checked> ${t("meaning")}</label></div></div>
  <div class="unit-tabs" id="tabs">${UNITS.map(u => `<button type="button" data-u="${u}">${t("unit")} ${u}</button>`).join("")}<button type="button" data-u="all" class="ghost">${t("all")}</button></div>
  <div class="legend muted"><span class="dot-g"></span> ${t("mastered")} <span class="dot-r"></span> ${t("in_mistake_list")}</div>
  <div id="grid" class="study-grid show-pic show-read show-mean"></div>
  <div class="modal" id="modal" hidden><div class="modal-bg" data-close></div>
    <div class="modal-box kcard"><button class="modal-x" data-close aria-label="×">×</button><div id="modal-body"></div>
      <div class="modal-nav"><button class="btn ghost" id="prevk">← ${t("prev")}</button><span id="modal-pos" class="muted"></span><button class="btn ghost" id="nextk">${t("next")} →</button></div></div></div>`, "study");
  const grid = $("#grid"), tabs = $("#tabs"), modal = $("#modal");
  let list = [], cur = 0;
  function draw() {
    tabs.querySelectorAll("button[data-u]").forEach(x => x.classList.toggle("on", sel.has(+x.dataset.u)));
    list = KANJI.filter(k => sel.has(k.u));
    let html = "", lastU = 0;
    list.forEach((k, i) => {
      if (k.u !== lastU) { html += `<div class="grid-unit">${t("unit")} ${k.u}</div>`; lastU = k.u; }
      const s = ks[k.id], cls = s ? (s.rv ? "rv" : s.s >= MASTER_STREAK ? "ms" : "") : "";
      html += `<button class="tile ${cls}" data-i="${i}"><span class="t-pic">${k.p}</span><span class="t-k">${k.k}</span><span class="t-read">${esc(readings(k))}</span><span class="t-mean">${esc(k.m)}</span></button>`;
    });
    grid.innerHTML = html || `<p class="muted">${t("pick_unit")}</p>`;
  }
  tabs.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.u === "all") sel = new Set(UNITS); else { const u = +b.dataset.u; sel.has(u) ? sel.delete(u) : sel.add(u); }
    draw();
  };
  app.querySelectorAll("[data-show]").forEach(c => c.onchange = () => grid.classList.toggle("show-" + c.dataset.show, c.checked));
  function open(i) {
    cur = (i + list.length) % list.length; const k = list[cur], s = ks[k.id];
    const st = s ? `<div class="kc-st">${t("you_stats")}: ✓ ${s.r} · ✗ ${s.w}${s.rv ? ` · <b class="red">${t("in_mistake_list")}</b>` : s.s >= MASTER_STREAK ? ` · <b class="green">${t("mastered")}</b>` : ""}</div>` : "";
    $("#modal-body").innerHTML = cardHTML(k, st);
    $("#modal-pos").textContent = `${cur + 1} / ${list.length}`;
    modal.hidden = false;
  }
  grid.onclick = e => { const x = e.target.closest(".tile"); if (x) open(+x.dataset.i); };
  modal.onclick = e => { if (e.target.closest("[data-close]")) modal.hidden = true; };
  $("#prevk").onclick = () => open(cur - 1);
  $("#nextk").onclick = () => open(cur + 1);
  const onKey = e => { if (modal.hidden) return; if (e.key === "Escape") modal.hidden = true; if (e.key === "ArrowRight") open(cur + 1); if (e.key === "ArrowLeft") open(cur - 1); };
  document.addEventListener("keydown", onKey);
  quizCleanup = () => document.removeEventListener("keydown", onKey);
  draw();
}

initPractice({ db, S, page, loading, flash, go, setCleanup: fn => { quizCleanup = fn; } });
initReading({ db, S, page, loading, flash, go, setCleanup: fn => { quizCleanup = fn; } });

// ---------------- Router ----------------
async function route() {
  if (quizCleanup) { quizCleanup(); quizCleanup = null; }
  if (!S.ready) { renderHeader(); return; }
  const h = location.hash.replace(/^#/, "") || "/";
  const [path, qs] = h.split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  if (!S.profile) {
    if (parts[0] === "register") return viewAuth("register");
    return viewAuth("login");
  }
  try {
    switch (parts[0]) {
      case undefined: return await viewHub();
      case "kanji": return await viewHome();
      case "login": case "register": return go("#/");
      case "study": return await viewStudy(params);
      case "vocab": return await viewVocabHome(params);
      case "vquiz": return await viewVocabQuiz(params);
      case "sent": return await viewSentHome(params);
      case "read": return await viewReadHome(params);
      case "rquiz": return viewReadQuiz(params);
      case "squiz": return await viewSentQuiz(params);
      case "quiz": return await viewQuiz(params);
      case "result": return await viewResult(parts[1], parts[2]);
      case "history": return await viewHistory(S.user.uid);
      case "password": return viewPassword();
      case "admin":
        if (parts[1] === "user" && parts[2]) return await viewHistory(parts[2]);
        return await viewAdmin();
      default: return errorPage(t("page_not_found"));
    }
  } catch (e) {
    console.error(e);
    errorPage(t("error_happened") + ": " + (e.message || e));
  } finally {
    setTimeout(maybeFeedback, 600);
  }
}

window.addEventListener("hashchange", route);
$("#logout").onclick = async () => { await signOut(auth); location.hash = "#/login"; };
// Til almashtirish: test o'rtasida bo'lsa, qayta boshlanmasligi uchun faqat sarlavhani yangilaymiz
$("#langsw").addEventListener("click", e => {
  const b = e.target.closest("[data-lang]"); if (!b || b.dataset.lang === LANG()) return;
  const inQuiz = /^#\/(quiz|vquiz|squiz|rquiz)/.test(location.hash) && document.getElementById("quiz");
  setLang(b.dataset.lang);
  if (inQuiz && !confirm(t("lang_quiz_confirm"))) { renderHeader(curActive); return; }
  route();
});
// Tungi / kunduzgi rejim (tanlov brauzerda saqlanadi)
$("#themesw").addEventListener("click", () => {
  const th = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = th;
  try { localStorage.setItem("theme", th); } catch (e) {}
  renderHeader(curActive);
});
document.title = SITE_NAME;
// Sakura gulbarglari (harakatni kamaytirish yoqilgan bo'lsa — yo'q)
(function sakura() {
  try { if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) {}
  const box = document.createElement("div"); box.className = "sakura"; box.setAttribute("aria-hidden", "true");
  const n = innerWidth < 640 ? 8 : 14;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i"), d = 11 + Math.random() * 10;
    p.style.cssText = `left:${Math.random() * 100}%;--s:${8 + Math.random() * 7}px;--d:${d}s;--dl:${-Math.random() * d}s;--x:${-60 + Math.random() * 160}px;--r:${Math.random() > .5 ? 1 : -1}`;
    box.append(p);
  }
  document.body.prepend(box);
})();
renderHeader();
startTimeTracker(db, () => (S.user && S.profile ? { uid: S.user.uid, p: S.profile } : null));
$("#fb-link").onclick = e => { e.preventDefault(); if (S.profile) showFeedback(true); };
$("#um-pfx").onclick = () => { $("#usermenu").open = false; if (S.profile && S.profile.top3) showPrefix(false); };

async function onAuth(user) {
  S.user = user; S.profile = null; S.kstats = null;
  if (user) {
    try {
      await loadProfile();
      if (!S.profile) { flash(t("account_deleted"), "error"); await signOut(auth); return; }
      if (S.profile.disabled) { flash(t("account_blocked"), "error"); S.profile = null; await signOut(auth); return; }
      try { await syncStats(db, user.uid, S.profile); } catch (e) { console.warn("stats", e); }
    } catch (e) { console.error(e); flash(t("load_failed") + ": " + e.message, "error"); }
  }
  S.ready = true;
  route();
}
onAuthStateChanged(auth, user => { if (!S.registering) onAuth(user); });
