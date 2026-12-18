/**
 * SEEDS integrated survey: Google Drive backend (Apps Script web app).
 *
 * Open the Google Sheet that should receive the responses, choose Extensions > Apps Script, paste this file and
 * run setup() once. It adds the tabs participants, maps, responses and followup to that Sheet, and a "maps" folder
 * beside it for the GeoJSON files: maps/<session>/<survey>/<survey>_person-A_v1.geojson
 * Other tabs are left alone. The log shows the facilitator passcode.
 *
 * Drafts in progress live in the script cache (fast, no file writes). Submitted maps and answers are
 * written to Drive before the person is told they were received. Every submit can be safely repeated.
 */
var TABS = {
  participants: ["response_id", "person", "session", "survey", "status", "joined", "stage", "track", "bid"],
  maps: ["response_id", "person", "session", "survey", "status", "version", "submitted", "miles", "trail_share", "public_share", "layers_on", "reasons", "file", "geojson"],
  responses: ["response_id", "person", "session", "survey", "status", "track", "submitted", "started", "consent", "map_version", "raw"],
  followup: ["response_id", "email", "submitted"]
};
var BIDS = [15, 35, 65, 100, 150, 250], CACHE_S = 21600, MAX_DRAFT = 95000, CELL = 45000;

function setup() {
  var P = PropertiesService.getScriptProperties(), ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Open the response Sheet first, then Extensions > Apps Script, and paste this code there.");
  Object.keys(TABS).forEach(function (t) {
    var s = ss.getSheetByName(t) || ss.insertSheet(t), v = s.getDataRange().getValues(), first = (v[0] || []).slice(0, TABS[t].length).join("|");
    if (first === TABS[t].join("|")) return;
    if (first.replace(/\|/g, "") || v.length > 1) throw new Error('The tab "' + t + '" already holds something else. Rename it, then run setup again.');
    s.getRange(1, 1, 1, TABS[t].length).setValues([TABS[t]]); s.setFrozenRows(1);
  });
  var up = DriveApp.getFileById(ss.getId()).getParents(), home = up.hasNext() ? up.next() : DriveApp.getRootFolder();
  P.setProperties({ SHEET: ss.getId(), MAPS: P.getProperty("MAPS") || folder_(home, "maps").getId(), PASSCODE: P.getProperty("PASSCODE") || Utilities.getUuid().slice(0, 8) });
  console.log("Facilitator passcode: " + P.getProperty("PASSCODE"));
  console.log("Responses go to: " + ss.getName() + ". Maps go to: " + home.getName() + "/maps");
}
/** Run to replace the passcode, for example after an event. */
function newPasscode() { PropertiesService.getScriptProperties().setProperty("PASSCODE", Utilities.getUuid().slice(0, 8)); setup(); }

function doGet() { return out_({ ok: true, info: "SEEDS survey backend" }); }
function doPost(e) {
  try {
    var b = JSON.parse(e.postData.contents), f = { join: join_, draft: draft_, submit_map: submitMap_, submit_survey: submitSurvey_, list: list_, results: results_ }[b.action];
    if (!f) return out_({ ok: false, error: "Unknown action." });
    return out_(f(b));
  } catch (err) {
    var m = String(err && err.message || err);
    if (m.indexOf("USER:") === 0) return out_({ ok: false, error: m.slice(5) });
    console.error(m); return out_({ ok: false, retry: true, error: "The server is busy. Trying again." });
  }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function no_(m) { throw new Error("USER:" + m); }
function cache_() { return CacheService.getScriptCache(); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function tab_(n) { return SpreadsheetApp.openById(prop_("SHEET")).getSheetByName(n); }
function rows_(n) { var v = tab_(n).getDataRange().getValues(), h = v.shift() || []; return v.map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o; }); }
function id_(v) { v = String(v || ""); if (!/^[0-9a-f-]{36}$/i.test(v)) no_("Bad response id."); return v; }
function slug_(v) { v = String(v || ""); if (!/^[A-Za-z0-9-]{1,40}$/.test(v)) no_("Bad survey or session."); return v; }
/** Text that a spreadsheet could run as a formula is stored as plain text. */
function safe_(v) { if (v == null) return ""; if (typeof v === "number" || typeof v === "boolean") return v; v = Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v); return (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).slice(0, CELL); }
function letter_(n) { var s = ""; n++; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - r - 1) / 26; } return s; }
function lock_(fn) { var l = LockService.getScriptLock(); l.waitLock(25000); try { var r = fn(); SpreadsheetApp.flush(); return r; } finally { l.releaseLock(); } }

