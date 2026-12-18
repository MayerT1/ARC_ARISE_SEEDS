// The map: base maps, county layers, live map services, hexagon criteria, and drawing a saved draft.
import { E, esc, fmt, flip, getJSON, miles, ROOT } from "./common.js";
const L = window.L, h3 = window.h3;
const C = { route: "#b0246a", priority: "#2e6a56", avoid: "#a86b12", greenway: "#13798a", trail: "#7b4a1c", street: "#6f7a76", land: "#3d6fb0", ink: "#1d2a29" };
export const COLORS = C;
const TRAIL = new Set(["greenway", "trail"]), BIG = new Set(["road_collector", "road_arterial"]);
const RAMP = ["#f3f1e4", "#cfdcc0", "#93bf9e", "#4f9680", "#2e6a56", "#173f35"].map((h) => [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16)));
export const ramp = (t) => { t = Math.min(1, Math.max(0, t)) * 5; const i = Math.min(4, Math.floor(t)), f = t - i; return `rgb(${RAMP[i].map((v, k) => Math.round(v + (RAMP[i + 1][k] - v) * f))})`; };

/** ArcGIS export/exportImage served as map tiles. */
const Esri = L.TileLayer.extend({
  getTileUrl(c) {
    const n = 20037508.342789244, s = (2 * n) / 2 ** this._getZoomForUrl(), x = -n + c.x * s, y = n - c.y * s, d = this.options.def;
    const q = new URLSearchParams({ bbox: [x, y - s, x + s, y].join(","), bboxSR: 3857, imageSR: 3857, size: "256,256", f: "image" });
    if (d.kind === "esri_image") { q.set("format", "jpgpng"); q.set("renderingRule", JSON.stringify({ rasterFunction: d.rule })); return `${d.url}/exportImage?${q}`; }
    q.set("format", "png32"); q.set("transparent", "true"); if (d.show) q.set("layers", "show:" + d.show); return `${d.url}/export?${q}`;
  },
});

