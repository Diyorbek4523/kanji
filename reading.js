// O'qib tushunish (読解) bo'limi: matnlar ro'yxati, vaqtli test, natija (gapma-gap tarjima bilan).
import { doc, getDoc, collection, writeBatch } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { READINGS, RMAP, qCount } from "./reading-data.js?v=15";
import { KANJI } from "./kanji-data.js?v=15";
import { t, LANG } from "./i18n.js?v=15";
import { kindUpd, kindLocal } from "./stats.js?v=15";

let C;
export function initReading(ctx) { C = ctx; }

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const li = () => ({ uz: 1, en: 2, ru: 3 }[LANG()] || 1);
const tr = arr => arr[li() - 1] || arr[0];          // q.tr: [uz, en, ru]
const title = r => r.title[li()] || r.title[1];      // r.title: [jp, uz, en, ru]
const LIMITS = [5, 8, 10, 15];
const FG = ["all", "exam", "none"];
// 1–5 unit kanjilari o'qilishisiz yoziladi, qolganlari ustida furigana
const KNOWN_UNITS = 5;
const KSET = new Set(KANJI.filter(k => k.u <= KNOWN_UNITS).map(k => k.k));
const pref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// ---------- Matnni ko'rsatish ----------
const RUBY = /\{([^|}]+)\|([^}]+)\}/g;
function rubyHTML(s) {
  return esc(s).replace(RUBY, (m, b, r) => `<ruby class="${[...b].every(c => KSET.has(c) || !/[一-鿿]/.test(c)) ? "kn" : ""}">${b}<rt>${r}</rt></ruby>`);
}
const plain = s => s.replace(RUBY, "$1");          // kanji bilan
const kanaOf = s => s.replace(RUBY, "$2");         // o'qilishi bilan (ovoz uchun)
const speakerWrap = html => html.replace(/^([^：<]{1,12})：/, "<b class=\"spk\">$1：</b>");
// Gapni HTML ga: bo'sh joylar blankFn orqali
function sentHTML(jp, blankFn) {
  const parts = jp.split(/\[\[(\d+)\]\]/);
  let h = "";
  parts.forEach((p, i) => { h += i % 2 ? blankFn(+p) : rubyHTML(p); });
  return speakerWrap(h);
}
const fillText = (r, jp, pick) => jp.replace(/\[\[(\d+)\]\]/g, (m, n) => pick(+n));
const fgSeg = cur => `<div class="seg sm fg-seg">${FG.map(f => `<label><input type="radio" name="fg" value="${f}" ${f === cur ? "checked" : ""}><span>${t("fg_" + f)}</span></label>`).join("")}</div>`;
function wireFg(root) {
  root.querySelectorAll("input[name=fg]").forEach(i => i.onchange = () => {
    setPref("readFg", i.value);
    document.querySelectorAll(".rtext-area").forEach(el => { FG.forEach(f => el.classList.remove("fg-" + f)); el.classList.add("fg-" + i.value); });
    root.querySelectorAll(`input[name=fg][value=${i.value}]`).forEach(x => x.checked = true);
  });
}

// ---------- Ovoz ----------
function speakJP(text, onEnd) {
  if (!("speechSynthesis" in window)) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[「」]/g, "").replace(/^[^：]{1,12}：/gm, ""));
  u.lang = "ja-JP"; u.rate = 0.85;
  const v = speechSynthesis.getVoices().find(v => (v.lang || "").toLowerCase().startsWith("ja")); if (v) u.voice = v;
  if (onEnd) u.onend = onEnd;
  speechSynthesis.speak(u);
  return true;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-rspeak]"); if (!b) return;
  if (b.classList.contains("playing")) { speechSynthesis.cancel(); b.classList.remove("playing"); return; }
  document.querySelectorAll("[data-rspeak].playing").forEach(x => x.classList.remove("playing"));
  b.classList.add("playing");
  speakJP(b.dataset.rspeak, () => b.classList.remove("playing"));
});
const listenBtn = (text, label = "🔊") => `<button type="button" class="btn sm ghost" data-rspeak="${esc(text)}">${label}</button>`;

// ---------- Statistika ----------
async function loadRstats(uid = C.S.user.uid) {
  const snap = await getDoc(doc(C.db, "users", uid, "meta", "rstats"));
  return snap.exists() ? (snap.data().k || {}) : {};
}

