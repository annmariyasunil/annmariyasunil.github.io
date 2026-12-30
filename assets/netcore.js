// Network congestion interdiction: the math behind the demo.
// - A fixed road network from s to t (seeded, so everyone sees the same one).
// - K identical drivers (atomic followers). A road's travel time grows with
//   the number of drivers on it: time = length * (1 + BETA * (load - 1)).
// - An interdictor blocks roads: a blocked road is PENALTY times slower.
// - Drivers reach a pure Nash equilibrium by best-response dynamics, which
//   always stops in a congestion game (Rosenthal's potential decreases).
(function (root) {
  const BETA = 0.55, PENALTY = 4;

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- network ---------------------------------------------------------
  const COLS = 7, ROWS = 4;
  const nodes = [], edges = [];
  (function build() {
    const r = rng(20250825);
    const id = (c, rr) => 1 + c * ROWS + rr;
    nodes.push({ x: 0.035, y: 0.5 });
    for (let c = 0; c < COLS; c++) for (let rr = 0; rr < ROWS; rr++)
      nodes.push({
        x: 0.13 + (c / (COLS - 1)) * 0.74 + (r() - 0.5) * 0.06,
        y: 0.12 + (rr / (ROWS - 1)) * 0.76 + (r() - 0.5) * 0.09,
      });
    nodes.push({ x: 0.965, y: 0.5 });
    const T = nodes.length - 1;
    const add = (u, v) => edges.push({ u, v });
    for (let rr = 0; rr < ROWS; rr++) { add(0, id(0, rr)); add(id(COLS - 1, rr), T); }
    for (let c = 0; c < COLS; c++) for (let rr = 0; rr < ROWS; rr++) {
      if (c < COLS - 1) add(id(c, rr), id(c + 1, rr));
      if (rr < ROWS - 1 && r() < 0.62) add(id(c, rr), id(c, rr + 1));
      if (c < COLS - 1 && rr < ROWS - 1 && r() < 0.3) add(id(c, rr), id(c + 1, rr + 1));
      if (c < COLS - 1 && rr > 0 && r() < 0.22) add(id(c, rr), id(c + 1, rr - 1));
    }
    for (const e of edges) {
      const a = nodes[e.u], b = nodes[e.v];
      e.len = Math.hypot((a.x - b.x) * 1.6, a.y - b.y) * 10; // minutes for one driver alone
    }
  })();
  const S = 0, T = nodes.length - 1;
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.u].push([e.v, i]); adj[e.v].push([e.u, i]); });

  // ---- costs -----------------------------------------------------------
  const timeOn = (i, load, blocked) =>
    edges[i].len * (1 + BETA * (load - 1)) * (blocked.has(i) ? PENALTY : 1);

  function loadsOf(paths) {
    const load = new Array(edges.length).fill(0);
    paths.forEach((p) => p && p.forEach((ei) => load[ei]++));
    return load;
  }

  // Fastest route for a driver joining the current loads (cost of joining = time with load+1)
  function shortest(load, blocked) {
    const n = nodes.length, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
    dist[S] = 0;
    for (let it = 0; it < n; it++) {
      let u = -1, best = Infinity;
      for (let k = 0; k < n; k++) if (!done[k] && dist[k] < best) { best = dist[k]; u = k; }
      if (u < 0 || u === T) break;
      done[u] = true;
      for (const [v, ei] of adj[u]) {
        const d = dist[u] + timeOn(ei, load[ei] + 1, blocked);
        if (d < dist[v] - 1e-9) { dist[v] = d; prev[v] = ei; }
      }
    }
    const path = []; let x = T;
    while (x !== S) { const ei = prev[x]; path.push(ei); const e = edges[ei]; x = e.u === x ? e.v : e.u; }
    return { path: path.reverse(), cost: dist[T] };
  }

  function driverTimes(paths, blocked) {
    const load = loadsOf(paths);
    return paths.map((p) => p.reduce((s, ei) => s + timeOn(ei, load[ei], blocked), 0));
  }
  const total = (paths, blocked) => driverTimes(paths, blocked).reduce((a, b) => a + b, 0);

  // Drivers choose one at a time, each picking the fastest route given those before.
  function greedy(blocked, K, order) {
    order = order || [...Array(K).keys()];
    const paths = new Array(K), load = new Array(edges.length).fill(0), steps = [];
    for (const k of order) {
      const sp = shortest(load, blocked);
      paths[k] = sp.path; sp.path.forEach((ei) => load[ei]++);
      steps.push({ k, path: sp.path, time: sp.cost });
    }
    return { paths, steps };
  }

  // Best-response dynamics from a starting assignment. Records every switch.
  function bestResponse(start, blocked, order) {
    const paths = start.map((p) => p.slice());
    const K = paths.length;
    order = order || [...Array(K).keys()];
    const load = loadsOf(paths), moves = [];
    for (let round = 0; round < 100; round++) {
      let moved = false;
      for (const k of order) {
        paths[k].forEach((ei) => load[ei]--);
        let cur = 0; for (const ei of paths[k]) cur += timeOn(ei, load[ei] + 1, blocked);
        const alt = shortest(load, blocked);
        const switched = alt.cost < cur - 1e-6;
        if (switched) paths[k] = alt.path;
        paths[k].forEach((ei) => load[ei]++);
        if (switched) { moved = true; moves.push({ k, before: cur, after: alt.cost, snapshot: paths.map((p) => p.slice()) }); }
      }
      if (!moved) break;
    }
    return { paths, moves };
  }

  // Everyone looks at the empty map and takes the route that is fastest when nobody else is on it.
  function naiveStart(blocked, K) {
    const p = shortest(new Array(edges.length).fill(0), blocked).path; // load 0 → cost of joining = free-flow time
    return Array.from({ length: K }, () => p.slice());
  }

  function isEquilibrium(paths, blocked) {
    const load = loadsOf(paths);
    return paths.every((p) => {
      p.forEach((ei) => load[ei]--);
      let cur = 0; for (const ei of p) cur += timeOn(ei, load[ei] + 1, blocked);
      const alt = shortest(load, blocked);
      p.forEach((ei) => load[ei]++);
      return alt.cost >= cur - 1e-6;
    });
  }

  // Equilibrium reached from scratch (default driver order).
  function solve(blocked, K) {
    const g = greedy(blocked, K);
    const br = bestResponse(g.paths, blocked);
    return { paths: br.paths, total: total(br.paths, blocked), greedy: g, moves: br.moves };
  }

  // Look for different equilibria: start drivers on different (randomly perturbed)
  // routes and let best-response dynamics run. Seeded, so results are reproducible.
  function equilibria(blocked, K, tries = 200) {
    const r = rng(3), found = new Map();
    const lens = edges.map((e) => e.len);
    for (let t = 0; t < tries; t++) {
      const start = Array.from({ length: K }, () => {
        edges.forEach((e, i) => (e.len = lens[i] * (0.5 + r())));
        const p = shortest(new Array(edges.length).fill(0), blocked).path;
        edges.forEach((e, i) => (e.len = lens[i]));
        return p;
      });
      const br = bestResponse(start, blocked);
      const tot = total(br.paths, blocked), key = tot.toFixed(2);
      if (!found.has(key)) found.set(key, { paths: br.paths, total: tot });
    }
    return [...found.values()].sort((a, b) => a.total - b.total);
  }

  // Best set of `budget` blocks, checking every combination of roads drivers use
  // with no blocks or after any single block. Done in chunks so the page stays responsive.
  function bestAttack(K, budget, onDone, chunk = 150) {
    const none = new Set();
    const cand = new Set();
    const mark = (paths) => paths.forEach((p) => p.forEach((ei) => cand.add(ei)));
    const base = solve(none, K);
    mark(base.paths);
    const used = [...cand];
    used.forEach((i) => mark(solve(new Set([i]), K).paths));
    const list = [...cand], combos = [];
    const rec = (startIdx, acc) => {
      if (acc.length === budget) { combos.push(acc.slice()); return; }
      for (let i = startIdx; i < list.length; i++) { acc.push(list[i]); rec(i + 1, acc); acc.pop(); }
    };
    rec(0, []);
    let best = { set: [], total: -1 }, idx = 0;
    (function step() {
      const end = Math.min(idx + chunk, combos.length);
      for (; idx < end; idx++) {
        const s = solve(new Set(combos[idx]), K);
        if (s.total > best.total) best = { set: combos[idx], total: s.total };
      }
      if (idx < combos.length) setTimeout(step, 0);
      else onDone({ ...best, base: base.total, checked: combos.length });
    })();
  }

  const api = { nodes, edges, S, T, BETA, PENALTY, timeOn, loadsOf, shortest, driverTimes, total, greedy, bestResponse, naiveStart, isEquilibrium, solve, equilibria, bestAttack };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NetCore = api;
})(typeof window !== "undefined" ? window : globalThis);
