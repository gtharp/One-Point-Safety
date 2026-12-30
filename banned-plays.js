/* =========================================================
   One-Point Safety: old plays drawn inside their stories on the History
   page (history.js puts each one in its story).

   Each play is a list of steps. It runs by itself the first time it comes
   into view, stopping at each step long enough to read the line under it;
   the step buttons jump around. With reduced motion on it waits to be asked
   and shows a still for each step.

   GUARDS BACK: Penn against Harvard, November 20, 1897.
   - New York Times, November 21, 1897: the drive drawn here. Penn had the
     ball about 10 yards out, Hare went through the center for five, Minds
     made three, and Minds was pushed over soon after.
   - New York Times, November 6, 1898; Camp, The Book of Foot-Ball (1910);
     Davis, Football (1911): both guards drop back and hit in tandem with the
     backs behind them. The Times names them, Hare and McCracken.
   - Boston Herald, reprinted in the Harvard Crimson, 1926: the guard takes
     the ball from the quarterback on the run, right of center, head down,
     and the backs and ends push. (It has one guard back, not two.)
     Also how Harvard stopped it in 1898: ends and tackles in from both
     sides, the middle packed. Haughton (1922) adds the extra back on the line.

   THE FLYING HURDLE: Columbia against Princeton, November 6, 1900.
   - Davis (1911): the photo, and Columbia's guard Wright drawn behind the
     line. The photo has Weekes upright on top of the pile, teammates at his
     legs and Princeton men reaching for him.
   - College Football Hall of Fame: he was launched from teammates' shoulders.
   - New York Times, October 20, 1901: he rode "on top of the bunch" for
     nearly five yards and landed on his feet. Most hurdles in its game
     reports made two to four.
   - Edwards, Football Days (1916): he went over feet first, and his feet cut
     open Dana's head.
   - Spalding's guide for 1906: the heel of the hand to the face was how
     defenders stopped it.

   Nobody recorded exact spacing, speed or who stood where, so those are our
   estimate. The stories' notes in data/history.json say so; keep them in step.
   ========================================================= */