export class SurveyMap {
  constructor(el, pack, cfg) {
    this.pack = pack; this.cfg = cfg; this.on = new Set(); this.state = {}; this.listeners = []; this.geom = []; this.live = {}; this.opacity = {};
    const map = this.map = L.map(el, { preferCanvas: true, zoomSnap: 0.25, doubleClickZoom: false, zoomControl: false });
    L.control.zoom({ position: "bottomright" }).addTo(map); L.control.scale({ position: "bottomright", metric: false }).addTo(map);
    [["raster", 250], ["hex", 300], ["land", 350], ["net", 420], ["heat", 440], ["hubs", 455], ["draft", 470]].forEach(([n, z]) => (map.createPane(n).style.zIndex = z));
    ["raster", "hex", "land", "net", "heat"].forEach((p) => (map.getPane(p).style.pointerEvents = "none"));
    this.r = Object.fromEntries(["hex", "land", "net", "heat", "draft", "hubs"].map((p) => [p, L.canvas({ pane: p, padding: 0.3 })]));
    this.outline = L.geoJSON(pack.outline, { interactive: false, pane: "net", renderer: this.r.net, style: { color: C.ink, weight: 2.2, fill: false, dashArray: "7 4" } }).addTo(map);
    map.fitBounds(this.outline.getBounds(), { padding: [16, 16] }); map.setMinZoom(map.getZoom() - 2);
    const inCounty = new Set(pack.counties.map((c) => c.fips));
    this.layers = cfg.layers.filter((l) => !l.counties || l.counties.some((f) => inCounty.has(f)));
    this.setBase(cfg.basemaps[0].id);
    map.on("moveend", () => { if (this.on.has("roads")) this.draw("roads"); this.emit(); });
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(el);
  }
  onChange(f) { this.listeners.push(f); } emit() { this.listeners.forEach((f) => f()); }
  setBase(id) {
    const b = this.cfg.basemaps.find((x) => x.id === id); this.base && this.map.removeLayer(this.base); this.baseId = id;
    this.base = L.tileLayer(b.url, { ...b, opacity: 0.85 }).addTo(this.map); this.emit();
  }
  geomOf(i) { return this.geom[i] ||= E.decodePolyline(this.pack.net.edges.geom[i]); }
  cls(i) { const n = this.pack.net; return n.classes[n.edges.cls[i]]; }
  toggle(id, on) {
    on ? this.on.add(id) : this.on.delete(id);
    if (on) this.draw(id); else if (this.live[id]) { this.map.removeLayer(this.live[id]); delete this.live[id]; }
    this.emit();
  }
  setOpacity(id, v) { this.opacity[id] = v; const l = this.live[id]; l?.setOpacity ? l.setOpacity(v) : this.draw(id); }
  async draw(id) {
    const d = this.layers.find((l) => l.id === id), p = this.pack, map = this.map; if (!d) return;
    const g = L.layerGroup(), none = { interactive: false };
    if (d.kind === "trails" || d.kind === "roads") {
      const bb = map.getBounds().pad(0.15), z = map.getZoom(), n = p.net.edges;
      for (let i = 0; i < n.u.length; i++) {
        const c = this.cls(i); if (TRAIL.has(c) !== (d.kind === "trails")) continue;
        if (d.kind === "roads") { if (!BIG.has(c) && z < 13) continue; const a = this.geomOf(i)[0]; if (!bb.contains(a)) continue; }
        L.polyline(this.geomOf(i), { ...none, renderer: this.r.net, color: C[c] || C.street, weight: c === "greenway" ? 3.2 : c === "trail" ? 2.4 : c === "road_arterial" ? 2.6 : BIG.has(c) ? 1.8 : 1, opacity: TRAIL.has(c) ? 0.95 : 0.7, dashArray: c === "trail" ? "5 3" : null }).addTo(g);
      }
    } else if (d.kind === "public") L.geoJSON(p.public, { ...none, renderer: this.r.land, style: (f) => ({ color: C.land, weight: 1, fillOpacity: f.properties.category === "Easement" ? 0.08 : 0.2 }) }).addTo(g);
    else if (d.kind === "parks") p.walkable.forEach((w) => L.circleMarker([w.lat, w.lon], { ...none, renderer: this.r.net, radius: 3.5, weight: 1, color: C.ink, fillColor: C.greenway, fillOpacity: 0.9 }).addTo(g));
    else if (d.kind === "towns") p.hubs.forEach((h) => L.circleMarker([h.lat, h.lon], { ...none, renderer: this.r.hubs, radius: 6, weight: 2, color: C.ink, fillColor: h.type === "park" ? C.priority : "#fff", fillOpacity: 1 })
      .bindTooltip(esc(h.name), { permanent: true, direction: "right", offset: [6, 0], className: "town" }).addTo(g));
    else if (d.kind === "geojson") {
      try {
        const j = await (this.zones ||= getJSON(`surveys/${p.id}/${d.file}`));
        L.geoJSON(j, { ...none, renderer: this.r.land, style: (f) => { let h = 0; for (const c of String(f.properties[d.field] || "")) h = (h * 31 + c.charCodeAt(0)) % 360; return { color: `hsl(${h} 45% 35%)`, weight: 1, fillOpacity: 0.3 }; } }).addTo(g);
      } catch { this.state[id] = d.missing; this.on.delete(id); this.emit(); return; }
    } else {
      const o = { pane: "raster", maxZoom: 19, minZoom: d.min_zoom || 0, opacity: this.opacity[id] ?? d.opacity ?? 0.6, attribution: esc(d.attribution || "") };
      const t = d.kind === "wms" ? L.tileLayer.wms(d.url, { ...o, ...d.params, format: "image/png", transparent: true, version: "1.1.1" }) : new Esri("", { ...o, def: d });
      let bad = 0, good = 0; this.state[id] = "loading";
      t.on("tileload", () => { good++; if (this.state[id]) { this.state[id] = ""; this.emit(); } }).on("tileerror", () => { if (++bad >= 4 && !good) { this.state[id] = "not responding"; this.emit(); } });
      if (this.live[id]) map.removeLayer(this.live[id]); this.live[id] = t.addTo(map); return;
    }
    if (!this.on.has(id)) return;
    if (this.live[id]) map.removeLayer(this.live[id]); this.live[id] = g.addTo(map);
  }
  // ---- hexagons: one criterion, or the combined score from the person's own weights
  hexValues() {
    const c = this.pack.cells; if (!this.hexView) return null;
    return this.hexView === "score" ? [...this.priority()] : c.norm[this.hexView].map((v) => v / 100);
  }
  priority() { const c = this.pack.cells; return E.composite(c.norm, this.weights, c.h3.length); }
  setHex(view, weights, opacity = 0.55) {
    this.hexView = view; if (weights) this.weights = { ...weights }; this.hexOpacity = opacity; this.hex && this.map.removeLayer(this.hex); this.hex = null;
    const v = this.hexValues();
    if (v) { this.hex = L.layerGroup(); for (let i = 0; i < this.pack.cells.n_inside; i++) L.polygon(h3.cellToBoundary(this.pack.cells.h3[i]), { interactive: false, renderer: this.r.hex, weight: 0.4, color: "#fff", fillColor: ramp(v[i]), fillOpacity: opacity }).addTo(this.hex); this.hex.addTo(this.map); }
    this.emit();
  }
  // ---- suggested route from the planner's engine
  suggest(a, b) {
    const p = this.pack, c = p.cells, P = p.corridor;
    if (!this.graph) {
      const ix = new Map(c.h3.map((h, i) => [h, i]));
      this.ix = ix; this.graph = E.buildGraph(c.h3.map((h) => h3.cellToLatLng(h)), c.h3.map((h) => h3.gridDisk(h, 1).map((n) => ix.get(n)).filter((n) => n != null && c.h3[n] !== h)), p.net);
    }
    const g = this.graph, lr = E.landRes(this.priority(), c.protected, c.norm.development, P), cost = E.edgeCost(g, lr, P);
    const at = ([lat, lon], id) => ({ id, lat, lon, hex: this.ix.get(h3.latLngToCell(lat, lon, 7)) ?? -1 });
    const r = E.pointToPoint(g, at(a, "a"), at(b, "b"), cost, lr, P); if (!r) return null;
    const out = [a];
    for (const [e, from] of r.edges) {
      if (g.t[e] === 0) { const s = this.geomOf(e); out.push(...(g.a[e] === from ? s : [...s].reverse())); }
      else { const to = g.a[e] === from ? g.b[e] : g.a[e]; out.push([g.lat[from], g.lon[from]], [g.lat[to], g.lon[to]]); }
    }
    out.push(b); return { coords: simplify(out, 0.00012), km: E.breakdown(g, r.edges) };
  }
  // ---- what the route runs through, for working out decision criteria afterwards
  index() {
    if (this.grid) return; this.grid = new Map();
    const add = (la, lo, pt) => { const k = `${Math.floor(la * 500)}:${Math.floor(lo * 500)}`; (this.grid.get(k) || this.grid.set(k, []).get(k)).push(pt); };
    for (let i = 0; i < this.pack.net.edges.u.length; i++) if (TRAIL.has(this.cls(i))) { const s = this.geomOf(i); for (const [a, b] of E.densify(s, 0.04)) add(a, b, [a, b]); add(...s.at(-1), s.at(-1)); }
  }
  near(la, lo, km) {
    this.index(); const i = Math.floor(la * 500), j = Math.floor(lo * 500); let best = null, bd = km;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of this.grid.get(`${i + a}:${j + b}`) || []) { const d = E.haversineKm([la, lo], p); if (d < bd) { bd = d; best = p; } }
    return best;
  }
  metrics(features) {
    const lines = features.filter((f) => f.kind === "route" && f.pts.length > 1), c = this.pack.cells; let km = 0, trail = 0, pub = 0; const sum = {}, hits = {};
    this.ix ||= new Map(c.h3.map((h, i) => [h, i]));
    this.pubBox ||= this.pack.public.features.map((f) => ({ g: f.geometry, b: L.geoJSON(f).getBounds() }));
    for (const f of lines) for (const [la, lo, w] of E.densify(f.pts, 0.1)) {
      km += w; if (this.near(la, lo, 0.05)) trail += w;
      if (this.pubBox.some((p) => p.b.contains([la, lo]) && E.pointInGeometry([lo, la], p.g))) pub += w;
      const i = this.ix.get(h3.latLngToCell(la, lo, 7)); if (i != null) for (const k in c.raw) { sum[k] = (sum[k] || 0) + c.raw[k][i] * w; hits[k] = (hits[k] || 0) + w; }
    }
    const towns = this.pack.hubs.filter((h) => lines.some((f) => E.densify(f.pts, 0.5).some((p) => E.haversineKm(p, [h.lat, h.lon]) < 2))).map((h) => h.name);
    const mean = (k) => { let s = 0; for (let i = 0; i < c.n_inside; i++) s += c.raw[k][i]; return s / c.n_inside; };
    return { km: +km.toFixed(2), trail_share: km ? +(trail / km).toFixed(3) : 0, public_share: km ? +(pub / km).toFixed(3) : 0, towns,
      criteria: Object.fromEntries(Object.keys(sum).map((k) => [k, { route: +(sum[k] / hits[k]).toFixed(3), county: +mean(k).toFixed(3) }])) };
  }
  // ---- draw one person's saved draft
  showDraft(draft, { color = C.route, label, notes = false, weight = 4, fill = 0.18, opacity = 0.9 } = {}) {
    const g = L.layerGroup(), o = { renderer: this.r.draft, interactive: false, opacity };
    for (const f of draft?.features || []) {
      const k = f.properties.kind, c = f.geometry.coordinates;
      if (k === "route") { L.polyline(flip(c), { ...o, color: "#fff", weight: weight + 3, opacity: opacity * 0.8 }).addTo(g); L.polyline(flip(c), { ...o, color, weight }).addTo(g); if (label) L.marker([c[0][1], c[0][0]], { interactive: false, icon: L.divIcon({ className: "letter", html: esc(label), iconSize: [22, 22] }) }).addTo(g); }
      else if (k === "note") { if (notes) L.circleMarker([c[1], c[0]], { ...o, color: C.ink, fillColor: "#ffd66b", fillOpacity: 1, radius: 6, weight: 1.5 }).bindTooltip(esc(f.properties.note || "Note"), { permanent: true, direction: "right", className: "town" }).addTo(g); }
      else L.polygon(flip(c[0]), { ...o, color: C[k], weight: 2, dashArray: k === "avoid" ? "6 4" : null, fillOpacity: fill }).addTo(g);
    }
    return g;
  }
}
export function simplify(p, tol) {
  if (p.length < 3) return p; const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let m = 0, mi = -1; const [x1, y1] = p[a], dx = p[b][0] - x1, dy = p[b][1] - y1, L2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) { const t = L2 ? Math.max(0, Math.min(1, ((p[i][0] - x1) * dx + (p[i][1] - y1) * dy) / L2)) : 0, d = Math.hypot(p[i][0] - x1 - t * dx, p[i][1] - y1 - t * dy); if (d > m) { m = d; mi = i; } }
    if (m > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  return p.filter((_, i) => keep[i]);
}