// ================= Bosh sahifa =================
export async function viewReadHome() {
  C.loading();
  const rs = await loadRstats();
  const tl = +pref("readTl", 8), fg = pref("readFg", "exam"), listen = pref("readListen", "0") === "1";
  const done = READINGS.filter(r => rs[r.id]).length;
  const avg = done ? Math.round(READINGS.filter(r => rs[r.id]).reduce((a, r) => a + rs[r.id].best, 0) / done) : 0;
  C.page(`
  <section class="hero">
    <div><h1>${t("read_title")} <span class="jp-h">・読解</span></h1><p class="muted">${t("read_sub")}</p></div>
    <div class="kpis"><div class="kpi"><b>${done}<small>/${READINGS.length}</small></b><span>${t("r_done")}</span></div>
      <div class="kpi"><b>${avg}<small>%</small></b><span>${t("r_avg")}</span></div></div>
  </section>
  <section class="card" id="rset">
    <div class="r-settings">
      <div><h2>⏱ ${t("r_time_limit")}</h2>
        <div class="seg">${LIMITS.map(m => `<label><input type="radio" name="tl" value="${m}" ${m === tl ? "checked" : ""}><span>${t("r_min", m)}</span></label>`).join("")}</div></div>
      <div><h2>あ ${t("r_furigana")}</h2>${fgSeg(fg)}<p class="hint">${t("fg_hint")}</p></div>
      <div><h2>🎧 ${t("r_listen")}</h2>
        <label class="toggle"><input type="checkbox" id="listen" ${listen ? "checked" : ""}> ${t("r_listen_d")}</label></div>
    </div>
  </section>
  <section class="card exam-card">
    <div><h2>📝 ${t("r_exam")}</h2><p class="muted">${t("r_exam_d")}</p></div>
    <div class="actions"><button class="btn" id="rand">🎲 ${t("r_random")}</button><button class="btn primary" id="exam">${t("start")} →</button></div>
  </section>
  <div class="rgrid">${READINGS.map((r, i) => { const s = rs[r.id]; return `
    <a class="card rcard" href="#/rquiz?ids=${r.id}" data-id="${r.id}">
      <div class="rc-top"><span class="rc-n">${t("r_text_n", i + 1)}</span><span class="rc-star">${"★".repeat(r.star)}<i>${"★".repeat(3 - r.star)}</i></span></div>
      <div class="rc-title jp-s rtext-area fg-${fg}">${rubyHTML(r.title[0])}</div>
      <div class="rc-tr muted">${esc(title(r))}</div>
      <div class="rc-meta"><span class="tag">${r.type === "cloze" ? t("r_cloze") : t("r_qa")}</span><span class="muted small">${t("lessons_n", r.lv)} · ${t("r_tasks", qCount(r))}</span></div>
      <div class="rc-best">${s ? `<span class="score s${Math.min(3, Math.floor(s.best / 25))}">${t("r_best", s.best)}</span><span class="muted small">× ${s.n}</span>` : `<span class="muted small">${t("r_new")}</span>`}</div>
    </a>`; }).join("")}</div>`, "read");

  const root = $("#rset");
  root.querySelectorAll("input[name=tl]").forEach(i => i.onchange = () => setPref("readTl", i.value));
  $("#listen").onchange = e => setPref("readListen", e.target.checked ? "1" : "0");
  wireFg(root);
  $("#exam").onclick = () => {
    const cl = shuffle(READINGS.filter(r => r.type === "cloze"))[0], qa = shuffle(READINGS.filter(r => r.type === "qa"))[0];
    C.go(`#/rquiz?ids=${cl.id},${qa.id}&exam=1`);
  };
  $("#rand").onclick = () => C.go(`#/rquiz?ids=${shuffle(READINGS)[0].id}`);
}

