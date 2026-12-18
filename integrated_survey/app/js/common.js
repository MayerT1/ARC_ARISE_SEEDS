// Shared helpers: config, backend calls, geometry, consensus, exports.
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const E = window.SeedsEngine;
export const ROOT = new URL("../../", import.meta.url);
export const getJSON = async (p) => { const r = await fetch(new URL(p, ROOT), { cache: "no-cache" }); if (!r.ok) throw Error(`${p}: ${r.status}`); return r.json(); };
export const miles = (km) => km * 0.621371;
export const fmt = (x, d = 1) => Number(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
export const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));

/** Every backend call is a plain-text POST: no CORS preflight, and no keys in the address bar. */
export async function api(url, body, { tries = 1, timeout = 45000 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 800 * 2 ** (i - 1) + Math.random() * 1200));
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), signal: ctl.signal });
      const j = await r.json();
      if (j.ok) return j;
      err = Error(j.error || "The server refused the request."); err.final = !j.retry;
      if (err.final) throw err;
    } catch (e) { err = e; if (e.final) throw e; } finally { clearTimeout(t); }
  }
  throw err;
}

// ---- geometry ([lat, lon] inside the app, [lon, lat] in GeoJSON)
export const lenKm = (c) => { let s = 0; for (let i = 1; i < c.length; i++) s += E.haversineKm(c[i - 1], c[i]); return s; };
export const flip = (c) => c.map(([a, b]) => [b, a]);
export const routes = (d) => (d?.features || []).filter((f) => f.properties.kind === "route" && f.geometry.type === "LineString");
export const areas = (d, kind) => (d?.features || []).filter((f) => f.properties.kind === kind && f.geometry.type === "Polygon");

/* Consensus: the map is cut into squares about 500 m wide. A person counts once for each square their
   route touches (plus its neighbors, so lines drawn side by side still agree). */
const DLAT = 0.0045, DLON = 0.0055;
const key = (la, lo) => Math.floor(la / DLAT) + ":" + Math.floor(lo / DLON);
export function cellsOf(draft, kind) {
  const out = new Set();
  if (kind === "route") for (const f of routes(draft)) for (const [la, lo] of [...E.densify(flip(f.geometry.coordinates), 0.1), flip(f.geometry.coordinates).at(-1)]) {
    const i = Math.floor(la / DLAT), j = Math.floor(lo / DLON);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!a || !b) out.add(`${i + a}:${j + b}`);
  }
  else for (const f of areas(draft, kind)) {
    const r = f.geometry.coordinates[0], xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); let hit = false;
    for (let y = Math.floor(Math.min(...ys) / DLAT); y <= Math.max(...ys) / DLAT; y++) for (let x = Math.floor(Math.min(...xs) / DLON); x <= Math.max(...xs) / DLON; x++)
      if (E.pointInGeometry([(x + 0.5) * DLON, (y + 0.5) * DLAT], f.geometry)) { out.add(`${y}:${x}`); hit = true; }
    if (!hit) out.add(key(ys[0], xs[0]));
  }
  return out;
}
export function consensus(drafts, kind = "route") {
  const n = new Map(); let people = 0;
  for (const d of drafts) { const c = cellsOf(d.draft, kind); if (c.size) people++; for (const k of c) n.set(k, (n.get(k) || 0) + 1); }
  const cells = [...n].map(([k, v]) => { const [i, j] = k.split(":").map(Number); return { n: v, share: v / people, b: [[i * DLAT, j * DLON], [(i + 1) * DLAT, (j + 1) * DLON]] }; });
  return { people, cells, max: cells.reduce((m, c) => Math.max(m, c.n), 0) };
}
export const consensusGeoJSON = (c, kind) => ({ type: "FeatureCollection", properties: { kind, people: c.people }, features: c.cells.map(({ n, share, b: [[s, w], [t, e]] }) => ({
  type: "Feature", properties: { people: n, share: +share.toFixed(3) }, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, t], [w, t], [w, s]].map((p) => p.map((v) => +v.toFixed(5)))] } })) });

export function download(name, text, type = "application/json") {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
/** CSV cell; a leading = + - @ is neutralized so a spreadsheet cannot run typed text as a formula. */
export const csv = (rows) => rows.map((r) => r.map((v) => { let s = v == null ? "" : Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v); if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");

/** Which block ids a person sees, from their role answer. */
export function trackOf(S, ans) {
  const q = S.blocks[0].questions.find((x) => x.id === "q1_2"), a = q.options.find((x) => x.v === ans.q1_2); if (!a) return null;
  if (a.track) return a.track;
  const q2 = S.blocks[0].questions.find((x) => x.id === a.ask); return q2.options.find((x) => x.v === ans[a.ask])?.track || null;
}
export const questionIds = (q) => q.type === "group" ? q.parts.map((p) => p.id) : q.type === "matrix" ? q.rows.map((r) => r.id) : q.type === "wtp" ? ["q5_2_bid", "q5_2_yes", "q5_2_why", "q5_2_max"] : [q.id];
