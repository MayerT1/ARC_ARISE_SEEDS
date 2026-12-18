import { $, esc, api, getJSON, store, uuid, miles, fmt, lenKm, download, trackOf, questionIds, csv } from "./common.js";
import { SurveyMap, layerPanel, COLORS } from "./map.js";
import { Draw, toGeo } from "./draw.js";
import { Ask } from "./ask.js";
const q = new URLSearchParams(location.search), app = $("#app");
const [CFG, LAY, S, FAQ] = await Promise.all(["config/surveys.json", "config/layers.json", "content/survey.json", "content/faq.json"].map(getJSON));
const URLB = CFG.backend_url, ses = CFG.sessions.find((s) => s.id === (q.get("session") || "demo")) || CFG.sessions[0], sv = CFG.surveys.find((s) => s.id === q.get("survey"));
const KEY = `seeds:${sv?.id}:${ses.id}`; let X = sv && store.get(KEY);
const ask = new Ask(FAQ, (e) => { X.faq_log.push({ ...e, at: new Date().toISOString() }); if (X.faq_log.length > 60) X.faq_log.shift(); save(); });
const pilot = CFG.status === "pilot" ? `<div class="pilot">Pilot version. For testing only, not for collecting real responses yet.</div>` : "";
const fresh = () => ({ token: uuid(), survey: sv.id, session: ses.id, person: null, bid: null, stage: "map", step: 0, version: 0, feats: [], answers: {}, reasons: [], faq_log: [], settings: null, seconds: {}, started: new Date().toISOString() });
let sm, draw, dirty = false, sending = false, lastSent = 0, saveNote = "";

if (!sv) { app.className = ""; app.innerHTML = `${pilot}<div class="hero"><h1>Choose your survey</h1><p>Each one opens a map of that area. The questions are the same.</p><div class="pick">${CFG.surveys.map((s) => `<a href="?${new URLSearchParams({ ...Object.fromEntries(q), survey: s.id })}">${esc(s.label)}</a>`).join("")}</div><p><a href="facilitator.html">Facilitator screen</a></p></div>`; }
else intro();

function intro() {
  app.className = ""; const I = S.intro, back = X && (X.feats.length || X.person);
  app.innerHTML = `${pilot}<div class="hero"><p style="color:var(--forest);font-weight:600">${esc(sv.label)} · ${esc(ses.label)}</p><h1>${esc(I.title)}</h1>${I.body.map((b) => `<p style="font-size:18px;margin-top:10px">${esc(b)}</p>`).join("")}
    ${back ? `<div class="cons"><h3>Welcome back${X.person ? `, Person ${esc(X.person)}` : ""}</h3><p>Your progress is saved on this device.</p><div class="row"><button class="btn go" id="cont">Continue</button><button class="btn" id="new">Start as a new person</button></div></div>` : consent()}</div>`;
  function consent() { return `<div class="cons"><h3>Before you start</h3>${CFG.status === "pilot" ? `<p class="miss">${esc(I.consent_status)}</p>` : ""}<ul>${I.consent.map((c) => `<li>${esc(c)}</li>`).join("")}</ul><label class="opt"><input type="checkbox" id="ok"><span>${esc(I.agree)}</span></label></div><button class="btn go" id="go" disabled>Open the map</button>`; }
  const wire = () => { $("#ok").onchange = (e) => ($("#go").disabled = !e.target.checked); $("#go").onclick = () => { X = fresh(); X.consent = new Date().toISOString(); save(); start(); }; };
  if (back) { $("#cont").onclick = start; $("#new").onclick = () => { $(".hero").lastElementChild.outerHTML = consent(); wire(); }; } else wire();
}

