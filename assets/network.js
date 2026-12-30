// Drawing and interaction for the congestion interdiction demo.
// Uses window.NetCore (assets/netcore.js) for all the math.
// Two modes, set on the figure: data-mode="play" (home page game) and
// data-mode="guided" (the step-by-step explainer page).
(function () {
  const N = window.NetCore;
  const fig = document.querySelector("figure.map[data-mode]");
  if (!N || !fig) return;
  const MODE = fig.dataset.mode;
  const canvas = fig.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const $ = (id) => document.getElementById(id);
  const els = {
    total: $("net-cost"), delta: $("net-delta"), left: $("net-left"), msg: $("net-msg"),
    reset: $("net-reset"), busiest: $("net-busiest"), drivers: $("net-drivers"),
  };

  const css = getComputedStyle(document.documentElement);
  const v = (name, fb) => css.getPropertyValue(name).trim() || fb;
  const C = { ink: v("--ink", "#18202E"), line: v("--line", "#CDD4CD"), cut: v("--cut", "#C42B3B"), muted: v("--muted", "#5A6474"), paper: "#FBFCFA" };
  const DRIVER = ["#12807D", "#4457B8", "#C2860E", "#8B4AA0", "#3F8A3A", "#2C7BB6", "#B0576A", "#6B6F1E"];
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const BUDGET = 3, TRIP_MS = 3200, NONE = new Set();

  // ---------- state ----------------------------------------------------
  const st = {
    K: 6, blocked: new Set(), paths: [], highlight: -1,
    dots: "none", tripStart: 0, ghost: null, interactive: MODE === "play",
    hover: -1, baseTotal: 0, hintUntil: 0,
  };
  const baseCache = {};
  const baseFor = (K) => (baseCache[K] = baseCache[K] || N.solve(NONE, K));
  let bestCache = null, bestRunning = false, bestWaiters = [];

  // cancellable sleeps for narrated animations
  let runId = 0;
  const sleep = (ms, id) => new Promise((r) => setTimeout(() => r(id === runId), reduceMotion ? 0 : ms));

  // ---------- readouts -------------------------------------------------
  const fmt = (x) => Math.round(x).toLocaleString();
  const say = (t) => { if (els.msg) els.msg.textContent = t; };
  function readout() {
    const times = N.driverTimes(st.paths, st.blocked);
    const tot = times.reduce((a, b) => a + b, 0);
    if (els.total) els.total.textContent = fmt(tot);
    if (els.delta) {
      const d = (tot / st.baseTotal - 1) * 100;
      els.delta.textContent = st.blocked.size && Math.abs(d) >= 0.5 ? `${d > 0 ? "+" : ""}${d.toFixed(0)}%` : "";
    }
    if (els.left) els.left.textContent = BUDGET - st.blocked.size;
    if (els.drivers) {
      els.drivers.innerHTML = times.map((t, k) =>
        `<span class="chip${k === st.highlight ? " active" : ""}"><i style="background:${DRIVER[k]}"></i>Driver ${k + 1} <b>${fmt(t)} min</b></span>`).join("");
    }
    return tot;
  }
  const currentTotal = () => N.total(st.paths, st.blocked);

  function startTrip() { st.dots = reduceMotion ? "none" : "trip"; st.tripStart = performance.now(); }

  // ---------- drawing --------------------------------------------------
  let W = 0, H = 0;
  const P = (k) => ({ x: N.nodes[k].x * W, y: N.nodes[k].y * H });

  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seg(i, off) {
    const e = N.edges[i], a = P(e.u), b = P(e.v);
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L;
    return [a.x + nx * off, a.y + ny * off, b.x + nx * off, b.y + ny * off];
  }
  function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

  function draw(now) {
    if (!W) return;
    const sc = Math.max(0.75, Math.min(1.15, W / 640));
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = "round";

    // empty roads
    ctx.setLineDash([]); ctx.strokeStyle = C.line; ctx.lineWidth = 2 * sc;
    N.edges.forEach((_, i) => line(...seg(i, 0)));

    // blocked roads
    st.blocked.forEach((i) => {
      ctx.setLineDash([7 * sc, 5 * sc]); ctx.strokeStyle = C.cut; ctx.lineWidth = 3 * sc;
      line(...seg(i, 0)); ctx.setLineDash([]);
    });

    // each driver's route, side by side on shared roads (a wider bundle = more congestion)
    const users = N.edges.map(() => []);
    st.paths.forEach((p, k) => p && p.forEach((ei) => users[ei].push(k)));
    const gap = 3.6 * sc;
    users.forEach((ks, i) => {
      ks.forEach((k, j) => {
        const off = (j - (ks.length - 1) / 2) * gap;
        const dim = st.highlight >= 0 && k !== st.highlight;
        ctx.globalAlpha = dim ? 0.28 : 1;
        ctx.strokeStyle = DRIVER[k]; ctx.lineWidth = (k === st.highlight ? 3.6 : 2.6) * sc;
        line(...seg(i, off));
      });
    });
    ctx.globalAlpha = 1;

    // best attack (dotted), drawn over the routes so it stays visible
    if (st.ghost) {
      ctx.setLineDash([1, 7 * sc]); ctx.strokeStyle = C.cut; ctx.lineWidth = 5 * sc;
      st.ghost.forEach((i) => line(...seg(i, 0)));
      ctx.setLineDash([]);
    }

    // block markers on top
    st.blocked.forEach((i) => {
      const [x1, y1, x2, y2] = seg(i, 0), mx = (x1 + x2) / 2, my = (y1 + y2) / 2, s = 5.5 * sc;
      ctx.fillStyle = C.paper; ctx.beginPath(); ctx.arc(mx, my, s + 4, 0, 7); ctx.fill();
      ctx.strokeStyle = C.cut; ctx.lineWidth = 2.4 * sc;
      line(mx - s, my - s, mx + s, my + s); line(mx + s, my - s, mx - s, my + s);
    });

    // hover highlight
    if (st.hover >= 0 && st.interactive) {
      ctx.strokeStyle = st.blocked.has(st.hover) ? C.cut : C.ink; ctx.globalAlpha = 0.25; ctx.lineWidth = 12 * sc;
      line(...seg(st.hover, 0)); ctx.globalAlpha = 1;
    }

    // first-visit hint: pulse the busiest road
    if (st.hintUntil && now < st.hintUntil && !st.blocked.size) {
      const i = busiestEdge(); if (i >= 0) {
        const [x1, y1, x2, y2] = seg(i, 0), ph = (now % 1400) / 1400;
        ctx.strokeStyle = C.cut; ctx.globalAlpha = 0.55 * (1 - ph); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc((x1 + x2) / 2, (y1 + y2) / 2, 8 + 20 * ph, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      }
    }

    // intersections
    N.nodes.forEach((_, k) => {
      if (k === N.S || k === N.T) return;
      const p = P(k);
      ctx.fillStyle = C.paper; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.4 * sc, 0, 7); ctx.fill(); ctx.stroke();
    });

    drawDots(now, sc);

    // s and t
    [N.S, N.T].forEach((k) => {
      const p = P(k);
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(p.x, p.y, 11 * sc, 0, 7); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `italic 600 ${15 * sc}px "Source Serif 4", Georgia, serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(k === N.S ? "s" : "t", p.x, p.y - 1);
    });

    if (st.hover >= 0) drawTooltip(st.hover, sc);
  }

  function drawDots(now, sc) {
    if (st.dots === "none" || !st.paths.length) return;
    const s = P(N.S);
    if (st.dots === "atS") {
      st.paths.forEach((_, k) => {
        const a = (k / st.paths.length) * Math.PI * 2;
        dot(s.x + Math.cos(a) * 20 * sc, s.y + Math.sin(a) * 20 * sc, DRIVER[k], sc);
      });
      return;
    }
    // one trip each, from s to t; faster drivers arrive first
    const times = N.driverTimes(st.paths, st.blocked);
    const load = N.loadsOf(st.paths);
    const tau = ((now - st.tripStart) / TRIP_MS) * Math.max(...times);
    let allDone = true;
    st.paths.forEach((path, k) => {
      let node = N.S, t = tau;
      for (const ei of path) {
        const e = N.edges[ei], to = e.u === node ? e.v : e.u, d = N.timeOn(ei, load[ei], st.blocked);
        if (t <= d) { const a = P(node), b = P(to), f = t / d; dot(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, DRIVER[k], sc); allDone = false; return; }
        t -= d; node = to;
      }
    });
    if (allDone) st.dots = "none";
  }
  function dot(x, y, color, sc) {
    ctx.fillStyle = color; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 5 * sc, 0, 7); ctx.fill(); ctx.stroke();
  }

  function drawTooltip(i, sc) {
    const load = N.loadsOf(st.paths)[i];
    const each = N.timeOn(i, Math.max(load, 1), st.blocked);
    let text = load ? `${load} driver${load > 1 ? "s" : ""}, ${each.toFixed(1)} min each` : `Empty road, ${each.toFixed(1)} min for one driver`;
    if (st.blocked.has(i)) text = "Blocked (4× slower). " + text;
    const [x1, y1, x2, y2] = seg(i, 0);
    ctx.font = `500 ${12.5 * sc}px "Bricolage Grotesque", sans-serif`;
    const w = ctx.measureText(text).width + 16, h = 24 * sc;
    let x = (x1 + x2) / 2 - w / 2, y = Math.min(y1, y2) - h - 10;
    x = Math.max(4, Math.min(W - w - 4, x)); if (y < 4) y = Math.max(y1, y2) + 10;
    ctx.fillStyle = C.ink; ctx.globalAlpha = 0.92;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 6) : ctx.rect(x, y, w, h); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(text, x + 8, y + h / 2);
  }

  function loop(now) { draw(now); requestAnimationFrame(loop); }

  // ---------- model actions --------------------------------------------
  function busiestEdge() {
    const load = N.loadsOf(st.paths); let b = -1, bv = 0;
    load.forEach((l, i) => { if (!st.blocked.has(i) && l * N.edges[i].len > bv) { bv = l * N.edges[i].len; b = i; } });
    return b;
  }

  // Re-route after a change, narrating each driver's switch.
  async function reroute(intro) {
    const id = ++runId;
    st.highlight = -1; readout();
    if (intro) { say(intro); if (!(await sleep(1100, id))) return false; }
    const br = N.bestResponse(st.paths, st.blocked);
    if (!br.moves.length) say("No driver can save time by switching, so nobody moves.");
    for (const m of br.moves) {
      st.paths = m.snapshot; st.highlight = m.k; readout();
      say(`Driver ${m.k + 1} switches to a faster route: ${fmt(m.before)} min down to ${fmt(m.after)} min.`);
      if (!(await sleep(1400, id))) return false;
    }
    st.paths = br.paths; st.highlight = -1; readout();
    say("Nobody can do better by switching alone. That's a Nash equilibrium.");
    startTrip();
    return true;
  }

  function withBest(cb) {
    if (bestCache) return cb(bestCache);
    bestWaiters.push(cb);
    if (bestRunning) return;
    bestRunning = true;
    N.bestAttack(6, BUDGET, (b) => { bestCache = b; bestRunning = false; bestWaiters.splice(0).forEach((f) => f(b)); });
  }

  function verdict(b) {
    const yours = (currentTotal() / st.baseTotal - 1) * 100, opt = (b.total / b.base - 1) * 100;
    if (yours > opt + 0.5) return `Your attack: +${yours.toFixed(0)}%, slightly more than the +${opt.toFixed(0)}% my search found. The drivers happened to settle into a different equilibrium than the one the search assumed. Which equilibrium happens matters, so in my research I plan for the one that's worst for the attacker.`;
    if (yours >= opt - 0.5) return `You found the best attack: +${opt.toFixed(0)}% total travel time. Out of ${b.checked.toLocaleString()} possible attacks.`;
    return `Best possible with 3 blocks: +${opt.toFixed(0)}% (dotted roads). Yours: +${yours.toFixed(0)}%. Checked ${b.checked.toLocaleString()} possible attacks.`;
  }

  async function toggle(i) {
    if (i < 0 || !st.interactive) return;
    st.hintUntil = 0;
    if (st.blocked.has(i)) { st.blocked.delete(i); st.ghost = null; }
    else if (st.blocked.size < BUDGET) st.blocked.add(i);
    else { say("No blocks left. Click a blocked road to undo it."); return; }
    const ok = await reroute(st.blocked.has(i) ? "Road blocked. Drivers on it are now much slower, so some will look for another route." : "Road reopened. Drivers will look for faster routes again.");
    if (!ok) return;
    if (st.blocked.size === BUDGET) {
      if (MODE === "play") {
        say("All three blocks used. Checking every possible attack…");
        withBest((b) => { if (st.blocked.size === BUDGET) { st.ghost = b.set.filter((e) => !st.blocked.has(e)); say(verdict(b)); } });
      } else say("All three blocks used. Go to the next step to see how your attack compares.");
    }
  }

  // ---------- pointer --------------------------------------------------
  function nearestEdge(x, y) {
    let best = -1, bd = 14;
    N.edges.forEach((e, i) => {
      const a = P(e.u), b = P(e.v), dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
      let f = ((x - a.x) * dx + (y - a.y) * dy) / L; f = Math.max(0.08, Math.min(0.92, f));
      const d = Math.hypot(a.x + f * dx - x, a.y + f * dy - y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  const local = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  canvas.addEventListener("mousemove", (ev) => { const h = nearestEdge(...local(ev)); st.hover = h; canvas.style.cursor = h >= 0 && st.interactive ? "pointer" : "default"; });
  canvas.addEventListener("mouseleave", () => { st.hover = -1; });
  canvas.addEventListener("click", (ev) => toggle(nearestEdge(...local(ev))));

  // ---------- play mode (home page) ------------------------------------
  function resetPlay() {
    runId++;
    st.K = 6; st.blocked = new Set(); st.ghost = null; st.highlight = -1;
    const base = baseFor(6); st.paths = base.paths.map((p) => p.slice()); st.baseTotal = base.total;
    readout(); say("Click any road to block it, and watch the drivers re-route.");
    startTrip();
  }
  if (els.reset) els.reset.addEventListener("click", () => (MODE === "play" ? resetPlay() : clearBlocks()));
  if (els.busiest) els.busiest.addEventListener("click", () => toggle(busiestEdge()));

  // ---------- guided mode (explainer page) -----------------------------
  const root = fig.closest(".explainer") || document;
  const steps = [...root.querySelectorAll(".step[data-step]")];
  const countEl = root.querySelector("#step-count");
  let step = 1;

  function setInteractive(on) { st.interactive = on; fig.classList.toggle("is-interactive", on); }
  function equilibriumFor(blocked, K) { return N.bestResponse(N.solve(blocked, K).paths, blocked).paths; }
  // keep the drivers where they are if they are already in equilibrium (so numbers don't jump between steps)
  function keepOrSolve() { if (!(st.paths.length === 6 && N.isEquilibrium(st.paths, st.blocked))) st.paths = equilibriumFor(st.blocked, 6); }
  function clearBlocks() { runId++; st.blocked = new Set(); st.ghost = null; st.paths = baseFor(6).paths.map((p) => p.slice()); readout(); say("Blocks cleared. Click a road to block it."); startTrip(); }

  async function enter(n) {
    runId++; const id = runId;
    step = Math.max(1, Math.min(steps.length, n));
    steps.forEach((s) => (s.hidden = +s.dataset.step !== step));
    if (countEl) countEl.textContent = `Step ${step} of ${steps.length}`;
    root.querySelectorAll("[data-go=prev]").forEach((b) => (b.disabled = step === 1));
    root.querySelectorAll("[data-go=next]").forEach((b) => (b.hidden = step === steps.length));
    fig.dataset.step = step;
    st.highlight = -1; st.ghost = null; setInteractive(false);
    if (step !== 6 && st.K !== 6) { st.K = 6; st.paths = equilibriumFor(st.blocked, 6); }
    st.baseTotal = baseFor(st.K).total;

    if (step === 1) {
      st.blocked = new Set(); st.K = 6; st.baseTotal = baseFor(6).total;
      st.paths = N.naiveStart(NONE, 6); st.dots = "atS"; readout();
      say("Six drivers wait at s.");
      if (!(await sleep(1200, id))) return;
      say("Each one takes the route that looks fastest on an empty map. They all pick the same route, and it jams.");
      startTrip();
    } else if (step === 2) {
      st.blocked = new Set(); st.paths = N.naiveStart(NONE, 6); readout();
      say("Starting from the jam. Each driver checks whether another route is faster for them.");
      if (!(await sleep(1500, id))) return;
      await reroute(null);
    } else if (step === 3) {
      keepOrSolve(); readout(); setInteractive(true); startTrip();
      say(st.blocked.size ? `You have ${BUDGET - st.blocked.size} block${BUDGET - st.blocked.size === 1 ? "" : "s"} left. Click a blocked road to undo it.` : "Click a road to block it. You have three blocks.");
    } else if (step === 4) {
      keepOrSolve(); readout();
      say("Trying every possible attack…");
      withBest((b) => {
        if (step !== 4) return;
        st.ghost = b.set.filter((e) => !st.blocked.has(e));
        const c = root.querySelector("#combo-count"); if (c) c.textContent = b.checked.toLocaleString();
        say(st.blocked.size ? verdict(b) : `You didn't block anything yet. The best 3 blocks (dotted) add +${((b.total / b.base - 1) * 100).toFixed(0)}% total travel time.`);
      });
    } else if (step === 5) {
      const blocked = st.blocked.size ? st.blocked : NONE;
      const eqs = N.equilibria(blocked, 6);
      st._eqs = eqs; st.paths = eqs[0].paths; readout(); startTrip();
      if (eqs.length > 1) say(`${eqs.length} different equilibria, from ${fmt(eqs[0].total)} to ${fmt(eqs[eqs.length - 1].total)} min total. Showing the lowest: the worst case for the attacker.`);
      else say("With these blocks the equilibrium happens to be unique. In general it isn't.");
    } else if (step === 6) {
      showDemand(st.K || 6);
    } else {
      keepOrSolve(); readout(); startTrip();
      say("");
    }
  }

  function showEq(which) {
    const eqs = st._eqs || []; if (!eqs.length) return;
    const e = which === "high" ? eqs[eqs.length - 1] : eqs[0];
    st.paths = e.paths.map((p) => p.slice()); readout(); startTrip();
    say(which === "high"
      ? `Highest total: ${fmt(e.total)} min. The best case for the attacker, so I don't count on it.`
      : `Lowest total: ${fmt(e.total)} min. The worst case for the attacker, so this is what I plan for.`);
  }

  function showDemand(K) {
    runId++;
    st.K = K; st.baseTotal = baseFor(K).total;
    st.paths = equilibriumFor(st.blocked, K); readout(); startTrip();
    root.querySelectorAll("[data-action^=k]").forEach((b) => b.classList.toggle("on", b.dataset.action === `k${K}`));
    const d = (currentTotal() / st.baseTotal - 1) * 100;
    say(st.blocked.size ? `With ${K} drivers, your blocks add ${d >= 0 ? "+" : ""}${d.toFixed(0)}% to total travel time.` : `${K} drivers. Go back to step 3 and block some roads to compare the damage.`);
  }

  root.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b || !root.contains(b)) return;
    if (b.dataset.go) {
      enter(step + (b.dataset.go === "next" ? 1 : -1));
      // on phones the map sits above the text: bring it back into view
      const r = fig.getBoundingClientRect();
      if (window.innerWidth < 900 && r.top < 0) fig.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
    else if (b.dataset.action === "replay") enter(step);
    else if (b.dataset.action === "clear") clearBlocks();
    else if (b.dataset.action === "eq-low") showEq("low");
    else if (b.dataset.action === "eq-high") showEq("high");
    else if (b.dataset.action && b.dataset.action[0] === "k") showDemand(+b.dataset.action.slice(1));
  });

  // ---------- start ------------------------------------------------------
  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(loop);
  if (MODE === "play") {
    resetPlay();
    st.hintUntil = reduceMotion ? 0 : performance.now() + 7000;
    // replay the trip when the demo scrolls into view
    if ("IntersectionObserver" in window) new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && startTrip()), { threshold: 0.5 }).observe(canvas);
  } else {
    enter(1);
  }
})();
