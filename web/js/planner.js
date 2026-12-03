// Smart shot planner. Pure functions, no DOM, so it is tested in Node.
//
// You give it the shots left to do, a start time, a finish-by time and a goal.
// It picks the set of shots that fits before the finish time (most shots first,
// then most footage, then least driving), puts them in the order the goal asks
// for, and returns a timeline with drive, setup and drilling time.
//
// Distances are straight lines between GPS points. Drive time multiplies the
// straight line by a road factor and divides by an average speed. When real
// road routing is added later, only driveMinutes() needs to change.

import { feetBetween, validLatLon } from './util.js';

export const GOALS = {
  far: 'Far shots first, end near the shop',
  drive: 'Least driving',
  long: 'Longest shots first',
  short: 'Most shots (short ones first)',
};

export const DEFAULTS = { setupMin: 25, drillFtPerHr: 140, mph: 25, roadFactor: 1.3, unknownDriveMin: 10, allowance: 10 };

const hasGps = (p) => !!p && validLatLon(p.lat, p.lon);
const pt = (p) => ({ lat: Number(p.lat), lon: Number(p.lon) });

export function driveMinutes(from, to, s = DEFAULTS) {
  if (!from || !to) return 0;
  if (!hasGps(from) || !hasGps(to)) return s.unknownDriveMin;
  const miles = feetBetween(pt(from), pt(to)) / 5280;
  return (miles * s.roadFactor / s.mph) * 60;
}

export const shotMinutes = (shot, s = DEFAULTS) => s.setupMin + (Number(shot.feet) || 0) / s.drillFtPerHr * 60;

export function orderShots(list, goal, origin, s = DEFAULTS) {
  const away = (x) => (origin && hasGps(origin) && hasGps(x) ? feetBetween(pt(origin), pt(x)) : 0);
  if (goal === 'far') return [...list].sort((a, b) => away(b) - away(a));
  if (goal === 'long') return [...list].sort((a, b) => (b.feet || 0) - (a.feet || 0));
  if (goal === 'short') return [...list].sort((a, b) => (a.feet || 0) - (b.feet || 0));
  // least driving: always go to the closest shot next
  const left = [...list], out = [];
  let cur = origin;
  while (left.length) {
    left.sort((a, b) => driveMinutes(cur, a, s) - driveMinutes(cur, b, s));
    cur = left.shift();
    out.push(cur);
  }
  return out;
}

export function simulate(order, { startMin, shop, s = DEFAULTS }) {
  let t = startMin, cur = shop || null, drive = 0;
  const steps = [];
  for (const shot of order) {
    if (cur) {
      const d = driveMinutes(cur, shot, s);
      steps.push({ kind: 'drive', at: t, min: d, to: shot, guessed: !hasGps(cur) || !hasGps(shot) });
      t += d; drive += d;
    }
    const m = shotMinutes(shot, s);
    steps.push({ kind: 'shot', at: t, min: m, shot });
    t += m; cur = shot;
  }
  if (shop && order.length) {
    const back = driveMinutes(cur, shop, s);
    steps.push({ kind: 'home', at: t, min: back, guessed: !hasGps(cur) || !hasGps(shop) });
    t += back; drive += back;
  }
  return { steps, end: t, drive };
}

/**
 * @param {object} args
 * @param {Array} args.shots      shots still to do ({id,name,feet,lat,lon,pipeSize})
 * @param {object|null} args.shop {lat, lon} or null when no shop is saved
 * @param {number} args.startMin  minutes after midnight
 * @param {number} args.finishMin minutes after midnight
 * @param {string} args.goal      one of GOALS
 */
export function planDay({ shots, shop, startMin, finishMin, goal = 'far', settings = {} }) {
  const s = { ...DEFAULTS, ...settings };
  const todo = shots.filter((x) => x.status !== 'done');
  const origin = shop && hasGps(shop) ? shop : null;
  let best = null;
  const consider = (pick) => {
    const order = orderShots(pick, goal, origin, s);
    const sim = simulate(order, { startMin, shop: origin, s });
    if (sim.end > finishMin) return;
    const feet = pick.reduce((a, x) => a + (Number(x.feet) || 0), 0);
    const score = pick.length * 1e7 + feet * 100 - sim.drive;
    if (!best || score > best.score) best = { pick: order, sim, feet, score };
  };
  if (todo.length <= 12) {
    for (let mask = 1; mask < 1 << todo.length; mask++) consider(todo.filter((_, i) => mask & (1 << i)));
  } else {
    // Too many to try every combination: add shots in goal order while they fit.
    const ordered = orderShots(todo, goal, origin, s), pick = [];
    for (const x of ordered) {
      const trial = [...pick, x];
      if (simulate(orderShots(trial, goal, origin, s), { startMin, shop: origin, s }).end <= finishMin) pick.push(x);
    }
    if (pick.length) consider(pick);
  }
  const chosen = best ? best.pick : [];
  const leftover = todo.filter((x) => !chosen.includes(x));
  return {
    ok: !!best,
    order: chosen,
    steps: best ? best.sim.steps : [],
    end: best ? best.sim.end : startMin,
    feet: best ? best.feet : 0,
    drive: best ? best.sim.drive : 0,
    leftover,
    todoCount: todo.length,
    missingGps: todo.filter((x) => !hasGps(x)),
    usedShop: !!origin,
  };
}

/** Pipe needed per size (feet + allowance per shot) versus what is on the truck. */
export function pipeCheck(shots, onTruckBySize, allowance = DEFAULTS.allowance) {
  const need = {};
  for (const x of shots) {
    const size = (x.pipeSize || 'No size set').trim() || 'No size set';
    need[size] = (need[size] || 0) + (Number(x.feet) || 0) + allowance;
  }
  return Object.entries(need).map(([size, feet]) => {
    const have = onTruckBySize[size] || 0;
    return { size, need: Math.round(feet), have: Math.round(have), short: Math.max(0, Math.round(feet - have)) };
  });
}

/**
 * What to load on the truck for a set of shots: pipe by size against what is already on the truck,
 * which reels at the shop would cover a shortage, and tools that are not on the truck.
 */
export function loadList(shots, gear, allowance = DEFAULTS.allowance) {
  const live = (gear || []).filter((g) => !g.archived);
  const onTruck = {};
  for (const g of live) if (g.type === 'pipe' && g.location === 'truck') onTruck[g.size || 'No size set'] = (onTruck[g.size || 'No size set'] || 0) + (Number(g.feet) || 0);
  const pipe = pipeCheck(shots, onTruck, allowance).map((row) => {
    if (!row.short) return { ...row, load: [] };
    const reels = live.filter((g) => g.type === 'pipe' && g.location !== 'truck' && (g.size || 'No size set') === row.size && Number(g.feet) > 0)
      .sort((a, b) => Number(b.feet) - Number(a.feet));
    const load = [];
    let need = row.short;
    for (const r of reels) { if (need <= 0) break; load.push({ name: r.name, feet: Number(r.feet), location: r.location }); need -= Number(r.feet); }
    return { ...row, load, stillShort: Math.max(0, Math.round(need)) };
  });
  const tools = live.filter((g) => g.type === 'tool' && g.location !== 'truck').map((g) => ({ name: g.name, location: g.location || 'shop' }));
  return { pipe, tools };
}