// ================= Test =================
export function viewReadQuiz(params) {
  const ids = String(params.get("ids") || "").split(",").filter(id => RMAP[id]);
  if (!ids.length) return C.go("#/read");
  const texts = ids.map(id => RMAP[id]);
  const tl = LIMITS.includes(+params.get("tl")) ? +params.get("tl") : +pref("readTl", 8);
  const fg = pref("readFg", "exam"), listen = pref("readListen", "0") === "1";
  const exam = params.get("exam") === "1";
  // javoblar: cloze → {r:{blank: bankIdx}}, qa → {r:{q: value}}
  const ans = {}; texts.forEach(r => ans[r.id] = {});
  const sel = {}; // tanlangan bo'sh joy: {r: n}
  const total = texts.reduce((a, r) => a + qCount(r), 0);

  const textBlock = (r, i) => {
    const hideText = listen && r.type === "qa";
    const body = r.s.map(([jp]) => `<span class="rs">${sentHTML(jp, n => `<button type="button" class="blank" data-r="${r.id}" data-b="${n}"><i>${n}</i><span></span></button>`)}</span>`).join(" ");
    return `
    <section class="card rtext">
      <div class="rt-head"><div><span class="rc-n">${texts.length > 1 ? t("r_text_n", i + 1) + " · " : ""}${r.type === "cloze" ? t("r_cloze") : t("r_qa")}</span>
        <h2 class="jp-s rtext-area fg-${fg}">${rubyHTML(r.title[0])}</h2></div>
        ${hideText ? listenBtn(r.s.map(([jp]) => kanaOf(jp)).join("\n"), "▶ " + t("r_play")) : ""}</div>
      ${hideText ? `<div class="r-hidden"><p class="muted">🎧 ${t("r_hidden")}</p><button class="btn sm ghost" data-show="${r.id}">${t("r_show_text")}</button></div>` : ""}
      <div class="rtext-area fg-${fg}" id="txt-${r.id}" ${hideText ? "hidden" : ""}>${body}</div>
      ${r.type === "cloze" ? `
        <div class="bank" data-r="${r.id}">
          <div class="bank-h">${t("r_bank")} <small class="muted">— ${r.reuse ? t("r_bank_reuse") : t("r_bank_hint")}</small></div>
          <div class="bank-w rtext-area fg-${fg}">${r.bank.map((w, j) => `<button type="button" class="bw" data-r="${r.id}" data-w="${j}">${rubyHTML(w)}</button>`).join("")}</div>
        </div>` : `
        <div class="rqs rtext-area fg-${fg}">${r.q.map((q, j) => `
          <div class="rq" data-r="${r.id}" data-q="${j}">
            <div class="rq-q"><b>問${j + 1}</b> ${q.o ? "" : `<span class="tag">○ / ×</span>`} <span class="jp-s">${rubyHTML(q.q)}</span></div>
            <div class="rq-o ${q.o ? "" : "tf"}">${q.o ? q.o.map((o, k) => `<button type="button" class="ro" data-v="${k}"><span class="rdot"></span><span class="jp-s">${rubyHTML(o)}</span></button>`).join("")
              : `<button type="button" class="ro" data-v="1"><b>○</b> ${t("r_true")}</button><button type="button" class="ro" data-v="0"><b>×</b> ${t("r_false")}</button>`}</div>
          </div>`).join("")}</div>`}
    </section>`;
  };

  C.page(`
  <div class="rquiz" id="quiz">
    <div class="rbar">
      <div class="qmeta"><b>${exam ? "📝 " + t("r_exam") : esc(title(texts[0]))}</b><span class="dot">·</span><span id="r-prog">${t("r_answered", 0, total)}</span></div>
      <div class="rbar-r">${fgSeg(fg)}<span class="pill timer" id="r-time">${fmt(tl * 60)}</span></div>
      <div class="progress"><i id="r-tbar" style="width:100%"></i></div>
    </div>
    ${texts.map(textBlock).join("")}
    <div class="r-submit"><button class="btn ghost" id="r-cancel">← ${t("back")}</button><button class="btn primary big" id="r-done">${t("r_submit")} ✓</button></div>
  </div>
  <div class="card narrow center" id="saving" hidden><div class="big-kanji spin">終</div><p>${t("saving")}</p></div>`, "read");

  const quiz = $("#quiz");
  wireFg(quiz);
  const t0 = Date.now(), limit = tl * 60;
  let submitted = false;

  const answeredN = () => texts.reduce((a, r) => a + Object.keys(ans[r.id]).length, 0);
  const updProg = () => { $("#r-prog").textContent = t("r_answered", answeredN(), total); };

  // --- cloze ---
  const firstEmpty = (r, after = 0) => { for (let n = 1; n <= r.ans.length; n++) { const k = ((after + n - 1) % r.ans.length) + 1; if (ans[r.id][k] === undefined) return k; } return null; };
  function drawCloze(r) {
    quiz.querySelectorAll(`.blank[data-r="${r.id}"]`).forEach(b => {
      const n = +b.dataset.b, v = ans[r.id][n];
      b.querySelector("span").innerHTML = v === undefined ? "" : rubyHTML(r.bank[v]);
      b.classList.toggle("filled", v !== undefined);
      b.classList.toggle("sel", sel[r.id] === n);
    });
    const used = new Set(Object.values(ans[r.id]));
    quiz.querySelectorAll(`.bw[data-r="${r.id}"]`).forEach(b => b.classList.toggle("used", !r.reuse && used.has(+b.dataset.w)));
    updProg();
  }
  texts.filter(r => r.type === "cloze").forEach(r => { sel[r.id] = 1; drawCloze(r); });
  quiz.addEventListener("click", e => {
    if (submitted) return;
    const bl = e.target.closest(".blank");
    if (bl) { const r = RMAP[bl.dataset.r]; sel[r.id] = +bl.dataset.b; drawCloze(r); return; }
    const bw = e.target.closest(".bw");
    if (bw) {
      const r = RMAP[bw.dataset.r], w = +bw.dataset.w;
      let n = sel[r.id] ?? firstEmpty(r); if (!n) return;
      if (ans[r.id][n] === w) { delete ans[r.id][n]; drawCloze(r); return; }    // shu so'zni qayta bosish — bo'shatish
      if (!r.reuse) for (const k in ans[r.id]) if (ans[r.id][k] === w) delete ans[r.id][k];  // so'z boshqa joydan ko'chadi
      ans[r.id][n] = w;
      sel[r.id] = firstEmpty(r, n) ?? n;
      drawCloze(r); return;
    }
    const ro = e.target.closest(".ro");
    if (ro) {
      const box = ro.closest(".rq"), r = RMAP[box.dataset.r], j = +box.dataset.q, q = r.q[j];
      ans[r.id][j] = q.o ? +ro.dataset.v : ro.dataset.v === "1";
      box.querySelectorAll(".ro").forEach(x => x.classList.toggle("on", x === ro));
      box.classList.add("done"); updProg(); return;
    }
    const sh = e.target.closest("[data-show]");
    if (sh) { $("#txt-" + sh.dataset.show).hidden = false; sh.closest(".r-hidden").hidden = true; }
  });

  // --- vaqt ---
  const tEl = $("#r-time"), bar = $("#r-tbar");
  const tick = () => {
    const left = Math.max(0, limit - Math.floor((Date.now() - t0) / 1000));
    tEl.textContent = fmt(left);
    bar.style.width = `${(left / limit) * 100}%`;
    tEl.classList.toggle("warn", left <= 60 && left > 20); tEl.classList.toggle("crit", left <= 20);
    bar.parentElement.classList.toggle("warn", left <= 60);
    if (left <= 0) finish(true);
  };
  const timer = setInterval(tick, 500);

  $("#r-done").onclick = () => {
    const left = total - answeredN();
    if (left && !confirm(t("r_unanswered", left))) return;
    finish(false);
  };
  $("#r-cancel").onclick = () => { if (confirm(t("r_leave"))) C.go("#/read"); };

  async function finish(timeout) {
    if (submitted) return; submitted = true; clearInterval(timer);
    try { speechSynthesis.cancel(); } catch (e) {}
    const duration = Math.min(limit, Math.round((Date.now() - t0) / 1000));
    const answers = [];
    texts.forEach(r => {
      if (r.type === "cloze") r.ans.forEach((good, i) => {
        const v = ans[r.id][i + 1];
        answers.push({ k: `${r.id}:${i + 1}`, qt: "cloze", ok: v !== undefined && good.includes(v), v: v ?? null, ch: v === undefined ? "" : plain(r.bank[v]) });
      });
      else r.q.forEach((q, j) => {
        const v = ans[r.id][j];
        const ok = v !== undefined && (q.o ? v === q.a : v === q.a);
        answers.push({ k: `${r.id}:${j}`, qt: q.o ? "ch" : "tf", ok, v: v ?? null, ch: v === undefined ? "" : q.o ? plain(q.o[v]) : (v ? "○" : "×") });
      });
    });
    quiz.hidden = true; $("#saving").hidden = false;
    const save = async () => {
      try {
        const aid = await saveRead({ ids, tl, exam, timeout, duration, answers });
        C.go(`#/result/${C.S.user.uid}/${aid}`);
      } catch (e) {
        console.error(e);
        $("#saving").innerHTML = `<p>${t("save_failed")}: ${esc(e.message)}</p><button class="btn primary" id="retry">${t("retry")}</button>`;
        $("#retry").onclick = save;
      }
    };
    save();
  }
  C.setCleanup(() => { clearInterval(timer); try { speechSynthesis.cancel(); } catch (e) {} });
}

