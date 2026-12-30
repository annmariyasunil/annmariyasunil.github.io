// The corridor instance (Example 3.3 of the paper): all the math behind the demo.
// Two agents go from the depot s to the hub t. Three routes:
//   main crossing M, detour D1+D2 (through u), long way L1+L2 (through v).
// Delay of a corridor with j agents on it: l * (1 + j + j^2).
// Interdicting an arc adds a penalty to every agent that uses it (the arc stays open).
// The agents settle on a routing that minimizes Rosenthal's potential (here these
// are exactly the Nash equilibria). If several are tied, the model counts the one
// with the smallest total: the pessimistic value.
(function (root) {
  const ARCS = ["M", "D1", "D2", "L1", "L2"];
  const ELL = { M: 5, D1: 3, D2: 3, L1: 7, L2: 8 };
  const PENALTY = { M: 27, D1: 18, D2: 18, L1: 1, L2: 1 };
  const ROUTES = { M: ["M"], D: ["D1", "D2"], L: ["L1", "L2"] };
  const ROUTE_OF = { M: "M", D1: "D", D2: "D", L1: "L", L2: "L" };
  const PROFILES = [["M", "M"], ["M", "D"], ["M", "L"], ["D", "D"], ["D", "L"], ["L", "L"]];
  const EPS = 1e-9;

  const delay = (a, j) => ELL[a] * (1 + j + j * j);

  function loads(profile) {
    const f = { M: 0, D1: 0, D2: 0, L1: 0, L2: 0 };
    profile.forEach((r) => ROUTES[r].forEach((a) => f[a]++));
    return f;
  }
  // minutes one agent spends on one arc, penalty included
  const arcMinutes = (a, f, pen) => delay(a, f[a]) + (pen[a] || 0);
  function robotMinutes(profile, i, pen) {
    const f = loads(profile);
    return ROUTES[profile[i]].reduce((s, a) => s + arcMinutes(a, f, pen), 0);
  }
  const total = (profile, pen) => profile.reduce((s, _, i) => s + robotMinutes(profile, i, pen), 0);

  function potential(profile, pen) {
    const f = loads(profile);
    let s = 0;
    for (const a of ARCS) { for (let j = 1; j <= f[a]; j++) s += delay(a, j); s += (pen[a] || 0) * f[a]; }
    return s;
  }

  function isNash(profile, pen) {
    for (let i = 0; i < profile.length; i++) {
      const cur = robotMinutes(profile, i, pen);
      for (const r of Object.keys(ROUTES)) {
        const q = profile.slice(); q[i] = r;
        if (robotMinutes(q, i, pen) < cur - EPS) return false;
      }
    }
    return true;
  }

  // What the agents do under a penalty vector: the stable outcomes (sorted by total)
  // and the value the leader can count on (the smallest total among them).
  function settle(pen) {
    pen = pen || {};
    const pot = PROFILES.map((p) => potential(p, pen));
    const m = Math.min(...pot);
    const outcomes = PROFILES.filter((_, k) => Math.abs(pot[k] - m) < EPS)
      .map((p) => ({ profile: p, total: total(p, pen), minutes: p.map((_, i) => robotMinutes(p, i, pen)) }))
      .sort((a, b) => a.total - b.total);
    return { outcomes, value: outcomes[0].total };
  }

  // ---- uncertainty: the record of the last 10 interdictions ---------------
  const FULL = { ...PENALTY };
  const WEAK = { M: 25, D1: 16, D2: 16, L1: 1, L2: 1 };
  const FAIL = { M: 0, D1: 0, D2: 0, L1: 0, L2: 0 };
  const TYPES = [
    { key: "full", label: "Full penalty", count: 7, pen: FULL },
    { key: "weak", label: "Slightly lower penalty (2 minutes less)", count: 1, pen: WEAK },
    { key: "fail", label: "No penalty", count: 2, pen: FAIL },
  ];
  const SCEN = TYPES.flatMap((t) => Array.from({ length: t.count }, () => t));
  const NS = SCEN.length;
  const dist = SCEN.map((s) => SCEN.map((t) => ARCS.reduce((x, a) => x + Math.abs(s.pen[a] - t.pen[a]), 0)));
  let KBAR = 0, pairs = 0;
  for (let i = 0; i < NS; i++) for (let j = i + 1; j < NS; j++) { KBAR += dist[i][j]; pairs++; }
  KBAR /= pairs; // average distance between two scenarios

  // total minutes in each scenario if the leader interdicts `arc`
  const scenarioValues = (arc) => SCEN.map((s) => settle(arc ? { [arc]: s.pen[arc] } : {}).value);
  const valueByType = (arc) => Object.fromEntries(TYPES.map((t) => [t.key, settle(arc ? { [arc]: t.pen[arc] } : {}).value]));

  // Worst average over all distributions within Wasserstein distance rho * KBAR of the record.
  // Solved exactly: maximize the Lagrangian dual over its breakpoints, then build the
  // transport plan that attains it (sources tied at the optimal multiplier absorb the budget).
  function worstCase(vals, rho) {
    const eps = rho * KBAR, p0 = 1 / NS;
    const dual = (lam) => { let s = -lam * eps; for (let j = 0; j < NS; j++) { let m = Infinity; for (let w = 0; w < NS; w++) m = Math.min(m, vals[w] + lam * dist[w][j]); s += p0 * m; } return s; };
    const cands = [0];
    for (let j = 0; j < NS; j++) for (let a = 0; a < NS; a++) for (let b = 0; b < NS; b++) {
      const dd = dist[b][j] - dist[a][j]; if (dd > EPS && vals[a] > vals[b] + EPS) cands.push((vals[a] - vals[b]) / dd);
    }
    let lam = 0, best = -Infinity;
    for (const c of cands) { const v = dual(c); if (v > best + 1e-12) { best = v; lam = c; } }
    // primal: every source goes to its nearest best destination; tied sources move farther while budget lasts
    const mass = new Array(NS).fill(0); let used = 0; const tied = [];
    for (let j = 0; j < NS; j++) {
      let m = Infinity; for (let w = 0; w < NS; w++) m = Math.min(m, vals[w] + lam * dist[w][j]);
      const opts = []; for (let w = 0; w < NS; w++) if (Math.abs(vals[w] + lam * dist[w][j] - m) < 1e-7) opts.push(w);
      opts.sort((a, b) => dist[a][j] - dist[b][j]);
      const near = opts[0], far = opts[opts.length - 1];
      mass[near] += p0; used += p0 * dist[near][j];
      if (dist[far][j] > dist[near][j] + EPS) tied.push({ near, far, extra: dist[far][j] - dist[near][j] });
    }
    for (const t of tied) {
      const room = eps - used; if (room <= EPS) break;
      const move = Math.min(p0, room / t.extra);
      mass[t.near] -= move; mass[t.far] += move; used += move * t.extra;
    }
    const value = mass.reduce((s, m, w) => s + m * vals[w], 0);
    const chances = {}; TYPES.forEach((t) => (chances[t.key] = 0));
    SCEN.forEach((s, w) => (chances[s.key] += mass[w]));
    return { value, chances };
  }

  const api = { ARCS, ELL, PENALTY, ROUTES, ROUTE_OF, PROFILES, delay, loads, arcMinutes, robotMinutes, total, potential, isNash, settle, TYPES, SCEN, KBAR, dist, scenarioValues, valueByType, worstCase };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Corridor = api;
})(typeof window !== "undefined" ? window : globalThis);