/** Layer list shared by the survey and the facilitator screen. */
export function layerPanel(el, sm, { hex = true } = {}) {
  const p = sm.pack, crit = p.criteria, groups = [...new Set(sm.layers.map((l) => l.group))];
  el.innerHTML = `<label class="fld">Background<select data-base>${sm.cfg.basemaps.map((b) => `<option value="${b.id}">${esc(b.label)}</option>`).join("")}</select></label>` +
    groups.map((g) => `<h4>${esc(g)}</h4>` + sm.layers.filter((l) => l.group === g).map((l) => `<div class="lyr" data-l="${l.id}"><label><input type="checkbox" ${l.on ? "checked" : ""}><span>${esc(l.label)}</span></label><small></small>
      <div class="more" hidden>${l.legend ? `<div class="lg"><i style="background:linear-gradient(90deg,${l.legend.map((x) => x[0])})"></i><span>${esc(l.legend[0][1])}</span><span>${esc(l.legend.at(-1)[1])}</span></div>` : ""}${l.key ? `<div class="lk">${l.key.map(([c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join("")}</div>` : ""}${l.opacity ? `<label class="op">Strength<input type="range" min="0.1" max="1" step="0.05" value="${l.opacity}"></label>` : ""}</div></div>`).join("")).join("") +
    (hex ? `<h4>Explore by area</h4><label class="fld">Color the hexagons by<select data-hex><option value="">Off</option><option value="score">Combined score (your weights)</option>${Object.entries(crit).map(([k, c]) => `<option value="${k}">${esc(c.label)}</option>`).join("")}</select></label>
      <div data-hexkey hidden class="lg"><i style="background:linear-gradient(90deg,${[0, .2, .4, .6, .8, 1].map(ramp)})"></i><span>Lowest in region</span><span>Highest in region</span></div>` : "");
  const sync = () => {
    el.querySelectorAll(".lyr").forEach((n) => { const id = n.dataset.l, d = sm.layers.find((l) => l.id === id), on = sm.on.has(id), z = sm.map.getZoom();
      n.querySelector("input").checked = on; const more = n.querySelector(".more"); more.hidden = !on || !more.children.length;
      n.querySelector("small").textContent = on && d.min_zoom && z < d.min_zoom ? "zoom in to see" : on && d.id === "roads" && z < 13 ? "zoom in for local streets" : sm.state[id] || ""; });
    const h = el.querySelector("[data-hex]"); if (h) { h.value = sm.hexView || ""; el.querySelector("[data-hexkey]").hidden = !sm.hexView; } el.querySelector("[data-base]").value = sm.baseId;
  };
  el.addEventListener("change", (e) => { const t = e.target, l = t.closest(".lyr");
    if (t.matches("[data-base]")) sm.setBase(t.value); else if (t.matches("[data-hex]")) sm.setHex(t.value || null); else if (l && t.type === "checkbox") sm.toggle(l.dataset.l, t.checked); });
  el.addEventListener("input", (e) => { if (e.target.type === "range" && e.target.closest(".lyr")) sm.setOpacity(e.target.closest(".lyr").dataset.l, +e.target.value); });
  sm.weights ||= { ...p.scenarios.balanced.weights }; sm.onChange(sync); sm.layers.filter((l) => l.on).forEach((l) => sm.toggle(l.id, true)); sync();
}
