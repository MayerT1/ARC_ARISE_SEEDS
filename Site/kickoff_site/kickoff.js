/* SEEDS kickoff site. All content comes from site.json (edit on GitHub). */
(async function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ext = (url) => (/^https?:/.test(url) ? ` target="_blank" rel="noopener"` : "");

  let S;
  try {
    S = await (await fetch("site.json", { cache: "no-cache" })).json();
  } catch (e) {
    $("main").insertAdjacentHTML("afterbegin", `<p class="note" style="padding:16px">Could not load site.json: ${esc(e.message)}</p>`);
    return;
  }

  // ---------------------------------------------------------------- event
  const ev = S.event || {};
  document.title = ev.title || document.title;
  $("#ev-title").textContent = ev.title || "";
  $("#ev-subtitle").textContent = ev.subtitle || "";
  $("#ev-when").textContent = ev.when || "To be confirmed";
  $("#ev-status").textContent = ev.when_status || "";
  $("#ev-time").textContent = ev.default_times || "To be confirmed";
  $("#ev-where").textContent = ev.where || "To be confirmed";
  $("#ev-join").innerHTML = ev.join_link ? `<a href="${esc(ev.join_link)}" target="_blank" rel="noopener">Join remotely</a>` : "";
  $("#ev-hosts").textContent = ev.hosts || "";
  $("#foot-updated").textContent = ev.updated ? `Updated ${ev.updated}` : "";

  // ---------------------------------------------------------------- outcomes
  const outcomes = Object.fromEntries((S.outcomes || []).map((o) => [o.id, o]));
  $("#outcomes-list").innerHTML = (S.outcomes || []).map((o) =>
    `<li><span class="oid">${esc(o.id)}</span><b>${esc(o.title)}</b><p>${esc(o.text)}</p></li>`).join("");
  const tags = (ids) => (ids || []).map((id) => `<span class="tag" title="${esc(outcomes[id]?.title || "")}">${esc(id)}</span>`).join(" ");

  // ---------------------------------------------------------------- agenda
  const cls = (s) => esc((s || "").replace(/\s/g, "-"));
  $("#agenda-tbl").innerHTML = `<thead><tr><th>Time</th><th>Session</th><th>Lead</th><th>Type</th><th>Builds</th></tr></thead><tbody>${(S.agenda || []).map((a) => `
    <tr class="k-${cls(a.format)}">
      <td class="t"><b>${esc(a.start)}</b>${a.end ? `–${esc(a.end)}` : ""}</td>
      <td class="s"><b>${esc(a.title)}</b>${a.detail ? `<p>${esc(a.detail)}</p>` : ""}${(a.list || []).length
        ? `<ol class="alist">${a.list.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}${(a.links || []).length
        ? `<p class="alinks">${a.links.map((l) => `<a href="${esc(l.url)}"${ext(l.url)}>${esc(l.label)}</a>`).join("")}</p>` : ""}</td>
      <td class="who">${esc(a.lead)}</td>
      <td><span class="fmt ${cls(a.format)}">${esc(a.format)}</span></td>
      <td>${tags(a.outcomes)}</td></tr>`).join("")}</tbody>`;

  // ---------------------------------------------------------------- roles
  $("#roles-grid").innerHTML = (S.partners || []).map((p) => `<article class="role">
    <div><div class="ab">${esc(p.short)}</div><div class="nm">${esc(p.org)}</div></div>
    <div class="rl">${esc(p.role)}</div>
    <ul>${(p.tasks || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul></article>`).join("");

  // ---------------------------------------------------------------- dietary email
  const L = S.logistics || {};
  const mail = L.dietary_email
    ? `mailto:${L.dietary_email}?subject=${encodeURIComponent("SEEDS kickoff (Jan 7): dietary needs")}&body=${encodeURIComponent("Name:\nOrganization:\nDietary restrictions or allergies:\n")}`
    : null;
  document.querySelectorAll("[data-dietary]").forEach((a) => (mail ? (a.href = mail) : a.remove()));
  $("#lg-diet").innerHTML = L.dietary_email
    ? `${esc(L.dietary_note || "")} Email <a href="${mail}">${esc(L.dietary_email)}</a>.` : "";

  // ---------------------------------------------------------------- getting there
  $("#lg-room").textContent = L.room ? `${L.room} · ${ev.where || ""}`.replace(`${L.room} · ${L.room}`, L.room) : "";
  $("#lg-directions").textContent = L.directions || "";
  const gmaps = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
  $("#lg-points").innerHTML = (L.points || []).map((p, i) => `<li class="${esc(p.kind)}">
    <span class="pin">${p.kind === "parking" ? "P" : i + 1}</span>
    <span><b>${esc(p.label)}</b><br><span class="ll">${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}</span>
    · <a href="${gmaps(p)}" target="_blank" rel="noopener">Directions</a></span></li>`).join("");
  if (window.L && (L.points || []).length) {
    const map = window.L.map("map", { scrollWheelZoom: false });
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    const marks = L.points.map((p, i) => {
      const icon = window.L.divIcon({ className: `mk ${p.kind}`, html: p.kind === "parking" ? "P" : String(i + 1), iconSize: [28, 28] });
      return window.L.marker([p.lat, p.lon], { icon, title: p.label }).addTo(map)
        .bindPopup(`<b>${esc(p.label)}</b><br><a href="${gmaps(p)}" target="_blank" rel="noopener">Directions</a>`);
    });
    map.fitBounds(window.L.featureGroup(marks).getBounds().pad(0.6), { maxZoom: 18 });
  } else {
    $("#map").hidden = true;
  }

  // ---------------------------------------------------------------- pre-work + links
  $("#prework-list").innerHTML = (S.prework || []).map((p) => {
    if (typeof p === "string") return `<li>${esc(p)}</li>`;
    if (p.dietary) return mail ? `<li>${esc(p.text)} <a href="${mail}">Email dietary needs</a></li>` : "";
    return `<li>${esc(p.text)}${p.link ? ` <a href="${esc(p.link)}"${ext(p.link)}>${esc(p.label || "Open")}</a>` : ""}</li>`;
  }).join("");
  $("#links-list").innerHTML = (S.links || []).map((l) => `<li><a href="${esc(l.url)}"${ext(l.url)}>${esc(l.label)}</a></li>`).join("");
})();