async function saveRead({ ids, tl, exam, timeout, duration, answers }) {
  const uid = C.S.user.uid, now = Date.now(), p = C.S.profile;
  const rs = await loadRstats();
  ids.forEach(id => {
    const mine = answers.filter(a => a.k.startsWith(id + ":"));
    const sc = pct(mine.filter(a => a.ok).length, mine.length);
    const s = rs[id] || (rs[id] = { best: 0, n: 0 });
    s.n++; s.last = sc; s.best = Math.max(s.best, sc); s.t = now;
  });
  const correct = answers.filter(a => a.ok).length;
  const aref = doc(collection(C.db, "users", uid, "attempts"));
  const b = writeBatch(C.db);
  b.set(aref, { kind: "read", createdAt: now, mode: exam ? "exam" : "one", units: [], texts: ids, opts: `${tl}′`, tl, timeout: !!timeout,
    total: answers.length, correct, duration, review: false, answers });
  b.set(doc(C.db, "users", uid, "meta", "rstats"), { k: rs });
  const upd = { attempts: (p.attempts || 0) + 1, total: (p.total || 0) + answers.length, correct: (p.correct || 0) + correct, lastSeen: now };
  b.update(doc(C.db, "users", uid), { ...upd, ...kindUpd("read", answers.length, correct) });
  await b.commit();
  Object.assign(C.S.profile, upd); kindLocal(C.S.profile, "read", answers.length, correct);
  return aref.id;
}

