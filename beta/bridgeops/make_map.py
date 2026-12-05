"""Signed week + traffic layer -> one HTML map (Leaflet on live OpenStreetMap tiles).

Pick a day: bridges closed that day are red, with the route the closure interrupts (blue) and the alternate route
traffic takes (dashed purple). Side panel: holiday / moratorium banner, delay per district against its budget, each
closure with crew, jobs, detour and work window, live incidents. Optional live traffic overlay: paste a TomTom key.

Usage: python make_map.py <bundle dir> <board_week_*_traffic.json> [map.html] [--live live_traffic.json [--embed-key]]
"""
import json
import sys
from pathlib import Path

bundle, board_path = Path(sys.argv[1]), Path(sys.argv[2])
out = Path(sys.argv[3] if len(sys.argv) > 3 else "map.html")
ev = [json.loads(line) for line in (bundle / "events.jsonl").open()]
last = lambda k: next((e for e in reversed(ev) if e["kind"] == k), None)  # noqa: E731
sched, rep = last("week_schedule")["detail"], last("week_report")["detail"]
board = json.loads(board_path.read_text())
tr = board["traffic"]
incidents = [e["detail"] | {"id": e["subject"]} for e in ev if e["kind"] == "incident_reported"]
data = {
    "days": tr["days"], "budget": tr["budget_vh_per_day"], "bridges": tr["bridges"],
    "placed": [{"id": p["id"], "crew": p["crew"], "bridge": p["bridge"], "days": p["days"], "label": p["label"],
                "category": p["category"], "priority": p["priority"],
                "src": (f"{p['why']['report']} p.{p['why']['page']}" if p["why"].get("source") == "inspection"
                        else "work order")} for p in sched["placed"]],
    "backlog": [{"id": b["id"], "bridge": b["id"] and next((t["allowed_zones"][0] for t in board["tasks"]
                                                            if t["id"] == b["id"]), None),
                 "label": b["label"], "category": b["category"], "priority": b["priority"]}
                for b in sched["backlog"]],
    "incidents": incidents, "report": rep.get("traffic") or {}, "run": bundle.name, "week": board["week_start"],
    "live": {}, "key": "",
}
# --live live_traffic.json [--embed-key]: local-only map with TomTom speeds/incidents (TomTom data and the key stay
# off GitHub; map_live*.html is gitignored)
args = sys.argv[4:]
if "--live" in args:
    live = json.loads(Path(args[args.index("--live") + 1]).read_text())
    data["live"] = {"flow": live["flow"], "incidents": live["incidents"], "fetched_at": live["fetched_at"]}
    if "--embed-key" in args:
        sys.path.insert(0, str(Path(__file__).parent))
        from live_traffic import key
        data["key"] = key()