function person_(token) {
  var c = cache_(), hit = c.get("p_" + token); if (hit) return JSON.parse(hit);
  var r = rows_("participants").filter(function (x) { return x.response_id === token; })[0]; if (!r) return null;
  var p = { id: token, person: r.person, session: r.session, survey: r.survey, status: r.status, bid: r.bid }; c.put("p_" + token, JSON.stringify(p), CACHE_S); return p;
}
function must_(b) { return person_(id_(b.token)) || no_("This response has not joined a session."); }

function join_(b) {
  var t = id_(b.token), s = slug_(b.session), v = slug_(b.survey), st = b.status === "live" ? "live" : "pilot";
  return lock_(function () {
    var p = person_(t);
    if (!p) {
      var all = rows_("participants"), n = all.filter(function (r) { return r.session === s && r.survey === v; }).length;
      p = { id: t, person: letter_(n), session: s, survey: v, status: st, bid: BIDS[(all.length * 5 + Math.floor(all.length / 6)) % 6] };
      tab_("participants").appendRow([t, p.person, s, v, st, new Date(), "map", "", p.bid]);
      cache_().put("p_" + t, JSON.stringify(p), CACHE_S); cache_().remove("ix_" + s);
    }
    return { ok: true, person: p.person, bid: p.bid };
  });
}
function keep_(p, draft) {
  var s = JSON.stringify(draft); if (s.length > MAX_DRAFT) no_("This map is too large to save. Remove some points."); checkMap_(draft);
  cache_().put("d_" + p.id, s, CACHE_S); return s;
}
function checkMap_(d) {
  if (!d || d.type !== "FeatureCollection" || !Array.isArray(d.features) || d.features.length > 500) no_("That is not a valid map.");
  d.features.forEach(function (f) { if (!f.geometry || ["LineString", "Polygon", "Point"].indexOf(f.geometry.type) < 0 || !/^-?[\d.,\[\]\s-]+$/.test(JSON.stringify(f.geometry.coordinates))) no_("That is not a valid map."); });
}
function draft_(b) { keep_(must_(b), b.draft); return { ok: true }; }

