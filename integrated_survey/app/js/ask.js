// "Ask about this": type a question, get the closest entries from content/faq.json.
import { $, esc } from "./common.js";
const STOP = new Set("a an the is are was be to of in on for and or it this that do does i my me we you your what how why who can will with mean means meant about at as by from so if".split(" "));
const words = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => w.length > 4 ? w.replace(/(ing|ies|es|s)$/, "") : w);
export class Ask {
  constructor(faq, log) { this.items = faq.items; this.log = log; this.ready = false; this.n = 0; this.wait = new Map();
    this.df = {}; this.bags = this.items.map((it) => { const b = new Set(words([it.q, ...it.also, it.a].join(" "))), h = new Set(words([it.q, ...it.also].join(" "))); b.forEach((w) => (this.df[w] = (this.df[w] || 0) + 1)); return { b, h }; }); }
  load() {
    if (this.w) return; try { this.w = new Worker(new URL("./faq-worker.js", import.meta.url), { type: "module" }); } catch { return; }
    this.w.onmessage = ({ data }) => { if (data.type === "ready") { this.ready = true; window.__miniLM = true; } else if (data.type === "scores") { this.wait.get(data.n)?.(data.best); this.wait.delete(data.n); } else { this.ready = false; console.warn("FAQ model:", data.message); for (const f of this.wait.values()) f(null); this.wait.clear(); } };
    this.w.onerror = () => { this.ready = false; }; this.w.postMessage({ type: "init", items: this.items.map(({ id, q, also }) => ({ id, q, also })) });
  }
  literal(t) { const q = [...new Set(words(t))]; let tot = 0; const wt = (w) => Math.log(1 + this.items.length / (1 + (this.df[w] || 0))); q.forEach((w) => (tot += wt(w)));
    return Object.fromEntries(this.items.map((it, i) => [it.id, tot ? q.reduce((s, w) => s + (this.bags[i].h.has(w) ? wt(w) : this.bags[i].b.has(w) ? wt(w) * 0.5 : 0), 0) / tot : 0])); }
  async find(text, ctx) {
    const lit = this.literal(text); let sem = null;
    if (this.ready) { const n = ++this.n; sem = await Promise.race([new Promise((r) => { this.wait.set(n, r); this.w.postMessage({ type: "ask", n, text }); }), new Promise((r) => setTimeout(() => r(null), 4000))]); }
    const r = this.items.map((it) => ({ it, s: (sem ? sem[it.id] + 0.12 * lit[it.id] : lit[it.id] * 0.75) + (it.for.includes(ctx) ? 0.06 : 0) })).sort((a, b) => b.s - a.s);
    const cut = sem ? 0.4 : 0.34; return { how: sem ? "MiniLM" : "words", hits: r.filter((x) => x.s >= cut && x.s > r[0].s - 0.14).slice(0, 3) };
  }
  open(ctx, title) {
    this.load(); let d = $("#ask"); d?.remove(); d = document.createElement("aside"); d.id = "ask"; d.className = "ask"; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Ask a question");
    const sug = this.items.filter((i) => i.for.includes(ctx)).slice(0, 5), from = document.activeElement;
    d.innerHTML = `<div class="row" style="justify-content:space-between"><h3>Ask about ${esc(title)}</h3><button class="btn link" data-x>Close</button></div><form><input aria-label="Your question" placeholder="Type your question" maxlength="300"><button class="btn go">Ask</button></form><div data-out aria-live="polite">${sug.length ? `<p class="sm">Common questions here</p>` : ""}${sug.map((i) => `<button class="btn" style="width:100%;text-align:left;margin:3px 0" data-q="${i.id}">${esc(i.q)}</button>`).join("")}</div><p class="sm">Answers come from a list written by the project team. What you ask is saved with your response.</p>`;
    const out = $("[data-out]", d), card = (i) => `<div class="ans"><b>${esc(i.q)}</b>${esc(i.a)}</div>`, close = () => { d.remove(); from?.focus?.(); };
    d.addEventListener("click", (e) => { if (e.target.closest("[data-x]")) close(); const b = e.target.closest("[data-q]"); if (b) { const i = this.items.find((x) => x.id === b.dataset.q); out.innerHTML = card(i); this.log({ on: ctx, opened: i.id }); } });
    d.addEventListener("keydown", (e) => e.key === "Escape" && close());
    $("form", d).addEventListener("submit", async (e) => { e.preventDefault(); const t = $("input", d).value.trim(); if (!t) return; out.innerHTML = "<p>Looking…</p>"; const r = await this.find(t, ctx);
      out.innerHTML = r.hits.length ? r.hits.map((x) => card(x.it)).join("") : `<div class="ans"><b>No close match</b>Try other words, or ask your facilitator.</div>`; this.log({ on: ctx, asked: t, found: r.hits.map((x) => x.it.id), how: r.how }); });
    document.body.append(d); $("input", d).focus();
  }
}