const BannedPlays = (() => {
  const { clamp, lerp, ease, calm } = OPS;
  const view = OPS.fieldView(); view.size = 0.84;
  const GOLD = "#ffd98a";

  /* ---------- Player ---------- */
  function player({ label, key, steps, draw, photo }) {
    const el = document.createElement("figure");
    el.className = "oldplay";
    el.innerHTML = `<canvas role="img" aria-label="${label}"></canvas>
      <div class="bar"><div class="seg" role="group" aria-label="Steps">${steps.map(s => `<button>${s.name}</button>`).join("")}</div><button class="btn go"></button></div>
      <div class="say">${steps.map(s => `<p>${s.say}</p>`).join("")}</div>
      <p class="key">${key.map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</p>
      <img class="plate" src="${photo.src}" width="${photo.w}" height="${photo.h}" loading="lazy" alt="${photo.alt}">
      <figcaption>${photo.caption}</figcaption>`;
    const canvas = el.querySelector("canvas"), ctx = canvas.getContext("2d"), go = el.querySelector(".go");
    const tabs = [...el.querySelectorAll(".seg button")], says = [...el.querySelectorAll(".say p")];
    let k = 0, t = steps[0].from, on = false, through = true, wait = 0, seen = false, met = false, paused = false, raf = 0, last = 0, w = 0, h = 0;
    // Time to read a step, less the time it spends moving.
    const pause = s => Math.max(900, s.say.split(" ").length * 215 - (s.to - s.from) / s.rate * 1000);

    function paint() {
      if (!w) return;
      ctx.clearRect(0, 0, w, h); draw(t, k, ctx, w, h);
      tabs.forEach((b, i) => { b.classList.toggle("on", i === k); b.setAttribute("aria-pressed", String(i === k)); });
      says.forEach((p, i) => { p.classList.toggle("on", i === k); });
      go.textContent = on ? "Pause" : paused ? "Keep playing" : met ? "Play it again" : "Play it";
    }
    const done = () => k === steps.length - 1 && t >= steps[k].to;
    function frame(now) {
      raf = 0;
      if (!on || !seen) return;
      const s = steps[k], dt = Math.min(50, now - last || 16);
      last = now;
      if (t < s.to) { t = Math.min(s.to, t + dt / 1000 * s.rate); wait = pause(s); }
      else if ((wait -= dt) <= 0 || done()) {
        if (!through || done()) on = false; else { k++; t = steps[k].from; wait = pause(steps[k]); }
      }
      paint(); tick();
    }
    const tick = () => { if (on && seen && !raf) raf = requestAnimationFrame(frame); };
    function play(step, all) { k = step; t = steps[k].from; wait = pause(steps[k]); through = all; paused = false; on = met = true; last = 0; paint(); tick(); }

    go.addEventListener("click", () => {
      if (on) { on = false; paused = !done(); paint(); }
      else if (paused) { paused = false; on = through = true; last = 0; paint(); tick(); }
      else play(0, true);
    });
    tabs.forEach((b, i) => b.addEventListener("click", () => {
      if (!calm) return play(i, false);
      on = paused = false; k = i; t = steps[i].still ?? steps[i].to; paint();
    }));
    new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
      if (!r.width) return;
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); view.colors(); paint();
    }).observe(canvas);
    matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => { view.colors(); paint(); });
    new IntersectionObserver(es => {
      const r = es[es.length - 1];
      seen = r.isIntersecting; last = 0;
      if (r.intersectionRatio > 0.6 && !met && !calm) play(0, true); else tick();
    }, { threshold: [0, 0.65] }).observe(canvas);
    if (calm) { k = steps.length > 2 ? 2 : 0; t = steps[k].still ?? steps[k].to; }
    // For checking: jump to any moment.
    el.show = (step, at) => { on = paused = false; met = true; k = step; t = at ?? steps[step].to; paint(); };
    return el;
  }
  // Straight runs between keys [time, x, y, ...], rounded off by averaging over a short window.
  function walk(keys, soft = 0.22) {
    const at = (t, j) => {
      if (t <= keys[0][0]) return keys[0][j];
      for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return lerp(keys[i - 1][j], keys[i][j], (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
      return keys[keys.length - 1][j];
    };
    return (t, j) => { let s = 0; for (let i = -4; i <= 4; i++) s += at(t + i * soft / 4, j); return s / 9; };
  }
  function dash(ctx, pts, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke(); ctx.restore();
  }

  /* ---------- Guards Back ----------
     (0, 0) is the ball, +y is toward Harvard's goal, 10 yards off. The 1897
     play runs from 0 to 6; the 1898 one from 20, with a new Harvard defense. */
  const PENN = "#5b9bf0", HARVARD = "#d5344a", SNAP = 2.9, HIT = 3.85, NEXT = 20;
  const gb = [];
  // set: lined up. ready: after the shift. then: 1897. late: 1898, starting from ready (or from alt).
  function man(color, set, ready, then, late, more = {}) {
    const a = walk([[0, ...set], [0.8, ...set], [1.9, ...ready], [SNAP, ...ready], ...then]);
    const b = walk([[NEXT, ...(more.alt || ready)], [NEXT + 0.7, ...(more.alt || ready)], ...late.map(([t, x, y]) => [NEXT + t, x, y])]);
    const m = { color, name: more.name, fall: more.fall, at: t => (t < NEXT - 1 ? [a(t, 1), a(t, 2)] : [b(t, 1), b(t, 2)]) };
    gb.push(m); return m;
  }
  const same = p => [p, p];
  // Penn. Seven on the line until the guards drop out and the rest close up.
  man(PENN, ...same([0, -0.7]), [[3.6, -0.5, 0.2], [4.6, -1.3, 1.4], [6, -1.5, 1.9]], [[1.4, -0.2, -0.2], [3.6, -0.3, -0.1]]);
  man(PENN, [-3, -0.7], [-1.6, -0.7], [[3.7, -2, 0.2], [6, -2.9, 1.4]], [[1.4, -1.7, -0.2], [3.6, -1.8, -0.1]]);
  man(PENN, [3, -0.7], [1.7, -0.7], [[3.7, 2.2, 0.2], [6, 3.1, 1.6]], [[1.4, 1.9, -0.2], [3.6, 2, -0.1]]);
  man(PENN, [-5, -0.7], [-3.2, -0.7], [[4.1, -1, -1.7], [6, -0.4, 1.7]], [[1.5, -2.2, -1.7], [3.6, -2, -1.9]]);
  man(PENN, [5, -0.7], [3.3, -0.7], [[4.1, 2.3, -1.5], [6, 2, 1.9]], [[1.5, 3.2, -1.5], [3.6, 3.1, -1.7]]);
  const quarter = man(PENN, ...same([0, -2]), [[3.4, -0.4, -2], [4.2, -0.2, -1], [6, 0.8, 2.3]], [[1.1, -0.5, -2], [3.6, -0.6, -1.7]]);
  const mccracken = man(PENN, [1.5, -0.7], [0.9, -3.3], [[HIT, 0.85, 0.1], [4.3, 0.8, 1.1], [6, 0.6, 5.3]], [[1.6, 0.85, -0.5], [3.6, 0.85, -0.6]], { name: "McCracken" });
  const hare = man(PENN, [-1.5, -0.7], [0.8, -4.7], [[3.4, 0.6, -2.5], [3.9, 0.8, -1.1], [4.3, 0.85, -0.1], [6, 0.8, 4.1]], [[1.1, 0.6, -2.9], [1.7, 0.85, -1.7], [3.6, 0.9, -1.8]], { name: "Hare" });
  const minds = man(PENN, [0, -5.2], [0.2, -6], [[4, 0.7, -2.4], [4.4, 0.7, -1.4], [6, 0.2, 3.1]], [[1.7, 0.5, -3.1], [3.6, 0.5, -3]], { name: "Minds" });
  man(PENN, [-2.2, -4.6], [-1.7, -5], [[4, -0.3, -2.3], [6, -0.7, 2.7]], [[1.7, -0.6, -3], [3.6, -0.6, -2.9]]);
  man(PENN, [2.2, -4.6], [3.1, -5], [[4, 1.8, -2.4], [6, 1.6, 3]], [[1.7, 1.7, -3], [3.6, 1.7, -2.9]]);
  // Harvard.
  man(HARVARD, ...same([0, 0.8]), [[4.1, 0.1, 1.5], [4.5, -0.1, 1.9]], [[1.5, 0, 0.6], [3.6, 0, 0.5]], { fall: 4.45 });
  man(HARVARD, ...same([1.6, 0.8]), [[HIT, 1.6, 1.2], [6, 1.7, 5.4]], [[1.5, 1.6, 0.6], [3.6, 1.6, 0.5]]);
  man(HARVARD, ...same([-1.7, 0.8]), [[4.3, -1.4, 1.7], [6, -0.9, 4.6]], [[1.5, -1.4, 0.7], [3.6, -1.4, 0.6]]);
  const flank = [
    man(HARVARD, ...same([3.5, 0.8]), [[4.8, 3.1, 2.1], [6, 2.7, 3.9]], [[1, 3.2, -0.4], [1.75, 2, -1.7], [3.6, 1.8, -1.8]]),
    man(HARVARD, ...same([-3.6, 0.8]), [[4.8, -2.8, 2.2], [6, -1.9, 3.6]], [[1, -3, -0.4], [1.75, -0.4, -1.4], [3.6, -0.2, -1.6]]),
    man(HARVARD, ...same([5.6, 0.8]), [[6, 4, 3]], [[1.1, 4.8, -1.6], [1.95, 2.9, -3.1], [3.6, 2.7, -3.2]]),
    man(HARVARD, ...same([-5.7, 0.8]), [[6, -3.4, 2.9]], [[1.1, -4.6, -1.6], [1.95, -1.9, -3.1], [3.6, -1.7, -3.2]]),
  ];
  const plug = man(HARVARD, ...same([0.6, 3.5]), [[4.2, 0.7, 2.8], [6, 0.7, 6.6]], [[1.4, 0.8, 0.7], [3.6, 0.8, 0.4]], { alt: [0.8, 1.7], fall: 5.6 });
  man(HARVARD, ...same([-4, 5.4]), [[HIT, -3.4, 5.2], [6, -0.8, 6]], [[1.8, -1.2, 2.2], [3.6, -0.7, 1.9]], { alt: [-3.6, 4.6] });
  man(HARVARD, ...same([4.6, 5.4]), [[HIT, 4, 5.2], [6, 2.2, 6.5]], [[1.8, 2.4, 2.3], [3.6, 2.1, 1.9]], { alt: [4.2, 4.6] });
  man(HARVARD, ...same([0, 8.8]), [[4.6, 0.3, 8.6], [6, 0.2, 8.1]], [[1.8, 0.4, 5], [3.6, 0.5, 3.6]], { alt: [0.2, 7.4] });

  function gbBall(t) {
    const late = t > NEXT - 1, s = late ? t - NEXT + SNAP - 0.7 : t;
    const q = quarter.at(t), r = hare.at(t), up = clamp((s - SNAP + 0.05) / 0.2), give = ease((s - 3.25) / 0.25);
    const x = lerp(lerp(0, q[0] + 0.4, up), r[0] + 0.45, give), y = lerp(lerp(-0.1, q[1] + 0.2, up), r[1] + 0.3, give);
    return [x, y, lerp(0.15, 1.15, up)];
  }
  function drawGuards(t, k, ctx, w, h) {
    view.ctx = ctx; const C = view.C, late = k === 3;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    const go = late ? 0 : ease((t - 3) / 2.6);
    view.aim([0, 0, w, h], 0.2, late ? -0.6 : lerp(0.7, 3.9, go), w < 480 ? 13 : 16, late ? 12.5 : 14.5);
    view.ground(-15, 20);
    if (!late) {
      // Where Penn needed to get for a first down, then Harvard's goal.
      ctx.save(); ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.setLineDash([8, 7]); ctx.beginPath(); view.line([-26.7, 5], [26.7, 5]); ctx.stroke(); ctx.restore();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 4; ctx.beginPath(); view.line([-26.7, 10], [26.7, 10]); ctx.stroke();
      ctx.lineWidth = 3; ctx.beginPath(); view.line([-3.1, 10], [-3.1, 10, 7]); view.line([3.1, 10], [3.1, 10, 7]); view.line([-3.1, 10, 3.3], [3.1, 10, 3.3]); ctx.stroke();
      const size = clamp(w / 48, 12, 14); ctx.font = `600 ${size}px ${C.font}`; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
      const p = view.put(0, 5), q = view.put(0, 10);
      ctx.fillStyle = GOLD; ctx.fillText("First down", 10, p[1] - 7);
      ctx.fillStyle = C.ink; ctx.fillText("Goal line", 10, q[1] - 8);
    }
    gb.forEach(m => { m.down = late ? 0 : m.fall; });
    if (late) {
      const a = 0.95 * (1 - clamp((t - NEXT - 1.5) / 0.4));
      if (a > 0) for (const m of flank) {
        const pts = []; for (let s = 0; s <= 2; s += 0.1) pts.push(view.put(...m.at(NEXT + s)));
        dash(ctx, pts, a); ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = GOLD; view.arrow(m.at(NEXT + 2.2), m.at(NEXT + 1.5)); ctx.restore();
      }
    } else if (k === 1) {
      const a = 0.9 * (1 - clamp((t - 1.7) / 0.4));
      if (a > 0) for (const m of [hare, mccracken]) { const pts = []; for (let s = 0.5; s <= 2.1; s += 0.1) pts.push(view.put(...m.at(s))); dash(ctx, pts, a); }
    }
    view.crowd(gb, t); view.ball(gbBall(t));
    view.dust(late ? [0.8, 0] : [0.8, 0.8], late ? (t - NEXT - 1.5) / 0.8 : (t - HIT - 0.05) / 0.8);
    if (!late) {
      const early = 1 - clamp((t - SNAP - 0.1) / 0.3);
      const over = 1 - clamp((t - 0.5) / 0.2), beside = early * clamp((t - 1.9) / 0.3);
      view.tag(mccracken, t, over); view.tag(hare, t, Math.max(over, clamp((t - 5.6) / 0.3))); view.tag(mccracken, t, beside, 1); view.tag(hare, t, beside, -1); view.tag(minds, t, over);
    } else { view.tag(hare, t, 1 - clamp((t - NEXT - 0.8) / 0.3), -1); }
  }

  /* ---------- The Flying Hurdle ----------
     Seen from the side. x runs toward Princeton's goal from the ball, y is
     height, and d is which row a man is in, nearer ones larger. A pose is
     [lean, near hip, near knee, far hip, far knee, near shoulder, near elbow,
     far shoulder, far elbow], in radians; arms and legs hang at 0. */
  const COLUMBIA = "#7db5ea", BRIGHT = "#e9f5ff", PRINCETON = "#f28a35";
  const P = {
    line: [1.2, 0.95, 1.55, 0.35, 1.35, 0.15, 0.05, 0.5, 0.4],
    set: [0.6, 0.6, 0.95, 0.35, 0.95, 0.65, 0.25, 0.5, 0.3],
    drive: [0.85, 0.85, 0.95, -0.45, 0.35, 1.35, 0.5, 1.15, 0.6],
    stoop: [1.05, 0.85, 1.25, 0.15, 0.85, 0.6, 0.5, 0.8, 0.6],
    boost: [0.2, 0.35, 0.5, -0.35, 0.2, 2.45, 0.25, 2.2, 0.35],
    shove: [0.6, 0.7, 0.7, -0.5, 0.3, 1.9, 0.2, 1.7, 0.3],
    hand: [0.25, 0.5, 0.6, -0.2, 0.35, 0.9, 1.0, 0.5, 0.8],
    step: [0.35, 1.25, 1.35, -0.25, 0.45, 0.5, 1.5, -0.7, 0.7],
    rise: [0.05, 1.2, 0.95, 0.6, 0.9, 0.6, 1.5, -0.9, 0.7],
    fly: [-0.35, 1.38, 0.3, 1.1, 0.4, 0.75, 1.45, -1.3, 0.5],
    ride: [-0.1, 1.45, 0.75, 1.15, 0.9, 0.75, 1.45, -1.5, 0.6],
    drop: [0.2, 0.75, 0.75, 0.3, 0.7, 0.7, 1.45, -0.9, 0.6],
    stumble: [0.75, 0.95, 1.0, -0.3, 0.7, 0.8, 1.4, 1.3, 0.3],
    flat: [1.5, -1.35, 0.2, -1.5, 0.55, 0.9, 1.4, 1.8, 0.4],
    reach: [0.2, 0.45, 0.55, -0.3, 0.3, 2.2, 0.15, 1.95, 0.25],
    knock: [-0.65, 0.75, 0.8, 0.25, 0.9, 1.5, 0.9, 0.9, 1.0],
    back: [-1.48, 1.25, 0.9, 1.5, 0.35, 0.6, 1.7, -2.1, 0.4],
    heel: [0.4, 0.75, 0.7, -0.45, 0.3, 1.95, 0.0, 0.9, 0.7],
    wrap: [0.75, 0.9, 0.95, -0.4, 0.4, 1.4, 0.5, 1.3, 0.6],
    down: [1.35, -1.2, 0.25, -1.35, 0.6, 1.6, 0.4, 1.5, 0.7],
  };
  const THIGH = 0.46, SHIN = 0.48, TORSO = 0.6, ARM = 0.33;
  const run = x => { // legs follow the distance covered, so feet don't skate
    const a = x * 2.35, leg = f => [0.22 + 0.78 * Math.sin(f), 0.3 + 1.15 * Math.max(0, Math.cos(f + 0.35))];
    return [0.32, ...leg(a), ...leg(a + Math.PI), 0.7, 1.35, 0.1 + 0.8 * Math.sin(a), 1.1];
  };
  const footLow = q => Math.min(...[1, 3].map(i => -THIGH * Math.cos(q[i]) - SHIN * Math.cos(q[i] - q[i + 1])));
  const hd = [];
  // keys: [time, x, pose, hip height]. With no height given, he stands on the grass.
  function side(color, d, f, keys, more = {}) {
    const xs = walk(keys.map(([t, x]) => [t, x]), 0.12);
    const pose = (i, x) => (keys[i][2] === "run" ? run(x) : P[keys[i][2]]);
    const m = { color, d, f, ...more, at(t) {
      const x = xs(t, 1);
      let i = 1; while (i < keys.length - 1 && keys[i][0] < t) i++;
      const a = pose(i - 1, x), b = pose(i, x), s = ease((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
      const q = a.map((n, j) => lerp(n, b[j], s)), low = n => n ?? 0.06 - footLow(q);
      return { x, y: lerp(low(keys[i - 1][3]), low(keys[i][3]), s), q };
    } };
    hd.push(m); return m;
  }
  const GO = 1; // the snap
  // Columbia's line, with Wright's place empty, digs in; Princeton's rises to meet it.
  [-2.6, -1.7, 0.75, 1.5, 2.3].forEach((d, i) => side(COLUMBIA, d, 1, [[0, -0.75, "line"], [GO, -0.75, "line"], [GO + 0.45, -0.5, "drive"], [6, -0.3 + 0.08 * (i % 2), "drive"]]));
  const center = side(COLUMBIA, -0.45, 1, [[0, -0.75, "line"], [GO, -0.75, "line"], [GO + 0.45, -0.5, "drive"], [6, -0.35, "drive"]]);
  [-3, -2.1, -1.2, 1.1, 1.9, 2.8].forEach((d, i) => side(PRINCETON, d, -1, [[0, 0.75, "line"], [GO + 0.1, 0.75, "line"], [GO + 0.5, 0.55, "drive"], [2.9, 0.6, "drive"], [3.6, 0.85 + 0.1 * (i % 3), i % 2 ? "reach" : "drive"], [6, 1.1, "shove"]]));
  const dana = side(PRINCETON, 0.1, -1, [[0, 0.8, "line"], [GO + 0.1, 0.8, "line"], [GO + 0.6, 0.65, "drive"], [2.4, 0.8, "drive"], [2.95, 0.95, "reach"], [3.2, 1, "reach"], [3.55, 1.35, "knock"], [4.1, 1.75, "back", 0.2], [6.4, 1.8, "back", 0.18]], { name: "Dana" });
  // Backfield.
  const qb = side(COLUMBIA, 0.5, 1, [[0, -1.75, "set"], [GO, -1.75, "set"], [GO + 0.35, -1.75, "hand"], [2.2, -1.6, "hand"], [2.8, -1.3, "shove"], [6, -1.1, "shove"]]);
  const wright = side(COLUMBIA, -0.25, 1, [[0, -3.5, "set"], [GO, -3.5, "set"], [1.75, -2.35, "stoop"], [2.3, -2.3, "stoop"], [2.65, -1.95, "boost"], [3.3, -1.5, "boost"], [6, -1.4, "shove"]], { name: "Wright" });
  const morley = side(COLUMBIA, 0.3, 1, [[0, -4.6, "set"], [GO, -4.6, "set"], [1.75, -2.55, "stoop"], [2.3, -2.5, "stoop"], [2.65, -2.15, "boost"], [3.3, -1.75, "boost"], [6, -1.7, "shove"]], { name: "Morley" });
  side(COLUMBIA, -1.5, 1, [[0, -5.2, "set"], [GO, -5.2, "set"], [1.35, -4.9, "run"], [2.5, -2.9, "run"], [3, -2.4, "shove"], [6, -2, "shove"]]);
  const weekes = side(BRIGHT, 0, 1, [
    [0, -6.6, "set"], [GO, -6.6, "set"], [1.3, -6.1, "run"], [2.08, -3.05, "run"],
    [2.32, -2.3, "step", 1.72], [2.65, -1.35, "rise", 2.1], [2.95, -0.4, "fly", 2.28], [3.2, 0.2, "fly", 2.16],
    [3.6, 1.35, "ride", 1.98], [3.95, 2.3, "ride", 1.6], [4.25, 2.95, "drop"], [4.6, 3.6, "stumble"], [5.1, 4.1, "stumble", 0.62], [5.45, 4.3, "flat", 0.2], [6.4, 4.3, "flat", 0.18],
  ], { name: "Weekes", hero: true });
  // Princeton's backs: one with the heel of the hand, two to finish it.
  side(PRINCETON, -0.35, -1, [[0, 4.4, "set"], [2.2, 4.4, "set"], [2.5, 4.2, "run"], [3.6, 3.45, "run"], [3.95, 3.3, "heel"], [4.25, 3.65, "heel"], [4.8, 4, "wrap"], [5.4, 4.5, "wrap"], [6.4, 4.5, "wrap"]]);
  side(PRINCETON, 0.4, -1, [[0, 6.4, "set"], [2.6, 6.4, "set"], [2.9, 6.1, "run"], [4.4, 4.7, "run"], [4.75, 4.35, "wrap"], [5.4, 5, "down", 0.32], [6.4, 5, "down", 0.3]]);

  // Rows are drawn on a slant, like the chalk line in the photo.
  const eye = { x: 0, s: 1, cx: 0, floor: 0 };
  const spot = (x, y, d = 0) => { const s = eye.s * (1 + d * 0.025); return [eye.cx + (x - eye.x - d * 0.36) * s, eye.floor + d * 0.21 * eye.s - y * s]; };
  function body(ctx, m, t) {
    const { x, y, q } = m.at(t), { f, d } = m, u = eye.s * (1 + d * 0.025), dark = view.C.bg;
    const hop = (p, a, len) => [p[0] + Math.sin(a) * f * len, p[1] - Math.cos(a) * len];
    const hip = [x, y], neck = [x + Math.sin(q[0]) * f * TORSO, y + Math.cos(q[0]) * TORSO];
    const nod = q[0] * (Math.abs(q[0]) > 1.4 ? 1 : 0.55), head = [neck[0] + Math.sin(nod) * f * 0.27, neck[1] + Math.cos(nod) * 0.27];
    const leg = i => { const a = hop(hip, q[i], THIGH), b = q[i] - q[i + 1], c = hop(a, b, SHIN); return [a, c, [c[0] + Math.cos(b) * f * 0.17, c[1] + Math.sin(b) * 0.17]]; };
    const arm = i => { const s = [lerp(hip[0], neck[0], 0.88), lerp(hip[1], neck[1], 0.88)], a = hop(s, q[i], ARM); return [s, a, hop(a, q[i] + q[i + 1], ARM)]; };
    const L = [leg(3), leg(1)], A = [arm(7), arm(5)];
    const bar = (pts, color, wide) => {
      for (const [c, g] of [[dark, 0.085], [color, 0]]) {
        ctx.strokeStyle = c; ctx.lineWidth = (wide + g) * u; ctx.beginPath();
        pts.forEach((p, i) => { const s = spot(p[0], p[1], d); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); ctx.stroke();
      }
    };
    const limb = (l, far) => { bar([l[1], l[2]], "#c98d5c", 0.13); bar([l[0], l[1]], m.color, 0.15); bar([hip, l[0]], far ? "#cdbda2" : "#eadcc4", 0.25); };
    const sh = spot(x, 0, d);
    ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(sh[0], sh[1], u * 0.5, u * 0.11, 0, 0, 7); ctx.fill();
    ctx.lineCap = ctx.lineJoin = "round";
    bar(A[0], m.color, 0.13); limb(L[0], true); limb(L[1]);
    bar([[lerp(hip[0], neck[0], 0.12), lerp(hip[1], neck[1], 0.12)], [lerp(hip[0], neck[0], 0.86), lerp(hip[1], neck[1], 0.86)]], m.color, 0.36);
    // Head, with a leather cap over the top and back.
    const c = spot(...head, d), r = 0.165 * u;
    ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(c[0], c[1], r + 0.042 * u, 0, 7); ctx.fill();
    ctx.fillStyle = "#eadcc4"; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, 7); ctx.fill();
    ctx.fillStyle = "#b8743f"; ctx.beginPath(); const tip = Math.atan2(-Math.cos(nod), Math.sin(nod) * f) - f * 0.55; ctx.arc(c[0], c[1], r, tip - 1.45, tip + 1.45); ctx.fill();
    bar(A[1], m.color, 0.13);
    return { head, hand: A[1][2], foot: L[1][1] };
  }
  const BALL = (ctx, p, d) => {
    const c = spot(p[0], p[1], d), u = eye.s;
    ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(-0.35); ctx.fillStyle = "#e9a15f"; ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1, 0.035 * u);
    ctx.beginPath(); ctx.ellipse(0, 0, 0.19 * u, 0.125 * u, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
  };
  const handOf = (m, t) => { const { x, y, q } = m.at(t), s = [x + Math.sin(q[0]) * m.f * TORSO * 0.88, y + Math.cos(q[0]) * TORSO * 0.88], a = [s[0] + Math.sin(q[5]) * m.f * ARM, s[1] - Math.cos(q[5]) * ARM]; return [a[0] + Math.sin(q[5] + q[6]) * m.f * ARM, a[1] - Math.cos(q[5] + q[6]) * ARM]; };
  // A crowd like the one in the photo: rows of pale specks, always the same ones.
  const specks = []; for (let i = 0, a = 7; i < 900; i++) { a = (a * 16807) % 2147483647; const b = (a * 48271) % 2147483647; specks.push([(a % 10000) / 10000, (b % 10000) / 10000, 0.25 + (a % 7) / 10]); }
  function burst(ctx, p, d, k) {
    if (k <= 0 || k >= 1) return;
    const c = spot(p[0], p[1], d), u = eye.s;
    ctx.save(); ctx.globalAlpha = 1 - k * k; ctx.strokeStyle = GOLD; ctx.lineWidth = Math.max(2, 0.05 * u); ctx.lineCap = "round"; ctx.beginPath();
    for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.2, r = (0.22 + 0.25 * k) * u; ctx.moveTo(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r); ctx.lineTo(c[0] + Math.cos(a) * r * 1.5, c[1] + Math.sin(a) * r * 1.5); }
    ctx.stroke(); ctx.restore();
  }
  const KICK = 3.22, HEEL = 4;
  function drawHurdle(t, k, ctx, w, h) {
    const C = view.C, low = w < 480;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    eye.x = lerp(lerp(low ? -3 : -2.65, -0.4, ease((t - 1.1) / 1.5)), 1.7, ease((t - 2.9) / 1.6)); eye.cx = w / 2; eye.floor = h * 0.83;
    eye.s = Math.min(w / (low ? 8 : 9.2), h / 5) * (1 + 0.22 * ease((t - 2.2) / 0.7) * (1 - ease((t - 4.1) / 0.8)));
    // Stand, grass and chalk.
    const back = spot(0, 0, -6)[1]; ctx.fillStyle = C.ink;
    for (const [a, b, s] of specks) { ctx.globalAlpha = s * 0.22; ctx.beginPath(); ctx.arc((((a * 1.6 - eye.x * 0.02) % 1) + 1) % 1 * w, b * back * 0.86, Math.max(1, eye.s * 0.045), 0, 7); ctx.fill(); }
    ctx.globalAlpha = 0.07; ctx.fillRect(0, back, w, h - back);
    ctx.globalAlpha = 0.4; ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath();
    for (let x = -15; x <= 15; x += 5) { const a = spot(x, 0, -6), b = spot(x, 0, 6); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); } ctx.stroke(); ctx.globalAlpha = 1;
    // Weekes last among the men in his row and nearer, once he's in the air.
    const up = t > 2.2 && t < 4.3, order = [...hd].sort((a, b) => (a.d + (a.hero && up ? 0.6 : 0)) - (b.d + (b.hero && up ? 0.6 : 0)));
    if (t > 2.3) { const pts = []; for (let s = 2.3; s <= Math.min(t, 4.3); s += 0.05) { const a = weekes.at(s); pts.push(spot(a.x - 0.05, a.y, 0)); } dash(ctx, pts, 0.9 * (1 - clamp((t - 5) / 0.6))); }
    const inAir = snap => { // center to quarterback to Weekes
      const c = [-0.35, 0.15], q = handOf(qb, t), r = handOf(weekes, t), a = clamp((snap - GO) / 0.25), b = ease((snap - 1.85) / 0.22);
      return [0, 1].map(j => lerp(lerp(c[j], q[j], a), r[j], b));
    };
    for (const m of order) { body(ctx, m, t); if (m === (t < 1.98 ? qb : weekes)) BALL(ctx, inAir(t), m.d); if (m === center && t < GO) BALL(ctx, [-0.35, 0.15], 0); }
    const face = m => { const { x, y, q } = m.at(t); return [x + Math.sin(q[0]) * m.f * 0.75, y + Math.cos(q[0]) * 0.62 + 0.27]; };
    burst(ctx, face(dana), 0.1, (t - KICK) / 0.3); burst(ctx, [face(weekes)[0] + 0.2, face(weekes)[1]], 0, (t - HEEL) / 0.3);
    const tag = (m, alpha) => {
      if (alpha <= 0) return;
      const p = spot(face(m)[0], Math.max(0.55, face(m)[1]) + 0.33, m.d), size = clamp(eye.s * 0.26, 12.5, 17);
      ctx.save(); ctx.globalAlpha = alpha; ctx.font = `600 ${size}px ${C.font}`; ctx.textAlign = "center"; ctx.lineJoin = "round"; ctx.strokeStyle = C.bg; ctx.lineWidth = 5; ctx.fillStyle = C.ink;
      ctx.strokeText(m.name, p[0], p[1]); ctx.fillText(m.name, p[0], p[1]); ctx.restore();
    };
    const early = 1 - clamp((t - GO) / 0.3);
    tag(weekes, Math.max(early, clamp((t - 2.5) / 0.2) * (1 - clamp((t - 3.8) / 0.3)))); tag(wright, early); tag(morley, early); tag(dana, clamp((t - 4.2) / 0.3));
  }

  /* ---------- The stories they go in ---------- */
  const plays = {
    "1897-guards-back": player({
      label: "Animated drawing of Guards Back, seen from above: two Penn linemen drop into the backfield, then crash through Harvard's line with the backs pushing.",
      key: [[PENN, "Penn"], [HARVARD, "Harvard"]], draw: drawGuards,
      steps: [
        { name: "Lineup", from: 0, to: 0.4, rate: 1, say: "Penn has the ball 10 yards from Harvard's goal. A first down took only five yards, and you had three tries to get them." },
        { name: "Shift", from: 0.4, to: 2.4, rate: 1, say: "Hare and McCracken, the two guards, leave the line and line up in the backfield, one behind the other." },
        { name: "Push", from: 2.4, to: 6, rate: 0.9, still: 4.9, say: "Hare takes the ball on the run with his head down. McCracken goes in front of him, and everyone else gets behind and shoves. Five yards, first down." },
        { name: "Stopped", from: NEXT, to: NEXT + 3.2, rate: 0.8, still: NEXT + 2.4, say: "In 1898 Harvard added a man to the middle and sent its ends and tackles in from both sides, squeezing the wedge before it got going. Harvard won 10-0." },
      ],
      photo: { src: "guards-back-1897.jpg", w: 1400, h: 686, alt: "Black and white photo from 1897. Penn and Harvard players are piled up near the goalposts, with more men bent over them. People sit and kneel along the sideline in front, and a packed grandstand is behind.",
        caption: "The end of that drive, November 20, 1897: Penn shoves Minds over Harvard's goal line." },
    }),
    "1900-flying-hurdle": player({
      label: "Animated drawing of the flying hurdle, seen from the side: teammates boost Weekes over the line, feet first, and his boots hit a Princeton player in the head.",
      key: [[COLUMBIA, "Columbia"], [PRINCETON, "Princeton"]], draw: drawHurdle,
      steps: [
        { name: "Lineup", from: 0, to: 0.7, rate: 1, say: "Columbia pulls its guard, Wright, into the backfield with Morley. Weekes stands well back so he can get a run at it." },
        { name: "Boost", from: 0.7, to: 2.75, rate: 0.75, still: 2.5, say: "He takes the ball at full speed and goes up on his teammates, who heave him at the top of the line." },
        { name: "Leap", from: 2.75, to: 4.15, rate: 0.36, still: 3.24, say: "He goes over feet first, about head high. Defenders learned to shove the heel of a hand in his face, which was legal." },
        { name: "Cost", from: 4.15, to: 6.2, rate: 0.7, say: "It usually made two to four yards. Princeton guard John Dana took Weekes's feet to the head. The cut gave him blood poisoning, and he missed the Yale game." },
      ],
      photo: { src: "flying-hurdle-1900.jpg", w: 1400, h: 611, alt: "Black and white photo from 1900. Harold Weekes is upright on top of a pile of players, a full body length above the ground, while one defender grabs his legs and another lunges at him with both arms out.",
        caption: "The real thing: Weekes on top of the pile against Princeton, November 6, 1900." },
    }),
  };
  return { plays, mount() { for (const slot of document.querySelectorAll("[data-play]")) if (plays[slot.dataset.play]) slot.append(plays[slot.dataset.play]); } };
})();