// ================= Natija =================
export const readLabel = a => (a.texts || []).map(id => RMAP[id] ? plain(RMAP[id].title[0]) : id).join(" + ");

export function viewReadResult(uid, a, usnap, ctx) {
  const mine = uid === C.S.user.uid, p = pct(a.correct, a.total);
  const fg = pref("readFg", "exam");
  const texts = (a.texts || []).map(id => RMAP[id]).filter(Boolean);
  const A = {}; a.answers.forEach(x => A[x.k] = x);
  const again = `#/rquiz?ids=${texts.map(r => r.id).join(",")}&tl=${a.tl || 8}${a.mode === "exam" ? "&exam=1" : ""}`;

  const block = r => {
    const mineN = r.type === "cloze" ? r.ans.length : r.q.length;
    const okN = Array.from({ length: mineN }, (_, i) => A[`${r.id}:${r.type === "cloze" ? i + 1 : i}`]).filter(x => x && x.ok).length;
    const evAll = new Set(r.type === "qa" ? r.q.flatMap(q => q.ev) : []);
    const blankRes = n => {
      const x = A[`${r.id}:${n}`], good = r.ans[n - 1], gw = rubyHTML(r.bank[good[0]]);
      if (x && x.ok) return `<span class="rb ok"><i>${n}</i>${rubyHTML(r.bank[x.v])}</span>`;
      return `<span class="rb bad"><i>${n}</i>${x && x.v !== null && x.v !== undefined ? `<s>${rubyHTML(r.bank[x.v])}</s> ` : ""}<span class="fix">${gw}</span></span>`;
    };
    const fullKana = r.s.map(([jp]) => kanaOf(fillText(r, jp, n => r.bank[r.ans[n - 1][0]]))).join("\n");
    return `
    <section class="card rtext rres">
      <div class="rt-head"><div><span class="rc-n">${r.type === "cloze" ? t("r_cloze") : t("r_qa")} · ${t("lessons_n", r.lv)}</span>
        <h2 class="jp-s rtext-area fg-${fg}">${rubyHTML(r.title[0])} <small class="muted">— ${esc(title(r))}</small></h2></div>
        <div class="rt-score"><span class="score s${Math.min(3, Math.floor(pct(okN, mineN) / 25))}">${okN}/${mineN}</span>${listenBtn(fullKana, "🔊 " + t("r_listen_all"))}</div></div>
      <div class="rtext-area fg-${fg}">${r.s.map(([jp], i) => `<span class="rs ${evAll.has(i + 1) ? "ev" : ""}">${evAll.has(i + 1) ? `<sup class="sn">${i + 1}</sup>` : ""}${sentHTML(jp, blankRes)}</span>`).join(" ")}</div>
      ${r.type === "qa" ? `<div class="rqs res rtext-area fg-${fg}">${r.q.map((q, j) => { const x = A[`${r.id}:${j}`] || {}; const has = x.v !== null && x.v !== undefined;
        const good = q.o ? rubyHTML(q.o[q.a]) : (q.a ? `○ ${t("r_true")}` : `× ${t("r_false")}`);
        const yours = !has ? `<i class="muted">${t("r_no_answer")}</i>` : q.o ? rubyHTML(q.o[x.v]) : (x.v ? `○ ${t("r_true")}` : `× ${t("r_false")}`);
        return `
        <div class="rq ${x.ok ? "ok" : "bad"}">
          <div class="rq-q"><span class="tag ${x.ok ? "ok" : "bad"}">${x.ok ? "✓" : "✗"}</span> <b>問${j + 1}</b> <span class="jp-s">${rubyHTML(q.q)}</span></div>
          <div class="rq-tr muted">${esc(tr(q.tr))}</div>
          <div class="rq-a">${x.ok ? `<span class="green">✓ ${yours}</span>` : `<span>${t("r_your")}: <s class="red">${yours}</s></span><span>${t("r_correct_ans")}: <b class="green">${good}</b></span>`}</div>
          <div class="rq-ev">${q.ev.map(n => `<span>📍 <b>${t("r_sent_n", n)}</b> <span class="jp-s">${speakerWrap(rubyHTML(r.s[n - 1][0]))}</span> <span class="muted">— ${esc(r.s[n - 1][li()])}</span></span>`).join("")}</div>
        </div>`; }).join("")}</div>` : ""}
      <details class="rtrans" open><summary>${t("r_translation")}</summary>
        <div class="tbl-wrap"><table class="tbl rtbl rtext-area fg-${fg}">${r.s.map((s, i) => { const jp = fillText(r, s[0], n => r.bank[r.ans[n - 1][0]]); return `
          <tr><td class="muted">${i + 1}</td><td class="jp-s">${speakerWrap(rubyHTML(jp))}</td><td>${listenBtn(kanaOf(jp))}</td><td>${esc(s[li()])}</td></tr>`; }).join("")}
        </table></div></details>
    </section>`;
  };

  C.page(`
  <section class="card result-head">
    <div class="ring" style="--p:${p}"><div><b>${p}%</b><span>${a.correct}/${a.total}</span></div></div>
    <div class="rh-text"><h1>${ctx.resultTitle(p)}</h1>
      ${a.timeout ? `<p class="timeup">⏰ ${t("r_timeup")}</p>` : ""}
      <p class="muted">${usnap ? `<b>${esc(usnap.data()?.username)}</b> · ` : ""}${ctx.fmtDt(a.createdAt)} · ${t("nav_read")} · ${a.mode === "exam" ? t("r_exam") : esc(readLabel(a))} · ${t("r_time_used", ctx.fmtDur(a.duration), a.tl || "—")}</p>
      <div class="actions">
        ${mine ? `<a class="btn primary" href="${again}">${t("again")}</a><a class="btn" href="#/read">${t("r_other")}</a>` : ""}
        <a class="btn ghost" href="${mine ? "#/history" : "#/admin/user/" + uid}">← ${t("back")}</a>
      </div></div>
  </section>
  <div class="r-tools"><span class="muted">${t("r_furigana")}:</span> ${fgSeg(fg)}</div>
  ${texts.map(block).join("")}`, mine ? "history" : "admin");
  wireFg(document.getElementById("app"));
}
