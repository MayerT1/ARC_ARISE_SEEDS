#!/usr/bin/env python3
"""Build one folder per survey from config/surveys.json and the planner's data.

    python tools/build.py

To change the set of surveys (12 counties, mixed regions, more, fewer), edit the "surveys" list in
config/surveys.json and rerun. "counties" takes one or more FIPS codes. Needs: pip install h3 shapely
"""
import json, pathlib, shutil
import h3
from shapely.geometry import shape, mapping, Point
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT = pathlib.Path(__file__).resolve().parents[1]
PLANNER = next(ROOT.parent.glob("Task 2*")) / "greenbelt_corridor_planner" / "docs" / "data"
BUFFER_DEG = 0.02   # about 2 km, so routes can leave the county and meet the neighbor's
RINGS = 1

def load(name): return json.loads((PLANNER / name).read_text(encoding="utf-8"))

def decode(s):
    out, i, lat, lon = [], 0, 0, 0
    while i < len(s):
        v = []
        for _ in range(2):
            shift = res = 0
            while True:
                b = ord(s[i]) - 63; i += 1
                res |= (b & 31) << shift; shift += 5
                if b < 32: break
            v.append(~(res >> 1) if res & 1 else res >> 1)
        lat += v[0]; lon += v[1]
        out.append((lat / 1e5, lon / 1e5))
    return out

def polys(g):
    """Keep polygon parts only (the source files carry slivers and stray lines)."""
    if g.geom_type in ("Polygon", "MultiPolygon"): return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")]
    return unary_union(parts) if parts else None

def rounded(g, nd=5):
    def r(c): return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], nd), round(c[1], nd)]
    m = mapping(g); return {"type": m["type"], "coordinates": r(m["coordinates"])}

PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><title>{label}</title>
<script>location.replace("../../app/survey.html?survey={id}" + (location.search ? "&" + location.search.slice(1) : ""))</script>
<p><a href="../../app/survey.html?survey={id}">Open the {label} survey</a></p></html>
"""

def main():
    cfg = json.loads((ROOT / "config/surveys.json").read_text(encoding="utf-8"))
    net, cells, pcfg, padus = load("network.json"), load("cells.json"), load("config.json"), load("padus.json")
    outline = {f["properties"]["fips"]: polys(shape(f["geometry"]).buffer(0) if f["geometry"]["type"] != "GeometryCollection"
               else shape(f["geometry"])) for f in pcfg["county_outline"]["features"]}
    meta = {c["fips"]: c for c in cells["counties"]}
    geoms = [decode(g) for g in net["edges"]["geom"]]
    pad = []
    for f in padus["features"]:
        g = polys(shape(f["geometry"]))
        if g is not None and not g.is_empty: pad.append((g.buffer(0), f["properties"]))
    h_ix = {h: i for i, h in enumerate(cells["h3"])}
    keep = {s["id"] for s in cfg["surveys"]}
    for d in (ROOT / "surveys").iterdir():
        if d.is_dir() and d.name not in keep: shutil.rmtree(d); print("removed", d.name)

    for s in cfg["surveys"]:
        fips = s["counties"]
        area = unary_union([outline[f].buffer(0) for f in fips]); zone = area.buffer(BUFFER_DEG); pz = prep(zone)
        x0, y0, x1, y1 = zone.bounds
        inside = [i for i, c in enumerate(cells["county"]) if cells["counties"][c]["fips"] in fips]
        hs = list(inside); seen = set(inside)
        for i in inside:
            for n in h3.grid_disk(cells["h3"][i], RINGS):
                j = h_ix.get(n)
                if j is not None and j not in seen: seen.add(j); hs.append(j)
        hmap = {g: l for l, g in enumerate(hs)}
        E = net["edges"]; nmap = {}; e = {k: [] for k in ("u", "v", "cls", "km", "name", "geom")}; names = {}
        def node(n): return nmap.setdefault(n, len(nmap))
        for i, g in enumerate(geoms):
            la, lo = g[len(g) // 2]
            if not (x0 <= lo <= x1 and y0 <= la <= y1) or not pz.contains(Point(lo, la)): continue
            e["u"].append(node(E["u"][i])); e["v"].append(node(E["v"][i])); e["cls"].append(E["cls"][i]); e["km"].append(E["km"][i])
            e["name"].append(names.setdefault(net["names"][E["name"][i]] or "", len(names))); e["geom"].append(E["geom"][i])
        order = sorted(nmap, key=nmap.get); N = net["nodes"]
        gaps = {"u": [], "v": [], "km": [], "hex": []}; G = net["gaps"]
        for i in range(len(G["u"])):
            if G["u"][i] in nmap and G["v"][i] in nmap:
                hx = [hmap[h] for h in G["hex"][i] if h in hmap]
                if hx:
                    gaps["u"].append(nmap[G["u"][i]]); gaps["v"].append(nmap[G["v"][i]]); gaps["km"].append(G["km"][i]); gaps["hex"].append(hx)
        pf = []
        for g, p in pad:
            if not pz.intersects(g): continue
            c = polys(g.intersection(zone))
            if c is None or c.is_empty: continue
            c = c.simplify(0.0001)
            pf.append({"type": "Feature", "geometry": rounded(c), "properties": {"name": p.get("Unit_Nm") or p.get("Loc_Nm") or "Protected area",
                       "manager": p.get("Mang_Name") or p.get("Loc_Mang") or "", "category": p.get("Category") or "", "access": p.get("Pub_Access") or ""}})
        pack = {
            "id": s["id"], "label": s["label"], "generated": cells["meta"]["generated"], "counties": [meta[f] for f in fips],
            "outline": {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"fips": f, "name": meta[f]["name"]},
                        "geometry": rounded(outline[f].buffer(0).simplify(0.0005), 4)} for f in fips]},
            "hubs": [{k: h[k] for k in ("id", "name", "type", "lat", "lon")} for h in pcfg["hubs"] if pz.contains(Point(h["lon"], h["lat"]))],
            "walkable": [w for w in net["walkable"] if pz.contains(Point(w["lon"], w["lat"]))], "public": {"type": "FeatureCollection", "features": pf},
            "net": {"classes": net["classes"], "names": sorted(names, key=names.get), "edges": e, "gaps": gaps,
                    "nodes": {"lat": [N["lat"][n] for n in order], "lon": [N["lon"][n] for n in order], "hex": [hmap.get(N["hex"][n], -1) for n in order]}},
            "cells": {"h3": [cells["h3"][i] for i in hs], "n_inside": len(inside), "protected": [cells["protected"][i] for i in hs],
                      "norm": {k: [v[i] for i in hs] for k, v in cells["norm"].items()}, "raw": {k: [v[i] for i in hs] for k, v in cells["raw"].items()}},
            "criteria": pcfg["criteria"], "scenarios": pcfg["scenarios"], "corridor": pcfg["corridor"],
        }
        d = ROOT / "surveys" / s["id"]; d.mkdir(parents=True, exist_ok=True)
        out = json.dumps(pack, separators=(",", ":"), ensure_ascii=False); (d / "map.json").write_text(out, encoding="utf-8")
        (d / "index.html").write_text(PAGE.format(**{k: s[k] for k in ("id", "label")}), encoding="utf-8")
        print(f"{s['id']:15} {len(out)/1e6:5.2f} MB  {len(e['u']):6} segments  {len(inside):4} hexes  {len(pf):4} public areas  {len(pack['hubs'])} hubs")

if __name__ == "__main__": main()