// ---------------------------------------------------------------- saving
function settings() { return { basemap: sm.baseId, layers_on: [...sm.on], opacity: sm.opacity, hexagons_by: sm.hexView || null, weights: sm.weights, weights_changed: X.weights_changed || false, suggestion_used: !!X.suggested, snap: draw.snap, zoom: sm.map.getZoom(), center: [+sm.map.getCenter().lat.toFixed(4), +sm.map.getCenter().lng.toFixed(4)], layer_seconds: X.seconds }; }
function draft(final) {
  const features = toGeo(draw.feats), p = { schema: "seeds-draft-1", survey: sv.id, session: ses.id, person: X.person, status: CFG.status, stage: X.stage, version: X.version, updated: new Date().toISOString(), settings: X.stage === "map" || final ? settings() : X.settings, reasons: X.reasons, reason_other: X.reason_other || "" };
  p.metrics = final || !X.metrics ? sm.metrics(draw.feats) : X.metrics; return { type: "FeatureCollection", properties: p, features };
}
function save(remote = true) { X.feats = draw ? draw.feats : X.feats; const ok = store.set(KEY, X); if (!ok) note("This browser is not saving progress", true); if (remote) dirty = true; }
function note(t, bad) { saveNote = t; const n = $(".save"); if (n) { n.textContent = t; n.classList.toggle("bad", !!bad); } }
async function join() { if (!URLB || X.joined === URLB) { if (!URLB) { X.person ||= "A"; X.bid ||= S.blocks.at(-1).questions.find((x) => x.type === "wtp").bids[Math.floor(Math.random() * 6)]; save(false); } return; }
  const r = await api(URLB, { action: "join", survey: sv.id, session: ses.id, token: X.token, status: CFG.status }, { tries: 3 }); X.person = r.person; X.bid = r.bid; X.joined = URLB; save(); head(); }
async function sync(force) {
  if (!URLB) return note("Practice mode: saved on this device only"); if (sending || !sm) return; if (!force && !dirty && Date.now() - lastSent < 60000) return;
  sending = true; dirty = false; try { await join(); await api(URLB, { action: "draft", token: X.token, draft: draft() }); lastSent = Date.now(); note("Saved " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })); } catch { dirty = true; note("Saved on this device. Reconnecting…", true); } finally { sending = false; }
}

// ---------------------------------------------------------------- shell
async function start() {
  ask.load(); app.className = "page"; app.innerHTML = `<header class="bar"></header>${pilot}<main class="work"><section class="side" aria-live="off"></section><section class="mapbox"><div class="map" role="application" aria-label="Map for drawing your route"></div><div class="tools" role="toolbar" aria-label="Drawing tools"></div><div class="tip" hidden></div><div class="edit" hidden></div></section></main>`;
  head(); let pack; try { pack = await getJSON(`surveys/${sv.id}/map.json`); } catch (e) { $(".side").innerHTML = `<h2>The map did not load</h2><p>Check the connection and reload the page.</p>`; return; }
  sm = new SurveyMap($(".map"), pack, LAY); window.__sm = sm; draw = new Draw(sm, { onChange: (selOnly) => { if (!selOnly) { X.metrics = null; save(); stats(); } tools(); editor(); } }); window.__draw = draw;
  if (X.settings?.weights) sm.weights = { ...X.settings.weights };
  draw.set(X.feats || []); if (X.stage !== "map") draw.lock(true);
  setInterval(() => { if (document.hidden || X.stage !== "map") return; for (const l of sm.on) X.seconds[l] = (X.seconds[l] || 0) + 5; if (sm.hexView) { const k = "hex:" + sm.hexView; X.seconds[k] = (X.seconds[k] || 0) + 5; } }, 5000);
  setInterval(() => sync(), CFG.autosave_seconds * 1000); addEventListener("online", () => sync(true)); join().catch(() => note("Saved on this device. Reconnecting…", true)).finally(head); sync();
  render();
}
const blocks = () => { const t = trackOf(S, X.answers); return S.blocks.filter((b) => b.id === "b1" || t && b.tracks.includes(t)); };
function head() {
  const bs = blocks(), at = X.stage === "map" ? 0 : X.stage === "done" ? 99 : X.step + 1;
  $(".bar").innerHTML = `<b>${esc(sv.label)}</b>${X.person ? `<span class="who">Person ${esc(X.person)}</span>` : ""}<ol class="steps">${["Draw", ...bs.map((b) => b.short)].map((t, i) => `<li ${i === at ? 'aria-current="step"' : ""} class="${i < at ? "done" : ""}">${esc(t)}</li>`).join("")}</ol><span class="save">${esc(saveNote)}</span><button class="btn" id="askb">Ask a question</button>`;
  $("#askb").onclick = () => ask.open(X.stage === "map" ? "map" : "", X.stage === "map" ? "the map" : "the survey");
}
function render() { head(); $(".work").classList.toggle("asking", X.stage !== "map"); if (X.stage === "map") mapStep(); else if (X.stage === "survey") block(); else done(); tools(); editor(); $(".side").scrollTop = 0; if (X.stage !== "map") setTimeout(fitMine, 60); }
function fitMine() { sm.map.invalidateSize(); const p = draw.feats.flatMap((f) => f.pts); if (p.length) sm.map.fitBounds(p, { padding: [50, 50], maxZoom: 13 }); }

