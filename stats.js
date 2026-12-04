// Foydalanuvchi faolligi: bo'limlar bo'yicha testlar (kinds), saytda o'tkazilgan vaqt, faol kunlar.
// Bu maydonlar users/{uid} hujjatida turadi — reyting (liderlar) shulardan tuziladi.
import { doc, getDocs, collection, updateDoc, increment } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const KINDS = ["kanji", "vocab", "sent", "read"];
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// Test saqlanganda users/{uid} ga qo'shiladigan maydonlar
export function kindUpd(kind, q, c) {
  return { [`kinds.${kind}.n`]: increment(1), [`kinds.${kind}.q`]: increment(q), [`kinds.${kind}.c`]: increment(c) };
}
export function kindLocal(p, kind, q, c) {
  p.kinds = p.kinds || {};
  const k = p.kinds[kind] || (p.kinds[kind] = { n: 0, q: 0, c: 0 });
  k.n++; k.q += q; k.c += c;
}

// Kirishda: eski testlardan statistikani bir marta yig'ish (statsV yo'q bo'lsa) va faol kunni sanash
export async function syncStats(db, uid, p) {
  const ref = doc(db, "users", uid);
  const day = today();
  if (!p.statsV) {
    const snap = await getDocs(collection(db, "users", uid, "attempts"));
    const kinds = {}; let time = 0; const days = new Set([day]);
    snap.forEach(d => {
      const a = d.data(), k = a.kind || "kanji";
      const s = kinds[k] || (kinds[k] = { n: 0, q: 0, c: 0 });
      s.n++; s.q += a.total || 0; s.c += a.correct || 0;
      time += a.duration || 0;
      if (a.createdAt) { const x = new Date(a.createdAt); days.add(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`); }
    });
    const upd = { kinds, time: Math.max(time, p.time || 0), days: days.size, lastDay: day, statsV: 1, lastSeen: Date.now() };
    await updateDoc(ref, upd);
    Object.assign(p, upd);
  } else if (p.lastDay !== day) {
    await updateDoc(ref, { days: increment(1), lastDay: day, lastSeen: Date.now() });
    p.days = (p.days || 0) + 1; p.lastDay = day;
  } else {
    updateDoc(ref, { lastSeen: Date.now() }).catch(() => {});
  }
}

// Saytda faol o'tkazilgan vaqt: sahifa ko'rinib turgan va oxirgi 2 daqiqada harakat bo'lgan vaqt hisoblanadi
export function startTimeTracker(db, getUser) {
  let acc = 0, lastAct = Date.now();
  const bump = () => { lastAct = Date.now(); };
  ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"].forEach(e => addEventListener(e, bump, { passive: true }));
  const flush = () => {
    const u = getUser(); if (!u || acc < 5) return;
    const sec = acc; acc = 0;
    updateDoc(doc(db, "users", u.uid), { time: increment(sec) }).then(() => { u.p.time = (u.p.time || 0) + sec; }).catch(() => { acc += sec; });
  };
  setInterval(() => {
    if (!getUser()) return;
    if (document.visibilityState === "visible" && Date.now() - lastAct < 120000) acc += 15;
    if (acc >= 120) flush();
  }, 15000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  addEventListener("pagehide", flush);
}
