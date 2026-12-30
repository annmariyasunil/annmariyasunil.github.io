// Drawing and interaction for the corridor demo. All numbers come from
// window.Corridor (assets/corridor-core.js); nothing is hard-coded here except wording.
// A page uses it by containing <figure class="corridor" data-mode="play"> (home page)
// or data-mode="guided" inside a .explainer block (the step-by-step page).
(function () {
  const C = window.Corridor;
  const fig = document.querySelector("figure.corridor[data-mode]");
  if (!C || !fig) return;
  const MODE = fig.dataset.mode;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const ROBOT = ["#12807D", "#4457B8"];
  const MS_PER_MIN = 55;

  // ---- wording (edit freely) -------------------------------------------
  const TEXT = {
    none: "With no interdiction the agents split up: 15 minutes on the main crossing, 18 on the detour. Total travel time: 33 minutes.",
    hint: " Tap an arc to interdict it.",
    M: "The agents can settle in two ways, with a total of 60 or 84 minutes. We cannot choose which one happens, so we count 60. We do that only because we are pessimistic: we plan for the outcome that is worst for us.",
    D: "The detour now takes 36 minutes, one more than sharing the crossing (35), so both agents take the crossing: 70 minutes in total, the largest we can force. Splitting up would cost only 51 in total, but each agent looks only at its own time. Neither pays the penalty.",
    L: "Neither agent uses the long way, so interdicting it changes nothing: still 33 minutes.",
    weakD: "With a penalty 2 minutes lower, the detour takes 34 minutes, which still beats sharing the crossing (35). The agents stay split: 49 in total.",
    weakM: "With a penalty 2 minutes lower, the crossing takes 40 minutes alone. One agent still uses it and the other takes the detour: 58 in total.",
    fail: "No penalty this time, so nothing changes: 33 in total.",
    arcName: { M: "the main crossing", D1: "the first arc of the detour", D2: "the second arc of the detour", L1: "the first arc of the long way", L2: "the second arc of the long way" },
  };

  // ---- geometry ----------------------------------------------------------
  const P = { s: [46, 160], t: [434, 160], u: [240, 52], v: [240, 268] };
  const ENDS = { M: ["s", "t"], D1: ["s", "u"], D2: ["u", "t"], L1: ["s", "v"], L2: ["v", "t"] };
  const BADGE = { M: [240, 187], D1: [112, 92], D2: [368, 92], L1: [112, 228], L2: [368, 228] };
  const el = (name, attrs, parent, text) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  const h = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  function seg(a, off) {
    const [x1, y1] = P[ENDS[a][0]], [x2, y2] = P[ENDS[a][1]];
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    return [x1 + nx * off, y1 + ny * off, x2 + nx * off, y2 + ny * off];
  }

  // ---- build the figure ----------------------------------------------------
  fig.innerHTML = "";
  const svg = el("svg", { viewBox: "0 0 480 320", role: "group", "aria-label": "Three routes from the depot to the hub: the main crossing, a detour of two arcs and a long way of two arcs." }, fig);
  const defs = el("defs", {}, svg);
  const pat = el("pattern", { id: "slowed", width: 8, height: 8, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
  el("rect", { width: 8, height: 8, fill: "rgba(196,43,59,0.10)" }, pat);
  el("line", { x1: 0, y1: 0, x2: 0, y2: 8, stroke: "rgba(196,43,59,0.55)", "stroke-width": 2.4 }, pat);

  const gFloor = el("g", {}, svg), gRoutes = el("g", {}, svg), gNodes = el("g", {}, svg), gRobots = el("g", {}, svg), gBadge = el("g", {}, svg), gHit = el("g", {}, svg);
  const arcEls = {};
  C.ARCS.forEach((a) => {
    const [x1, y1, x2, y2] = seg(a, 0);
    el("line", { x1, y1, x2, y2, class: "lane-edge" }, gFloor);
    const lane = el("line", { x1, y1, x2, y2, class: "lane" }, gFloor);
    const slow = el("line", { x1, y1, x2, y2, class: "lane-slow", stroke: "url(#slowed)" }, gFloor);
    const hit = el("line", { x1, y1, x2, y2, class: "lane-hit", tabindex: 0, role: "button", "aria-label": "Interdict " + TEXT.arcName[a], "aria-pressed": "false" }, gHit);
    hit.addEventListener("click", () => choose(a));
    hit.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); choose(a); } });
    hit.addEventListener("mouseenter", () => lane.classList.add("hover"));
    hit.addEventListener("mouseleave", () => lane.classList.remove("hover"));
    arcEls[a] = { lane, slow, hit };
  });
  // junctions, depot and hub
  [["u"], ["v"]].forEach(([k]) => el("circle", { cx: P[k][0], cy: P[k][1], r: 6, class: "junction" }, gNodes));
  [["s", "Depot"], ["t", "Hub"]].forEach(([k, name]) => {
    el("circle", { cx: P[k][0], cy: P[k][1], r: 17, class: "terminal" }, gNodes);
    el("text", { x: P[k][0], y: P[k][1] + 36, class: "node-label" }, gNodes, name);
  });
  // route names with their minutes
  const label = (x, y, name, alone, shared) => {
    el("text", { x, y, class: "route-name" }, gNodes, name);
    el("text", { x, y: y + 16, class: "route-sub" }, gNodes, `${alone} min alone, ${shared} each if shared`);
  };
  const alone = (r) => C.ROUTES[r].reduce((s, a) => s + C.delay(a, 1), 0), shared = (r) => C.ROUTES[r].reduce((s, a) => s + C.delay(a, 2), 0);
  label(240, 16, "Detour", alone("D"), shared("D"));
  label(240, 126, "Main crossing", alone("M"), shared("M"));
  label(240, 298, "Long way", alone("L"), shared("L"));

  const robots = ROBOT.map((c, i) => {
    const g = el("g", { class: "robot" }, gRobots);
    el("circle", { r: 9.5, fill: c }, g);
    el("text", { y: 0.5, class: "robot-num" }, g, String(i + 1));
    return g;
  });
  const badge = el("g", { class: "badge", visibility: "hidden" }, gBadge);
  const badgeRect = el("rect", { height: 20, rx: 10 }, badge), badgeText = el("text", { y: 14 }, badge);

  const readout = h("div", "c-readout", fig);
  const chipEls = ROBOT.map((c, i) => { const s = h("span", "chip", readout); const dot = h("i", "", s); dot.style.background = c; s.append(`Agent ${i + 1} `); return h("b", "", s); });
  const totalWrap = h("span", "c-total", readout); totalWrap.append("Total travel time "); const totalEl = h("b", "", totalWrap); totalWrap.append(" min");
  const outcomes = h("div", "c-outcomes", fig); outcomes.hidden = true;
  const msg = h("p", "c-msg", fig); msg.setAttribute("aria-live", "polite");
  const bar = h("div", "c-bar", fig);
  const resetBtn = h("button", "", bar, "Clear interdiction"); resetBtn.type = "button";
  resetBtn.addEventListener("click", () => choose(null));

  // ---- state ---------------------------------------------------------------
  const st = { arc: null, pen: 0, kind: "full", idx: 0, interactive: MODE === "play", tried: new Set(), result: null };
  let animId = 0;

  function penaltyVector() { return st.arc ? { [st.arc]: st.pen } : {}; }

  function message() {
    if (!st.arc) return TEXT.none + (st.interactive ? TEXT.hint : "");
    if (st.kind === "fail") return TEXT.fail;
    const r = C.ROUTE_OF[st.arc];
    if (st.kind === "weak") return r === "D" ? TEXT.weakD : r === "M" ? TEXT.weakM : TEXT.L;
    return TEXT[r];
  }

  function render(animate = true) {
    const pen = penaltyVector();
    st.result = C.settle(pen);
    if (st.idx >= st.result.outcomes.length) st.idx = 0;
    const out = st.result.outcomes[st.idx], f = C.loads(out.profile);

    C.ARCS.forEach((a) => {
      const on = st.arc === a;
      arcEls[a].slow.style.display = on ? "" : "none";
      arcEls[a].hit.setAttribute("aria-pressed", on ? "true" : "false");
      arcEls[a].hit.style.pointerEvents = st.interactive ? "" : "none";
      arcEls[a].hit.setAttribute("tabindex", st.interactive ? 0 : -1);
    });
    fig.classList.toggle("is-interactive", st.interactive);

    if (st.arc) {
      const t = st.kind === "fail" ? "no penalty: +0 min" : `interdicted: +${st.pen} min`;
      badgeText.textContent = t;
      const [bx, by] = BADGE[st.arc];
      const w = (badgeText.getComputedTextLength() || t.length * 6.6) + 20;
      badgeRect.setAttribute("width", w); badgeRect.setAttribute("x", bx - w / 2); badgeRect.setAttribute("y", by - 10);
      badgeText.setAttribute("x", bx); badgeText.setAttribute("y", by + 4.5);
      badge.setAttribute("visibility", "visible");
    } else badge.setAttribute("visibility", "hidden");

    // each agent's route; side by side where they share an arc
    gRoutes.innerHTML = "";
    const paths = out.profile.map((r, i) => C.ROUTES[r].map((a) => {
      const off = f[a] > 1 ? (i === 0 ? -6 : 6) : 0;
      const [x1, y1, x2, y2] = seg(a, off);
      el("line", { x1, y1, x2, y2, stroke: ROBOT[i], class: "route" }, gRoutes);
      return { x1, y1, x2, y2, minutes: C.arcMinutes(a, f, pen) };
    }));
    // park side by side at the hub so both agents stay visible
    paths.forEach((p, i) => { const l = p[p.length - 1]; l.x2 = P.t[0]; l.y2 = P.t[1] + (i === 0 ? -8 : 8); });

    out.minutes.forEach((m, i) => (chipEls[i].textContent = `${m} min`));
    totalEl.textContent = out.total;

    outcomes.innerHTML = ""; outcomes.hidden = st.result.outcomes.length < 2;
    if (!outcomes.hidden) {
      h("span", "", outcomes, "Two ways they can settle:");
      st.result.outcomes.forEach((o, k) => {
        const b = h("button", k === st.idx ? "on" : "", outcomes, `${o.total} min`); b.type = "button";
        b.setAttribute("aria-pressed", k === st.idx ? "true" : "false");
        b.addEventListener("click", () => { st.idx = k; render(); });
      });
    }
    msg.textContent = message();
    resetBtn.hidden = !(st.interactive && st.arc);
    bar.hidden = resetBtn.hidden;
    travel(paths, animate);
    fig.dispatchEvent(new CustomEvent("corridor:change", { bubbles: true, detail: { arc: st.arc, tried: st.tried } }));
  }

  // one trip each; an agent moves slower on an arc that costs it more minutes
  function travel(paths, animate) {
    const id = ++animId;
    const place = (i, x, y) => robots[i].setAttribute("transform", `translate(${x},${y})`);
    if (!animate || reduceMotion) { paths.forEach((p, i) => { const l = p[p.length - 1]; place(i, l.x2, l.y2); }); return; }
    const t0 = performance.now();
    (function frame(now) {
      if (id !== animId) return;
      let moving = false;
      paths.forEach((p, i) => {
        let t = (now - t0) / MS_PER_MIN;
        for (const s of p) {
          if (t < s.minutes) { const k = t / s.minutes; place(i, s.x1 + (s.x2 - s.x1) * k, s.y1 + (s.y2 - s.y1) * k); moving = true; return; }
          t -= s.minutes;
        }
        const l = p[p.length - 1]; place(i, l.x2, l.y2);
      });
      if (moving) requestAnimationFrame(frame);
    })(t0);
  }

  function choose(arc) {
    if (!st.interactive) return;
    if (arc && arc === st.arc) arc = null; // tapping the interdicted arc clears it
    st.arc = arc; st.pen = arc ? C.PENALTY[arc] : 0; st.kind = "full"; st.idx = 0;
    if (arc) st.tried.add(C.ROUTE_OF[arc]);
    render();
  }
  function show(arc, kind, interactive) {
    const type = C.TYPES.find((t) => t.key === (kind || "full"));
    st.interactive = !!interactive; st.arc = arc; st.kind = type.key; st.pen = arc ? type.pen[arc] : 0; st.idx = 0;
    render();
  }

  // ---- play mode -------------------------------------------------------------
  if (MODE === "play") {
    render();
    if ("IntersectionObserver" in window) new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && !st.arc && render()), { threshold: 0.6 }).observe(svg);
    return;
  }

  // ---- guided mode -------------------------------------------------------------
  const root = fig.closest(".explainer") || document;
  const steps = [...root.querySelectorAll(".step[data-step]")];
  const countEl = root.querySelector("#step-count");
  const closing = root.querySelector(".closing-figure");
  const takeaway = root.querySelector(".takeaway");
  let step = 1;

  // step 3: the record of the last 10 interdictions, and the distributions close to it
  const TARGETS = [{ arc: "D1", name: "Interdict the detour", short: "the detour" }, { arc: "M", name: "Interdict the crossing", short: "the crossing" }];
  TARGETS.forEach((t) => { t.vals = C.scenarioValues(t.arc); t.byType = C.valueByType(t.arc); });
  const fmt1 = (x) => x.toFixed(1), pct = (x) => Math.round(x * 100) + "%";

  const recordBox = root.querySelector("#record");
  if (recordBox) {
    const table = h("table", "record", recordBox);
    const hr = h("tr", "", h("thead", "", table));
    ["Outcome", "On the record", ...TARGETS.map((t) => t.name)].forEach((x) => h("th", "", hr, x));
    const tb = h("tbody", "", table);
    C.TYPES.forEach((ty) => {
      const tr = h("tr", "", tb);
      const m = ty.label.match(/^(.*?)\s*\((.*)\)$/);
      const th = h("th", "", tr, m ? m[1] : ty.label); th.scope = "row";
      if (m) h("small", "", th, m[2]);
      const dots = h("td", "dots", tr); dots.setAttribute("aria-label", `${ty.count} of 10`);
      for (let k = 0; k < ty.count; k++) h("i", ty.key, dots);
      h("span", "", dots, `${ty.count} of 10`);
      TARGETS.forEach((t) => {
        const b = h("button", "", h("td", "", tr), String(t.byType[ty.key])); b.type = "button";
        b.setAttribute("aria-label", `${t.name}, ${ty.label.toLowerCase()}: ${t.byType[ty.key]} minutes. Show on the map.`);
        b.addEventListener("click", () => { recordBox.querySelectorAll("button.on").forEach((x) => x.classList.remove("on")); b.classList.add("on"); show(t.arc, ty.key, false); });
      });
    });
    const avg = h("tr", "avg", tb); const ath = h("th", "", avg, "Average on the record"); ath.scope = "row"; ath.colSpan = 2;
    TARGETS.forEach((t) => h("td", "", avg, fmt1(C.worstCase(t.vals, 0).value)));
    h("p", "record-note", recordBox, "Tap a number to see what the agents do in that case.");
  }

  // The DRO step: the record, plus the two distributions close to it that are worst
  // for each arc (at the radius RHO used in the paper). Pick the arc whose worst case is best.
  const distBox = root.querySelector("#dists");
  if (distBox) {
    const RHO = 0.1;
    const worst = TARGETS.map((t) => C.worstCase(t.vals, RHO));
    const record = Object.fromEntries(C.TYPES.map((ty) => [ty.key, ty.count / C.SCEN.length]));
    const dists = [{ name: "Distribution 1", note: "the record", ch: record }, { name: "Distribution 2", ch: worst[0].chances }, { name: "Distribution 3", ch: worst[1].chances }];
    const avg = (ch, t) => C.TYPES.reduce((s, ty) => s + ch[ty.key] * t.byType[ty.key], 0);
    const table = h("table", "record dists", distBox);
    const hr = h("tr", "", h("thead", "", table));
    ["Distribution", ...TARGETS.map((t) => t.name), "Better arc"].forEach((x) => h("th", "", hr, x));
    const tb = h("tbody", "", table);
    dists.forEach((d) => {
      const tr = h("tr", "", tb), th = h("th", "", tr, d.name); th.scope = "row";
      h("small", "", th, (d.note ? d.note + ": " : "") + C.TYPES.map((ty) => pct(d.ch[ty.key])).join(" / "));
      const v = TARGETS.map((t) => avg(d.ch, t)), k = v[0] >= v[1] ? 0 : 1;
      v.forEach((x, i) => h("td", i === k ? "win" : "", tr, fmt1(x)));
      h("td", "pick", tr, TARGETS[k].short.replace("the ", ""));
    });
    const wr = h("tr", "avg", tb); h("th", "", wr, "Worst case for us").scope = "row";
    const wk = worst[0].value >= worst[1].value ? 0 : 1;
    worst.forEach((x, i) => h("td", i === wk ? "win" : "", wr, fmt1(x.value)));
    h("td", "pick", wr, TARGETS[wk].short.replace("the ", ""));
    h("p", "record-note", distBox, "Under each name: the chance of " + C.TYPES.map((ty) => ty.label.replace(/\s*\(.*\)$/, "").toLowerCase()).join(" / ") + ". Each number is the average total travel time under that distribution.");
    const rec = TARGETS.map((t) => avg(record, t)), rk = rec[0] >= rec[1] ? 0 : 1;
    const flipD = dists.find((d) => (avg(d.ch, TARGETS[0]) >= avg(d.ch, TARGETS[1]) ? 0 : 1) !== rk), flip = flipD ? flipD.name : "another distribution";
    const out = h("p", "dist-verdict", distBox);
    out.textContent = rk === wk
      ? `Both the record and the worst case point to ${TARGETS[wk].short}.`
      : `If we believed the record, we would interdict ${TARGETS[rk].short}: ${fmt1(rec[rk])} against ${fmt1(rec[1 - rk])}. Under ${flip} the better arc flips. Planning for the worst distribution, we interdict ${TARGETS[wk].short}: its worst case is ${fmt1(worst[wk].value)}, better than ${fmt1(worst[1 - wk].value)} for ${TARGETS[1 - wk].short}.`;
  }

  function enter(n) {
    step = Math.max(1, Math.min(steps.length, n));
    steps.forEach((s) => (s.hidden = +s.dataset.step !== step));
    if (countEl) countEl.textContent = `Step ${step} of ${steps.length}`;
    root.querySelectorAll("[data-go=prev]").forEach((b) => (b.disabled = step === 1));
    root.querySelectorAll("[data-go=next]").forEach((b) => (b.hidden = step === steps.length));
    const last = step === steps.length && closing;
    fig.hidden = !!last; if (closing) closing.hidden = !last;
    if (recordBox) recordBox.querySelectorAll("button.on").forEach((x) => x.classList.remove("on"));
    if (step === 1) show(null, "full", false);
    else if (step === 2) show(null, "full", true);
    else if (step === 3) { const b = recordBox && recordBox.querySelector("tbody button"); if (b) b.click(); else show("D1", "full", false); }
  }

  fig.addEventListener("corridor:change", () => {
    if (takeaway) takeaway.hidden = !(st.tried.has("M") && st.tried.has("D"));
  });
  root.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.go) {
      enter(step + (b.dataset.go === "next" ? 1 : -1));
      const r = (fig.hidden && closing ? closing : fig).getBoundingClientRect();
      if (window.innerWidth < 900 && r.top < 0) (fig.hidden && closing ? closing : fig).scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    } else if (b.dataset.action === "replay") render();
  });
  enter(1);
})();