// ---------------------------------------------------------------- step 1: draw
function stats() {
  const n = $("#stats"); if (!n) return; const r = draw.feats.filter((f) => f.kind === "route"), km = r.reduce((s, f) => s + lenKm(f.pts), 0);
  n.innerHTML = `<div><b>${fmt(miles(km))}</b><span>miles drawn</span></div><div id="onT"><b>–</b><span>on existing trail</span></div><div id="onP"><b>–</b><span>on public land</span></div>`; $("#submit").disabled = !r.some((f) => f.pts.length > 1) || !!draw.active;
  clearTimeout(stats.t); stats.t = setTimeout(() => { if (!draw.active || km < 80) { X.metrics = sm.metrics(draw.feats); const p = (v) => Math.round(v * 100) + "%"; if ($("#onT")) { $("#onT b").textContent = km ? p(X.metrics.trail_share) : "–"; $("#onP b").textContent = km ? p(X.metrics.public_share) : "–"; } } }, 350);
}
function mapStep() {
  $(".side").innerHTML = `<h2>Draw your preferred route</h2><p style="margin-top:8px">Click the map to drop points. A line joins them. Double-click to finish. Draw as many lines as you need.</p><div class="stats" id="stats"></div>
   <label class="opt" style="padding-left:0"><input type="checkbox" id="snap" ${draw.snap ? "checked" : ""}><span>Snap points to existing trails</span></label>
   <h3 style="margin-top:12px">Map layers</h3><div id="layers"></div>
   <details id="sug"><summary>Compare with a suggested route</summary><p>Finds a low-cost path between the start and end of your longest line, using existing trails first. It is only for comparison.</p><label class="fld">What should it favor?<select id="scen">${Object.entries(sm.pack.scenarios).filter(([k]) => k !== "stakeholder").map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join("")}</select></label><details><summary style="font-size:16px">Adjust the weights</summary><div id="wts"></div></details><div class="row" style="margin-top:8px"><button class="btn" id="sgo">Show suggestion</button><button class="btn" id="suse" hidden>Use it as my route</button></div><p id="sout" aria-live="polite" style="margin-top:8px"></p></details>
   <details open><summary>What guided your route?</summary><p>Tick all that apply.</p>${S.reasons.map((r) => `<label class="opt" style="min-height:36px;padding:4px"><input type="checkbox" data-r="${r.v}" ${X.reasons.includes(r.v) ? "checked" : ""}><span>${esc(r.label)}</span></label>`).join("")}<label class="fld">Anything else? (optional)<input id="rother" maxlength="300" value="${esc(X.reason_other || "")}"></label></details>
   <button class="btn go" id="submit" style="width:100%;margin-top:14px">Submit my map</button><p id="serr" class="miss" aria-live="polite"></p>`;
  if (!sm.paneled) { sm.paneled = document.createElement("div"); layerPanel(sm.paneled, sm); if (X.settings) { for (const l of sm.layers) sm.toggle(l.id, X.settings.layers_on.includes(l.id)); sm.setBase(X.settings.basemap); } sm.onChange(() => { if (X.stage === "map") dirty = true; }); }
  $("#layers").append(sm.paneled); const W = () => { $("#wts").innerHTML = Object.entries(sm.pack.criteria).map(([k, c]) => `<label class="sl"><span>${esc(c.label)}</span><input type="range" min="-30" max="30" step="5" data-w="${k}" value="${sm.weights[k] || 0}"><output>${sm.weights[k] || 0}</output></label>`).join(""); }; W();
  let sugg = null; const clearS = () => { sm.sl && sm.map.removeLayer(sm.sl); sm.sl = null; $("#suse").hidden = true; $("#sout").textContent = ""; };
  $("#snap").onchange = (e) => { draw.snap = e.target.checked; save(); };
  $("#scen").onchange = (e) => { sm.weights = { ...sm.pack.scenarios[e.target.value].weights }; X.weights_changed = true; W(); clearS(); if (sm.hexView === "score") sm.setHex("score", sm.weights); save(); };
  $("#wts").oninput = (e) => { const k = e.target.dataset.w; sm.weights[k] = +e.target.value; e.target.nextElementSibling.value = e.target.value; X.weights_changed = true; clearS(); if (sm.hexView === "score") sm.setHex("score", sm.weights); save(); };
  const longest = () => draw.feats.filter((f) => f.kind === "route" && f.pts.length > 1).sort((a, b) => lenKm(b.pts) - lenKm(a.pts))[0];
  $("#sgo").onclick = () => { const f = longest(); if (!f) return ($("#sout").textContent = "Draw a line first, so there is a start and an end."); $("#sout").textContent = "Working…"; setTimeout(() => { clearS(); sugg = sm.suggest(f.pts[0], f.pts.at(-1)); if (!sugg) return ($("#sout").textContent = "No route found between those points."); X.suggested = true;
    sm.sl = window.L.polyline(sugg.coords, { color: COLORS.ink, weight: 4, dashArray: "2 8", lineCap: "round", interactive: false, renderer: sm.r.draft }).addTo(sm.map); const k = sugg.km, t = k.trail + k.walk + k.new; $("#sout").textContent = `Dotted line: ${fmt(miles(t))} miles. ${fmt(miles(k.trail))} on existing trail, ${fmt(miles(k.walk))} on streets or sidewalks, ${fmt(miles(k.new))} new.`; $("#suse").hidden = false; save(); }, 30); };
  $("#suse").onclick = () => { const f = longest(); draw.replace(f, sugg.coords); if (f) f.from_suggestion = true; clearS(); save(); };
  $(".side").onchange = (e) => { const r = e.target.dataset?.r; if (r) { X.reasons = e.target.checked ? [...X.reasons, r] : X.reasons.filter((v) => v !== r); save(); } };
  $("#rother").oninput = (e) => { X.reason_other = e.target.value; save(); };
  $("#submit").onclick = submitMap; stats();
}
async function submitMap() {
  draw.finish(); if (!draw.feats.some((f) => f.kind === "route")) return; const b = $("#submit"); b.disabled = true; b.textContent = "Sending your map…"; X.version++; X.metrics = sm.metrics(draw.feats); X.settings = settings();
  try { const d = draft(true); const next = X.sent ? "done" : "survey"; d.properties.stage = next; if (URLB) { await join(); await api(URLB, { action: "submit_map", token: X.token, draft: d }, { tries: 5 }); } X.stage = next; sm.sl && sm.map.removeLayer(sm.sl); draw.lock(true); save(); sync(); render(); }
  catch (e) { X.version--; b.disabled = false; b.textContent = "Submit my map"; $("#serr").textContent = "Your map is safe on this device but has not been sent. Check the connection and press Submit again."; }
}
function tools() {
  const t = $(".tools"), tip = $(".tip"), on = X.stage === "map"; t.hidden = tip.hidden = !on; $(".mapbox").classList.toggle("drawing", on && draw.mode !== "edit"); if (!on) return;
  const B = (m, l, i) => `<button data-m="${m}" aria-pressed="${draw.mode === m}">${i}${l}</button>`;
  t.innerHTML = B("route", "Route", `<i style="color:${COLORS.route}"></i>`) + B("priority", "Priority area", `<i class="sq" style="color:${COLORS.priority}"></i>`) + B("avoid", "Avoid area", `<i class="sq" style="color:${COLORS.avoid}"></i>`) + B("note", "Note", "") + B("edit", "Move or edit", "") + `<button data-a="undo" ${draw.undoStack.length ? "" : "disabled"}>Undo</button>` + (draw.active ? `<button data-a="finish" style="background:var(--forest);color:#fff">Finish ${draw.mode === "route" ? "line" : "area"}</button>` : "");
  t.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.m) draw.setMode(b.dataset.m); else draw[b.dataset.a](); tools(); editor(); };
  const c = draw.current; tip.textContent = draw.mode === "edit" ? (draw.sel ? "Drag a point to move it. Drag a faint point to add one." : "Click a line, area or note to change it.") : draw.mode === "note" ? "Click where the note belongs." : c ? (c.pts.length < (c.kind === "route" ? 2 : 3) ? "Keep clicking to add points." : "Double-click to finish.") : draw.mode === "route" ? "Click where your route starts." : "Click around the edge of the area.";
}
function editor() {
  const n = $(".edit"), f = X.stage === "map" && !draw.active && draw.selected; if (!f) { n.hidden = true; n.dataset.id = ""; return; } if (n.dataset.id === f.id && !n.hidden) { $("[data-del]", n).textContent = draw.selNode != null ? "Delete this point" : "Delete"; return; }
  n.hidden = false; n.dataset.id = f.id; n.innerHTML = `<label class="fld" style="margin-top:0">${f.kind === "note" ? "What should planners know here?" : "Why here? (optional)"}<textarea rows="3" maxlength="500">${esc(f.note)}</textarea></label><div class="row"><button class="btn go" data-ok>Done</button><button class="btn" data-del>Delete</button></div>`;
  $("textarea", n).oninput = (e) => { f.note = e.target.value; save(); }; $("[data-ok]", n).onclick = () => { if (f.kind === "note" && !f.note.trim()) draw.remove(); else draw.select(null); }; $("[data-del]", n).onclick = () => draw.remove(); if (f.kind === "note") $("textarea", n).focus();
}