function submitMap_(b) {
  var p = must_(b), d = b.draft, v = Math.max(1, Math.min(99, parseInt(d && d.properties && d.properties.version, 10) || 1));
  d.properties.person = p.person; d.properties.session = p.session; d.properties.survey = p.survey; d.properties.status = p.status;
  var text = keep_(p, d), mark = "m_" + p.id + "_" + v, pr = d.properties, m = pr.metrics || {};
  // The file is written outside the lock so a whole room can submit together.
  var url = cache_().get(mark); if (!url) { url = file_(p, v, text); cache_().put(mark, url, CACHE_S); }
  return lock_(function () {
    var sh = tab_("maps"), dup = rows_("maps").some(function (r) { return r.response_id === p.id && Number(r.version) === v; });
    if (!dup) sh.appendRow([p.id, p.person, p.session, p.survey, p.status, v, new Date(), Math.round((Number(m.km) || 0) * 6.21371) / 10, Number(m.trail_share) || 0, Number(m.public_share) || 0, safe_((pr.settings || {}).layers_on), safe_(pr.reasons), url, text.length <= CELL ? text : ""]);
    stage_(p, pr.stage === "done" ? "done" : "survey"); return { ok: true };
  });
}
function folder_(parent, name) { var it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); }
function file_(p, v, text) {
  var key = "f_" + p.session + "_" + p.survey, fid = cache_().get(key), dir;
  if (fid) dir = DriveApp.getFolderById(fid); else { dir = lock_(function () { return folder_(folder_(DriveApp.getFolderById(prop_("MAPS")), p.session), p.survey); }); cache_().put(key, dir.getId(), CACHE_S); }
  var name = p.survey + "_person-" + p.person + "_v" + v + ".geojson", old = dir.getFilesByName(name); if (old.hasNext()) { var f = old.next(); f.setContent(text); return f.getUrl(); }
  return dir.createFile(name, text, "application/geo+json").getUrl();
}
function stage_(p, stage, track) {
  var sh = tab_("participants"), v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (v[i][0] === p.id) { sh.getRange(i + 1, 7).setValue(stage); if (track) sh.getRange(i + 1, 8).setValue(track); break; }
  cache_().remove("ix_" + p.session);
}
function submitSurvey_(b) {
  var p = must_(b), a = b.answers || {}, track = /^[ABCD]$/.test(b.track) ? b.track : no_("Choose a role first."), raw = { answers: a, faq_log: (b.faq_log || []).slice(-60) };
  if (JSON.stringify(raw).length > 60000) no_("This response is too large.");
  var keys = Object.keys(a).filter(function (k) { return /^q\d_\d+[a-z0-9_]*$/.test(k); });
  return lock_(function () {
    var sh = tab_("responses"), v = sh.getDataRange().getValues(), h = v[0];
    if (!v.some(function (r, i) { return i && r[0] === p.id; })) {
      keys.forEach(function (k) { if (h.indexOf(k) < 0) { h.push(k); sh.getRange(1, h.length).setValue(k); } });
      var o = { response_id: p.id, person: p.person, session: p.session, survey: p.survey, status: p.status, track: track, submitted: new Date(), started: safe_(b.started), consent: safe_(b.consent), map_version: Number(b.map_version) || 1, raw: safe_(raw) };
      keys.forEach(function (k) { o[k] = safe_(a[k]); }); sh.appendRow(h.map(function (k) { return o[k] === undefined ? "" : o[k]; }));
    }
    var em = String(b.email || "").trim(); if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em) && !rows_("followup").some(function (r) { return r.response_id === p.id; })) tab_("followup").appendRow([p.id, safe_(em), new Date()]);
    stage_(p, "done", track); return { ok: true };
  });
}

// ---- facilitator (passcode required). Response ids and emails are never returned.
function staff_(b) {
  var c = cache_(), bad = Number(c.get("bad") || 0); if (bad > 40) no_("Too many wrong passcodes. Wait 10 minutes.");
  if (!b.passcode || b.passcode !== prop_("PASSCODE")) { c.put("bad", String(bad + 1), 600); no_("That passcode is not right."); }
}
function people_(session) {
  if (session === "all") return rows_("participants"); var c = cache_(), k = "ix_" + slug_(session), hit = c.get(k); if (hit) return JSON.parse(hit);
  var r = rows_("participants").filter(function (x) { return x.session === session; }); var s = JSON.stringify(r); if (s.length < 95000) c.put(k, s, 20); return r;
}
function list_(b) {
  staff_(b); var ppl = people_(b.session), c = cache_(), got = {}, need = false;
  for (var i = 0; i < ppl.length; i += 100) { var g = c.getAll(ppl.slice(i, i + 100).map(function (p) { return "d_" + p.response_id; })); for (var k in g) got[k] = g[k]; }
  ppl.forEach(function (p) { if (!got["d_" + p.response_id] && p.stage !== "map") need = true; });
  if (need) rows_("maps").forEach(function (r) { var k = "d_" + r.response_id; if (r.geojson && (!got[k] || got[k].saved && got[k].v <= r.version)) got[k] = { saved: r.geojson, v: r.version }; });
  return { ok: true, people: ppl.map(function (p) { var d = got["d_" + p.response_id], j = d ? JSON.parse(d.saved || d) : null; return { person: p.person, session: p.session, survey: p.survey, track: p.track, stage: p.stage, draft: j }; }) };
}
function results_(b) {
  staff_(b); var s = b.session === "all" ? null : slug_(b.session);
  return { ok: true, responses: rows_("responses").filter(function (r) { return !s || r.session === s; }).map(function (r) { var raw = {}; try { raw = JSON.parse(r.raw); } catch (_) { /* oversized */ } var a = raw.answers || {}; if (!raw.answers) Object.keys(r).forEach(function (k) { if (/^q\d_/.test(k) && r[k] !== "") a[k] = r[k]; }); return { person: r.person, session: r.session, survey: r.survey, status: r.status, track: r.track, submitted: r.submitted, answers: a, asked: raw.faq_log || [] }; }) };
}
