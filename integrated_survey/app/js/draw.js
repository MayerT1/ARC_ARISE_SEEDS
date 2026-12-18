// Click to drop points; a line or area joins them. Drag points in "Move or edit".
import { COLORS } from "./map.js";
import { uuid } from "./common.js";
const L = window.L, icon = (c) => L.divIcon({ className: "node " + c, iconSize: null });
export class Draw {
  constructor(sm, { onChange }) {
    this.sm = sm; this.map = sm.map; this.feats = []; this.undoStack = []; this.mode = "route"; this.active = null; this.sel = null; this.selNode = null; this.snap = true; this.locked = false; this.change = onChange;
    this.layer = L.layerGroup().addTo(this.map); this.handles = L.layerGroup().addTo(this.map); this.rubber = null;
    this.map.on("click", (e) => this.click(e)).on("dblclick", () => this.finish()).on("mousemove", (e) => this.move(e));
    document.addEventListener("keydown", (e) => {
      if (this.locked || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === "Enter" && this.active) { e.preventDefault(); this.finish(); } else if (e.key === "Escape") { this.finish(); this.select(null); }
      else if ((e.key === "Delete" || e.key === "Backspace") && this.sel) { e.preventDefault(); this.remove(); } else if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); this.undo(); }
    });
  }
  get selected() { return this.feats.find((f) => f.id === this.sel); }
  get current() { return this.feats.find((f) => f.id === this.active); }
  push() { this.undoStack.push(JSON.stringify(this.feats)); if (this.undoStack.length > 80) this.undoStack.shift(); }
  set(feats) { this.feats = feats; this.active = this.sel = this.selNode = null; this.draw(); }
  setMode(m) { this.finish(); this.mode = m; this.select(null); }
  lock(v) { this.finish(); this.locked = v; this.select(null); this.draw(); }
  undo() { if (!this.undoStack.length) return; this.feats = JSON.parse(this.undoStack.pop()); if (!this.current) this.active = null; if (!this.selected) this.sel = null; this.selNode = null; this.draw(); this.change(); }
  point(ll) {
    const p = [+ll.lat.toFixed(5), +ll.lng.toFixed(5)]; if (!this.snap || this.mode !== "route" && this.selected?.kind !== "route") return p;
    const a = this.map.latLngToContainerPoint(ll), b = this.map.containerPointToLatLng([a.x + 16, a.y]), s = this.sm.near(ll.lat, ll.lng, Math.min(0.35, this.map.distance(ll, b) / 1000)); return s ? s.map((v) => +v.toFixed(5)) : p;
  }
  click(e) {
    if (this.locked) return;
    if (this.mode === "edit") { this.select(this.hit(e.latlng)?.id ?? null); return; }
    const p = this.point(e.latlng), cur = this.current; if (cur && same(cur.pts.at(-1), p)) return; // second click of a double-click
    this.push();
    if (this.mode === "note") { const f = { id: uuid(), kind: "note", pts: [p], note: "" }; this.feats.push(f); this.sel = f.id; }
    else if (cur) { if (cur.kind !== "route" && cur.pts.length > 2 && this.px(cur.pts[0], p) < 14) { this.undoStack.pop(); return this.finish(); } cur.pts.push(p); }
    else { const f = { id: uuid(), kind: this.mode, pts: [p], note: "" }; this.feats.push(f); this.active = f.id; this.sel = null; }
    this.draw(); this.change();
  }
  px(a, b) { return this.map.latLngToContainerPoint(a).distanceTo(this.map.latLngToContainerPoint(b)); }
  hit(ll) {
    const q = this.map.latLngToContainerPoint(ll); let best = null, bd = 16;
    for (const f of this.feats) { const s = f.pts.map((p) => this.map.latLngToContainerPoint(p)); if (f.kind !== "route" && f.kind !== "note") s.push(s[0]);
      for (let i = 0; i < s.length; i++) { const d = i ? L.LineUtil.pointToSegmentDistance(q, s[i - 1], s[i]) : q.distanceTo(s[0]); if (d < bd) { bd = d; best = f; } } }
    return best;
  }
  finish() { const f = this.current; this.active = null; this.rubber && this.map.removeLayer(this.rubber); this.rubber = null; if (f && f.pts.length < (f.kind === "route" ? 2 : 3)) this.feats = this.feats.filter((x) => x !== f); if (f) { this.draw(); this.change(); } }
  move(e) { const f = this.current; if (!f || this.locked) return; const p = [f.pts.at(-1), e.latlng, ...(f.kind === "route" ? [] : [f.pts[0]])]; if (this.rubber) this.rubber.setLatLngs(p); else this.rubber = L.polyline(p, { color: COLORS[f.kind], weight: 2, dashArray: "4 5", interactive: false, pane: "draft" }).addTo(this.map); }
  select(id) { this.sel = id; this.selNode = null; this.draw(); this.change(true); }
  remove() {
    const f = this.selected; if (!f) return; this.push(); const min = f.kind === "route" ? 2 : 3;
    if (this.selNode != null && f.pts.length > min) f.pts.splice(this.selNode, 1); else { this.feats = this.feats.filter((x) => x !== f); this.sel = null; } this.selNode = null; this.draw(); this.change();
  }
  replace(f, pts) { this.push(); if (f) f.pts = pts; else this.feats.push({ id: uuid(), kind: "route", pts, note: "", from_suggestion: true }); this.draw(); this.change(); }
  clear() { this.push(); this.set([]); this.change(); }
  draw() {
    this.layer.clearLayers(); this.handles.clearLayers();
    for (const f of this.feats) { const o = { color: COLORS[f.kind], renderer: this.sm.r.draft, interactive: false }, on = f.id === this.sel;
      if (f.kind === "route") { L.polyline(f.pts, { ...o, color: on ? "#ffd66b" : "#fff", weight: on ? 11 : 8, opacity: 0.85 }).addTo(this.layer); L.polyline(f.pts, { ...o, weight: 4.5 }).addTo(this.layer); }
      else if (f.kind === "note") L.circleMarker(f.pts[0], { ...o, color: COLORS.ink, fillColor: "#ffd66b", fillOpacity: 1, radius: on ? 10 : 7, weight: 2 }).addTo(this.layer);
      else L.polygon(f.pts, { ...o, weight: on ? 4 : 2.5, dashArray: f.kind === "avoid" ? "6 4" : null, fillOpacity: 0.22 }).addTo(this.layer);
    }
    const f = this.current || this.selected; if (!f || this.locked || f.kind === "note" && !this.selected) return;
    const many = f.pts.length > 120;
    f.pts.forEach((p, i) => { if (many && i && i < f.pts.length - 1 && i % Math.ceil(f.pts.length / 120)) return;
      const m = L.marker(p, { icon: icon(`${f.kind} ${i === this.selNode ? "sel" : ""}`), draggable: !this.active, keyboard: false, title: this.active ? "" : "Drag to move. Click, then Delete to remove." });
      m.on("click", (e) => { if (this.active) return this.click({ latlng: L.latLng(p) }); L.DomEvent.stop(e); this.selNode = i; this.draw(); this.change(true); });
      m.on("dblclick", () => this.finish()).on("dragstart", () => this.push()).on("drag", (e) => { f.pts[i] = [e.latlng.lat, e.latlng.lng]; this.ghost(f); }).on("dragend", (e) => { f.pts[i] = this.point(e.target.getLatLng()); this.draw(); this.change(); }); m.addTo(this.handles); });
    if (this.active || many || f.kind === "note") return;
    const n = f.kind === "route" ? f.pts.length - 1 : f.pts.length;
    for (let i = 0; i < n; i++) { const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length]; if (this.px(a, b) < 44) continue; let made = false;
      L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { icon: icon("mid " + f.kind), draggable: true, keyboard: false, title: "Drag to add a point" }).on("dragstart", () => { this.push(); f.pts.splice(i + 1, 0, a); made = true; })
        .on("drag", (e) => { f.pts[i + 1] = [e.latlng.lat, e.latlng.lng]; this.ghost(f); }).on("dragend", (e) => { if (made) f.pts[i + 1] = this.point(e.target.getLatLng()); this.draw(); this.change(); }).addTo(this.handles); }
  }
  ghost(f) { this.layer.clearLayers(); for (const x of this.feats) (x.kind === "route" ? L.polyline(x.pts, { color: COLORS.route, weight: x === f ? 5 : 4, interactive: false, renderer: this.sm.r.draft }) : x.kind === "note" ? L.circleMarker(x.pts[0], { radius: 8, color: COLORS.ink, fillColor: "#ffd66b", fillOpacity: 1, interactive: false, renderer: this.sm.r.draft }) : L.polygon(x.pts, { color: COLORS[x.kind], interactive: false, renderer: this.sm.r.draft })).addTo(this.layer); }
}
const same = (a, b) => a && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
export const toGeo = (feats) => feats.filter((f) => f.pts.length >= (f.kind === "route" ? 2 : f.kind === "note" ? 1 : 3)).map((f) => {
  const c = f.pts.map(([a, b]) => [+b.toFixed(5), +a.toFixed(5)]);
  return { type: "Feature", properties: { id: f.id, kind: f.kind, note: f.note || "", ...(f.from_suggestion ? { from_suggestion: true } : {}) }, geometry: f.kind === "route" ? { type: "LineString", coordinates: c } : f.kind === "note" ? { type: "Point", coordinates: c[0] } : { type: "Polygon", coordinates: [[...c, c[0]]] } };
});