HTML = r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BridgeOps traffic map</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
 :root{--ink:#1d2433;--mute:#5b6475;--line:#e3e6ec;--bg:#f7f8fa;--red:#c8372d;--amber:#d98c1f;--blue:#2f6fd6;--violet:#7a3fc0}
 *{box-sizing:border-box} body{margin:0;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--ink);display:flex;height:100vh}
 #side{width:390px;overflow:auto;border-right:1px solid var(--line);background:#fff;padding:16px 18px}
 #map{flex:1}
 h1{font-size:17px;margin:0 0 2px} .sub{color:var(--mute);font-size:12.5px;margin-bottom:12px}
 .days{display:flex;gap:6px;margin:10px 0} .days button{flex:1;padding:7px 0;border:1px solid var(--line);background:var(--bg);border-radius:8px;cursor:pointer;font:inherit;font-size:12.5px;line-height:1.2}
 .days button.on{background:var(--ink);color:#fff;border-color:var(--ink)} .days button.hol{border-color:var(--red);color:var(--red)} .days button.hol.on{background:var(--red);color:#fff}
 .banner{padding:8px 10px;border-radius:8px;background:#fdecea;color:#8a1f17;margin:8px 0;font-size:13px}
 .bar{height:8px;background:var(--bg);border-radius:4px;overflow:hidden;margin:3px 0 9px} .bar i{display:block;height:100%;background:var(--blue)}
 .bar i.over{background:var(--red)} .k{display:flex;justify-content:space-between;font-size:12.5px;color:var(--mute)}
 h2{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--mute);margin:16px 0 6px}
 .c{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:6px 0;cursor:pointer} .c:hover{border-color:var(--blue)}
 .c b{font-weight:600} .c .m{color:var(--mute);font-size:12.5px} .tag{display:inline-block;font-size:11px;padding:1px 6px;border-radius:9px;background:var(--bg);margin-right:4px}
 .tag.em{background:#fdecea;color:#8a1f17} .legend{font-size:12px;color:var(--mute)} .legend span{display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 4px 0 10px;vertical-align:-1px}
 input{width:100%;padding:6px 8px;border:1px solid var(--line);border-radius:6px;font:inherit;font-size:12.5px}
 .note{font-size:12px;color:var(--mute)}
</style></head><body>
<div id="side">
 <h1>Bridge closures &amp; detours</h1>
 <div class="sub" id="sub"></div>
 <div class="days" id="days"></div>
 <div id="banner"></div>
 <h2>Delay added by closures (vehicle-hours)</h2><div id="budget"></div>
 <div class="legend"><span style="background:var(--red)"></span>closed today<span style="background:var(--amber)"></span>closed another day<span style="background:#9aa3b2"></span>backlog</div>
 <div class="legend" style="margin-top:4px"><span style="background:var(--blue);border-radius:0;height:3px"></span>route through the bridge<span style="background:var(--violet);border-radius:0;height:3px"></span>alternate route (detour)</div>
 <h2>Live incidents</h2><div id="inc"></div>
 <h2 id="ch">Closures</h2><div id="list"></div>
 <h2>Live traffic (optional)</h2>
 <input id="key" placeholder="TomTom API key: adds a live traffic-flow layer">
 <p class="note">Base map: OpenStreetMap (live tiles). Detours: OSRM routing on OpenStreetMap roads, else the NBI item 19 detour length. Delay = ADT × day factor × diverted share × extra km ÷ 40 km/h. Work orders, reports and crews are SIMULATED; bridges, traffic counts and locations are real (NBI 2025).</p>
</div>
<div id="map"></div>
<script>
const D = __DATA__;
const map = L.map('map', {preferCanvas: true});
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'}).addTo(map);
let live = null;
if (D.key) { document.getElementById('key').value = D.key; setTimeout(() => document.getElementById('key').dispatchEvent(new Event('change')), 0); }
document.getElementById('key').addEventListener('change', e => {
  if (live) { map.removeLayer(live); live = null; }
  const k = e.target.value.trim();
  if (k) live = L.tileLayer('https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=' + encodeURIComponent(k), {opacity: .75, maxZoom: 19}).addTo(map);
});
const B = D.bridges, layer = L.layerGroup().addTo(map);
const byBridge = {};
D.placed.forEach(p => (byBridge[p.bridge] = byBridge[p.bridge] || []).push(p));
const backlogBridges = new Set(D.backlog.map(b => b.bridge));
const fmt = n => Math.round(n).toLocaleString();
const pts = Object.values(B).map(b => [b.lat, b.lon]);
map.fitBounds(pts, {padding: [30, 30]});
let day = D.days.findIndex(d => !d.moratorium); if (day < 0) day = 0;

const sub = document.getElementById('sub');
sub.textContent = (D.live.fetched_at ? `Live TomTom data ${D.live.fetched_at.replace('T', ' ').slice(0, 16)} UTC · ` : '') + `Week of ${D.week} · run ${D.run} · ${D.placed.length} jobs signed · ${D.report.delay_vh_week ? fmt(D.report.delay_vh_week) : 0} vehicle-hours of detour delay this week`;
const dayBox = document.getElementById('days');
D.days.forEach((d, i) => {
  const b = document.createElement('button');
  b.innerHTML = `${d.weekday}<br><small>${d.date.slice(5)}</small>`;
  if (d.moratorium) b.classList.add('hol');
  b.onclick = () => { day = i; draw(); };
  dayBox.appendChild(b);
});

function closedOn(i) {
  const out = {};
  D.placed.forEach(p => { if (p.days[0] <= i && i <= p.days[1]) (out[p.bridge] = out[p.bridge] || []).push(p); });
  return out;
}
function delay(z, i) { const b = B[z]; return b ? b.delay_vh * D.days[i].factor : 0; }

function draw() {
  [...dayBox.children].forEach((b, i) => b.classList.toggle('on', i === day));
  const d = D.days[day];
  document.getElementById('banner').innerHTML = d.moratorium
    ? `<div class="banner"><b>No lane closures:</b> ${d.holiday ? d.holiday : 'holiday travel day before ' + d.travel_day_before}. Work that would have used this day was moved or escalated.</div>` : '';
  const closed = closedOn(day);
  // budget bars
  const tot = {};
  Object.keys(closed).forEach(z => { const ds = (B[z] || {}).district; if (ds) tot[ds] = (tot[ds] || 0) + delay(z, day); });
  document.getElementById('budget').innerHTML = Object.entries(D.budget).map(([ds, cap]) => {
    const v = tot[ds] || 0, pct = Math.min(100, 100 * v / cap);
    return `<div class="k"><span>${ds === 'D6' ? 'District 6 (Greater Boston)' : 'District 1 (Western MA)'}</span><span>${fmt(v)} / ${fmt(cap)}</span></div><div class="bar"><i class="${v > cap ? 'over' : ''}" style="width:${pct}%"></i></div>`;
  }).join('');
  // incidents
  const incs = D.incidents.filter(x => (x.days || []).includes(day));
  const hits = D.incidents.filter(x => (x.affects || []).length), rest = D.incidents.length - hits.length;
  document.getElementById('inc').innerHTML = D.incidents.length ? hits.map(x =>
    `<div class="c" data-lat="${x.lat}" data-lon="${x.lon}"><b>${x.id}</b>${x.source ? ' · ' + x.source : ''} · ${(x.days || []).map(i => D.days[i].weekday).join(', ')}<div class="m">${x.note || ''}</div><div class="m">blocks detours of <b>${x.affects.join(', ')}</b>; bumped ${(x.bumped || []).map(b => b.task).join(', ') || 'nothing'}</div></div>`).join('')
    + (rest ? `<div class="note">+ ${rest} more reported closures/roadworks that touch no closure's detour (black lines on the map).</div>` : '')
    : '<div class="note">None reported this week.</div>';
  // map
  layer.clearLayers();
  Object.entries(B).forEach(([z, b]) => {
    const today = closed[z], other = byBridge[z];
    const color = today ? '#c8372d' : other ? '#d98c1f' : backlogBridges.has(z) ? '#9aa3b2' : '#c9ced8';
    const em = (today || other || []).some(p => p.category === 'Emergency');
    const m = L.circleMarker([b.lat, b.lon], {radius: today ? 8 : 5, color: em ? '#5a0d08' : color, weight: em ? 2.5 : 1, fillColor: color, fillOpacity: .9});
    const jobs = (other || []).map(p => `<li>${p.label.split(' - ')[0]} <small>(${p.crew}, ${p.days[0] === p.days[1] ? D.days[p.days[0]].weekday : D.days[p.days[0]].weekday + '–' + D.days[p.days[1]].weekday}; ${p.src})</small></li>`).join('');
    const r = b.route || {};
    m.bindPopup(`<b>${z}</b> ${b.carries} over ${b.over}<br>ADT ${fmt(b.adt)} · ${b.lanes} lanes · ${b.truck_pct}% trucks<br>
      Detour: +${b.extra_km} km${r.extra_min != null ? ', +' + r.extra_min + ' min' : ''} <small>(${b.extra_src === 'osrm' ? 'OSRM route' : 'NBI detour length'})</small><br>
      ${D.live.flow && D.live.flow[z] && D.live.flow[z].ratio != null ? `Live now: ${D.live.flow[z].current_kmh} km/h vs ${D.live.flow[z].free_kmh} free-flow (${Math.round(100 * D.live.flow[z].ratio)}%)${D.live.flow[z].closed_now ? ' · <b>road closed now</b>' : ''}<br>` : ''}
      Delay if closed: ${fmt(b.delay_vh * D.days[day].factor)} vehicle-hours/day · ${b.work_window}${jobs ? '<ul style="padding-left:16px;margin:6px 0 0">' + jobs + '</ul>' : '<br><i>nothing scheduled this week</i>'}`);
    m.addTo(layer);
    if (today) {
      if (r.direct_path) L.polyline(r.direct_path, {color: '#2f6fd6', weight: 4, opacity: .7}).addTo(layer);
      if (r.detour_path) L.polyline(r.detour_path, {color: '#7a3fc0', weight: 4, dashArray: '7 6'}).addTo(layer);
    }
  });
  incs.forEach(x => {
    const pop = `<b>${x.id}</b> ${x.source ? '(' + x.source + ')' : ''}: ${x.note}<br>blocks detours of ${(x.affects || []).join(', ') || 'none'}`;
    if (x.path && x.path.length > 1) L.polyline(x.path, {color: '#111', weight: 7, opacity: .8}).addTo(layer).bindPopup(pop);
    L.circle([x.lat, x.lon], {radius: x.radius_m || 150, color: '#000', weight: 2, fillColor: '#f5c400', fillOpacity: .5}).addTo(layer).bindPopup(pop);
  });
  (D.live.incidents || []).forEach(x => {
    if (x.blocking && (x.active_week_days || []).length) return;  // already drawn as a reported incident
    if (x.path.length > 1) L.polyline(x.path, {color: x.category === 'jam' ? '#e0592a' : '#111', weight: 3, opacity: .55})
      .addTo(layer).bindPopup(`<b>TomTom ${x.category}</b>: ${x.description}<br>${x.from || ''} → ${x.to || ''}<br>now; ends ${x.end || 'open-ended'}`);
  });
  // list
  const rows = Object.entries(closed).sort((a, b) => delay(b[0], day) - delay(a[0], day));
  document.getElementById('ch').textContent = `Closures on ${d.weekday} ${d.date.slice(5)} (${rows.length})`;
  document.getElementById('list').innerHTML = rows.map(([z, ps]) => {
    const b = B[z] || {}, r = b.route || {};
    return `<div class="c" data-lat="${b.lat}" data-lon="${b.lon}"><b>${z}</b> <span class="m">${b.carries || ''}</span><br>
      ${ps.map(p => `<span class="tag ${p.category === 'Emergency' ? 'em' : ''}">${p.category}</span>${p.label.split(' - ')[0]}`).join('<br>')}
      <div class="m">${ps[0].crew} · detour +${b.extra_km} km${r.extra_min != null ? ' / +' + r.extra_min + ' min' : ''} · ${fmt(delay(z, day))} vh · ${b.work_window}</div></div>`;
  }).join('') || '<div class="note">No closures this day.</div>';
  document.querySelectorAll('.c[data-lat]').forEach(el => el.onclick = () => map.setView([+el.dataset.lat, +el.dataset.lon], 15));
}
draw();
</script></body></html>"""
out.write_text(HTML.replace("__DATA__", json.dumps(data, separators=(",", ":"))))
print("wrote", out)