// ---------------------------------------------------------------- step 2+: questions
const A = () => X.answers, vis = (x) => !x.show_if || Object.entries(x.show_if).every(([k, v]) => v.includes(A()[k]));
const opts = (id, type, options) => options.map((p) => `<label class="opt"><input type="${type === "multi" ? "checkbox" : "radio"}" name="${id}" value="${p.v}" ${(type === "multi" ? (A()[id] || []).includes(p.v) : A()[id] === p.v) ? "checked" : ""}><span>${esc(p.label)}${p.sub ? `<small>${esc(p.sub)}</small>` : ""}</span></label>`).join("");
const num = (id, pre, max, label) => `<div class="money"><span>${pre || ""}</span><input type="number" inputmode="decimal" name="${id}" min="0" max="${max}" value="${A()[id] ?? ""}" aria-label="${esc(label)}"></div>`;
function body(x) {
  if (x.type === "single" || x.type === "multi") return opts(x.id, x.type, x.options);
  if (x.type === "group") return x.parts.map((p) => `<div role="group" aria-label="${esc(p.label)}"><div class="sub">${esc(p.label)}</div>${p.type === "number" ? num(p.id, p.prefix, p.max, p.label) : opts(p.id, p.type, p.options)}</div>`).join("");
  if (x.type === "rank") { const r = A()[x.id] || []; return x.options.map((p) => `<button type="button" class="rk" data-rank="${x.id}" data-v="${p.v}" aria-pressed="${r.includes(p.v)}"><b>${r.indexOf(p.v) + 1 || ""}</b><span>${esc(p.label)}</span></button>`).join(""); }
  if (x.type === "matrix") return x.rows.map((r) => `<div class="mx" role="radiogroup" aria-label="${esc(r.label)}"><span>${esc(r.label)}</span><div class="five">${[1, 2, 3, 4, 5].map((v) => `<label><input type="radio" name="${r.id}" value="${v}" data-n ${A()[r.id] === v ? "checked" : ""} aria-label="${v}"><span>${v}</span></label>`).join("")}</div></div>`).join("");
  if (x.type === "wtp") { const b = X.bid, f = (s) => s.replace("{bid}", b), y = A().q5_2_yes; A().q5_2_bid = b; return x.scenario.map((s) => `<p>${esc(s)}</p>`).join("") + (b ? `<div class="sub">${esc(f(x.ask))}</div>${opts("q5_2_yes", "single", [{ v: "yes", label: "YES" }, { v: "no", label: "NO" }])}` : `<p class="miss">Waiting for the connection…</p>`) + (y === "no" ? `<div class="sub">${esc(f(x.why))}</div>${opts("q5_2_why", "single", x.why_options)}` : "") + (y === "yes" ? `<div class="sub">${esc(x.max)}</div>${num("q5_2_max", "$", 100000, x.max)}` : ""); }
  if (x.type === "followup") return opts("q5_3", "single", [{ v: "yes", label: "Yes" }, { v: "no", label: "No" }]) + (A().q5_3 === "yes" ? `<label class="fld">Preferred email<input type="email" name="email" autocomplete="email" value="${esc(X.email || "")}"></label>` : "");
}
const card = (x) => `<div class="q" data-q="${x.id}" role="group" aria-label="Question ${x.num}"><div class="t">${x.num}&nbsp; ${esc(x.text)}</div>${x.note ? `<div class="n">${esc(x.note)}</div>` : ""}${x.map ? `<p class="hint">Answer for the route you drew, shown on the map.</p>` : ""}${body(x)}<div class="xp"><button type="button" class="btn link" data-help aria-expanded="false">What does this mean?</button><button type="button" class="btn link" data-ask>Ask a question</button><p class="help" hidden>${esc(x.help)}</p></div></div>`;
function block() {
  const bs = blocks(); X.step = Math.min(X.step, bs.length - 1); const b = bs[X.step], last = X.step === bs.length - 1 && X.step > 0;
  $(".side").onchange = null; $(".side").innerHTML = `<h2>${esc(b.title)}</h2>${b.intro ? `<p style="margin-top:6px">${esc(b.intro)}</p>` : ""}<form id="f">${b.questions.filter(vis).map(card).join("")}</form><p class="miss" id="serr" aria-live="polite"></p><div class="row"><button class="btn" id="back">${X.step ? "Back" : "Edit my map"}</button><button class="btn go" id="next">${last ? "Submit my answers" : "Next"}</button></div>`;
  const F = $("#f"), redo = (id) => { const x = b.questions.find((v) => v.id === id), n = $(`[data-q="${id}"]`); if (n) n.outerHTML = card(x); };
  F.onsubmit = (e) => e.preventDefault();
  F.onchange = (e) => { const i = e.target, id = i.name; if (!id || id === "email") return; const x = b.questions.find((v) => questionIds(v).includes(id) || v.id === id);
    if (i.type === "checkbox") { let v = [...F.querySelectorAll(`[name="${id}"]:checked`)].map((n) => n.value); if (x.max && v.length > x.max) { i.checked = false; $("#serr").textContent = `Choose up to ${x.max}. Untick one first.`; return; } if (v.includes("none") && v.length > 1) { v = i.value === "none" ? ["none"] : v.filter((k) => k !== "none"); A()[id] = v; redo(x.id); } A()[id] = v; }
    else if (i.type === "radio") { A()[id] = i.dataset.n != null ? +i.value : i.value; if (id === "q5_2_yes") { delete A()[i.value === "yes" ? "q5_2_why" : "q5_2_max"]; redo("q5_2"); $(`[name=q5_2_yes]:checked`).focus(); } if (id === "q5_3") { if (i.value === "no") delete X.email; redo("q5_3"); $(`[name=q5_3]:checked`).focus(); } if (x.role) { if (id === "q1_2") delete A().q1_2b; const at = $(".side").scrollTop; block(); $(".side").scrollTop = at; $(`[name=${id}]:checked`)?.focus(); head(); } }
    $("#serr").textContent = ""; save(); };
  F.oninput = (e) => { const i = e.target; if (i.name === "email") { X.email = i.value.trim(); save(); } else if (i.type === "number") { if (i.value === "" || !i.checkValidity()) delete A()[i.name]; else A()[i.name] = +i.value; save(); } };
  F.onclick = (e) => { const c = e.target.closest("[data-q]"), x = c && b.questions.find((v) => v.id === c.dataset.q), k = e.target.closest("[data-rank]");
    if (e.target.closest("[data-help]")) { const h = $(".help", c); h.hidden = !h.hidden; e.target.setAttribute("aria-expanded", !h.hidden); if (!h.hidden) { X.faq_log.push({ on: x.id, help: true, at: new Date().toISOString() }); save(); } } else if (e.target.closest("[data-ask]")) ask.open(x.id, "question " + x.num);
    else if (k) { const r = A()[x.id] || []; A()[x.id] = r.includes(k.dataset.v) ? r.filter((v) => v !== k.dataset.v) : [...r, k.dataset.v]; save(); const v = k.dataset.v; redo(x.id); $(`[data-v="${v}"]`).focus(); } };
  $("#back").onclick = () => { if (X.step) X.step--; else { X.stage = "map"; draw.lock(false); draw.setMode("edit"); } save(); sync(); render(); };
  $("#next").onclick = () => { if (X.step === 0 && !trackOf(S, A())) { $("#serr").textContent = "Choose your role, so you get the right questions."; $(`[data-q="${A().q1_2 ? "q1_2b" : "q1_2"}"]`).scrollIntoView({ block: "center" }); return; }
    const bad = F.querySelector("input:invalid"); if (bad) { $("#serr").textContent = bad.type === "email" ? "Check the email address." : "Check the highlighted amount."; bad.focus(); return; } if (last) submit(); else { X.step++; save(); render(); } };
}
async function submit() {
  const b = $("#next"), allowed = new Set(blocks().flatMap((k) => k.questions.filter(vis).flatMap((x) => questionIds(x).concat(x.type === "followup" ? ["q5_3"] : [])))), answers = Object.fromEntries(Object.entries(A()).filter(([k, v]) => allowed.has(k) && v !== "" && !(Array.isArray(v) && !v.length)));
  b.disabled = true; b.textContent = "Sending…"; const body = { action: "submit_survey", token: X.token, track: trackOf(S, A()), answers, email: A().q5_3 === "yes" ? X.email || "" : "", faq_log: X.faq_log, consent: X.consent, started: X.started, map_version: X.version };
  try { if (URLB) { await join(); await api(URLB, body, { tries: 5 }); } X.stage = "done"; X.sent = answers; delete X.email; save(); sync(); render(); } catch { b.disabled = false; b.textContent = "Submit my answers"; $("#serr").textContent = "Your answers are safe on this device but have not been sent. Check the connection and press Submit again."; }
}
function done() {
  $(".side").onchange = null; $(".side").innerHTML = `<h1>Thank you</h1><p style="font-size:18px;margin-top:10px">${URLB ? "Your map and answers have been received." : "Practice mode: your map and answers are saved on this device only."}</p>${X.person ? `<p>You are <b>Person ${esc(X.person)}</b> in the group discussion.</p>` : ""}<div class="row"><button class="btn" id="re">Edit my map</button><button class="btn" id="dl">Download my map</button><button class="btn" id="nx">Next person on this device</button></div>`;
  $("#re").onclick = () => { X.stage = "map"; X.step = 0; draw.lock(false); draw.setMode("edit"); save(); render(); }; $("#dl").onclick = () => download(`${sv.id}-person-${X.person || "me"}.geojson`, JSON.stringify(draft(true), null, 1)); $("#nx").onclick = async () => { await sync(true); store.del(KEY); location.reload(); };
}
