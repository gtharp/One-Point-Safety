/* =========================================================
   One-Point Safety: the NFL field
   A football field in perspective, drawn with plain 2D canvas. Each
   scroll step is one of the week's odd plays, rebuilt from the yard
   lines in its play-by-play text (parsePlay). The text doesn't say
   where a play was from side to side, so that part is made up.

   World units are yards: x across (0 is the middle), y upfield (0 and
   100 are the goal lines), z up. The play always heads away from you.
   ========================================================= */
const Field = (() => {
  const { clamp, lerp, ease, cssVar } = OPS;
  const HALF = 26.67, HASH = 3.08, POST_Y = 110;

  /* ---------- Play text -> moves ----------
     Returns { far, near, moves }: team names for the two end zones (when
     the text makes them clear) and the moves to draw, in order. */
  function parsePlay(e) {
    const d = e.detail || "", moves = [], g = e.g;
    const other = t => (t === g.home ? g.away : t === g.away ? g.home : null);
    let far = null, m;
    const spot = (t, n) => { if (t && !far) far = t; return !t || t === far ? 100 - n : +n; };

    if ((m = d.match(/BLOCKED.*?RECOVERED by .*? at (?:([A-Z]{2,3}) )?(\d+)\..*? for (\d+) yards?, TOUCHDOWN/))) {
      far = m[1] && +m[2] === +m[3] ? m[1] : other(m[1]);
      moves.push({ k: "run", from: 100 - m[3], to: 103 });
    } else if ((m = d.match(/(\d+) yard field goal is (GOOD)?/i))) {
      const dist = +m[1];
      if (e.type === "fg") far = other(e.team);
      moves.push({ k: "kick", from: POST_Y - dist, to: POST_Y, good: !!m[2], blocked: /field goal is BLOCKED/i.test(d) });
    } else if (/extra point is Blocked.*ATTEMPT SUCCEEDS/i.test(d)) {
      moves.push({ k: "run", from: 12, to: 103 });
    } else if ((m = d.match(/kicks onside (\d+) yards from (?:([A-Z]{2,3}) )?(\d+)/))) {
      if (m[2]) far = other(m[2]);
      moves.push({ k: "bounce", from: +m[3], to: +m[3] + +m[1] });
    } else if ((m = d.match(/(?:INTERCEPTED|RECOVERED) by .*? at (?:([A-Z]{2,3}) )?(\d+)\..*? for (\d+) yards?, TOUCHDOWN/))) {
      far = m[1] && +m[2] === +m[3] ? m[1] : other(m[1]);
      moves.push({ k: "run", from: 100 - m[3], to: 103 });
    } else if ((m = d.match(/ to ([A-Z]{2,3}) (-?\d+) for (-?\d+) yards?.*?FUMBLES.*?TOUCHDOWN/))) {
      far = m[1];
      const down = 100 - m[2];
      moves.push({ k: / pass /.test(d) ? "pass" : "run", from: down - m[3], to: down }, { k: "bounce", from: down, to: 103 });
    } else if (/SAFETY/.test(d) && e.type === "safety") {
      far = other(e.team);
      moves.push({ k: "run", from: 95, to: 104 });
    } else if ((m = d.match(/ for (\d+) yards?, TOUCHDOWN/))) {
      far = other(e.team);
      moves.push({ k: / pass /.test(d) ? "pass" : "run", from: 100 - m[1], to: 103 });
    } else if ((m = d.match(/punts (\d+) yards to (?:([A-Z]{2,3}) )?(-?\d+)/))) {
      const land = spot(m[2], m[3]);
      moves.push({ k: "punt", from: land - m[1], to: land });
    }

    if ((m = d.match(/PENALTY on ([A-Z]{2,3})[^,]*, [^,]+, (\d+) yards?, enforced at (?:([A-Z]{2,3}) )?(\d+)/))) {
      const y = spot(m[3], m[4]);
      moves.push({ k: "flag", from: y, to: y });
      moves.push({ k: "walk", from: y, to: clamp(y + (m[1] === far ? 1 : -1) * m[2], 1, 99) });
    } else if (e.type === "pen") {
      const y = moves.length ? Math.min(98, moves[moves.length - 1].to) : 50;
      moves.push({ k: "flag", from: y, to: y });
    }
    if (!moves.length) {
      const all = [...d.matchAll(/ (?:to|at) ([A-Z]{2,3}) (\d+)/g)].pop();
      const y = all ? spot(all[1], all[2]) : 50;
      moves.push({ k: "rest", from: y, to: y });
    }
    const near = far && other(far);
    return { far: near ? far : null, near, moves };
  }

  /* ---------- Drawing ---------- */
  let C = {}, cam, F, HY, CX, low, ctx;
  function colors() {
    C = {};
    for (const n of ["field", "field-2", "chalk", "post", "ball", "flag", "ink", "bg"]) C[n] = cssVar("--" + n);
    C.font = `900 100px ${cssVar("--display")}`;
  }
  const NEAR = 1.2;
  const px = (x, y, z = 0) => { const s = F / Math.max(NEAR, y - cam.y); return [CX + (x - cam.x) * s, HY + (cam.z - z) * s, s]; };

  function quad(x0, x1, y0, y1, fill) {
    y0 = Math.max(y0, cam.y + NEAR);
    if (y1 <= y0) return;
    const a = px(x0, y0), b = px(x1, y0), c = px(x1, y1), d = px(x0, y1);
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.fill();
  }
  // Yard line: real ones are 4 inches; never thinner than a hairline.
  function cross(x0, x1, y, t = 0.2) {
    const s = F * cam.z / Math.max(NEAR, y - cam.y) ** 2;
    const half = Math.max(t, 0.9 / s) / 2;
    quad(x0, x1, y - half, y + half, C.chalk);
  }
  // Letters painted on the grass: each glyph gets the field's slope at its spot.
  function paint(text, x, y, size, ux, uy, gap = 1) {
    ctx.save();
    ctx.font = C.font; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = C.chalk;
    const k = size / 72, w = [...text].map(c => ctx.measureText(c).width * k * gap), total = w.reduce((a, b) => a + b, 0);
    const base = ctx.getTransform();
    let at = -total / 2;
    [...text].forEach((c, i) => {
      const o = at + w[i] / 2; at += w[i];
      const gx = x + ux * o, gy = y + uy * o, dy = gy - cam.y;
      if (dy < 3) return;
      const s = F / dy, vx = -uy, vy = ux, rx = gx - cam.x;
      const J = (a, b) => [a * s - rx * s * b / dy, -cam.z * s * b / dy];
      const [a, b] = J(ux, uy), [e, f] = J(vx, vy), [sx, sy] = px(gx, gy);
      ctx.setTransform(base);
      ctx.transform(a * k, b * k, -e * k, -f * k, sx, sy);
      ctx.fillText(c, 0, 0);
    });
    ctx.restore();
  }

  function posts() {
    if (POST_Y - cam.y < 3) return;
    const bar = 3.33, up = low ? 12 : 14, r = 3.08; // shorter on phones, to clear the caption
    const pts = [[0, 0], [0, bar], [-r, bar], [-r, up], [r, bar], [r, up]].map(([x, z]) => px(x, POST_Y, z));
    ctx.strokeStyle = C.post; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, pts[0][2] * 0.3);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.moveTo(pts[3][0], pts[3][1]); ctx.lineTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[4][0], pts[4][1]); ctx.lineTo(pts[5][0], pts[5][1]);
    ctx.stroke();
  }

  function turf(far, near, labels) {
    quad(-HALF - 2, HALF + 2, -12, 112, C.chalk);          // the white border
    quad(-HALF, HALF, -10, 110, C.field);
    for (let y = 0; y < 100; y += 10) quad(-HALF, HALF, y, y + 5, C["field-2"]);
    ctx.globalAlpha = labels;
    if (far) paint(far, 0, 105, 6.4, 1, 0, 1.25);
    if (near) paint(near, 0, -5, 6.4, 1, 0, 1.25);
    ctx.globalAlpha = 0.9;
    for (let y = 0; y <= 100; y += 5) cross(-HALF, HALF, y, y % 100 ? 0.2 : 0.45);
    for (let y = 1; y < 100; y++) {
      if (y % 5 === 0 || y < cam.y || y - cam.y > 62) continue;
      [-HALF + 0.3, -HASH - 0.35, HASH - 0.35, HALF - 1].forEach(x => cross(x, x + 0.7, y, 0.13));
    }
    for (let y = 10; y <= 90; y += 10) {
      const n = String(y > 50 ? 100 - y : y);
      paint(n[0], -15.5, y + 1.5, 3.4, 0, -1); paint(n[1], -15.5, y - 1.5, 3.4, 0, -1);
      paint(n[0], 15.5, y - 1.5, 3.4, 0, 1); paint(n[1], 15.5, y + 1.5, 3.4, 0, 1);
    }
    ctx.globalAlpha = 1;
  }

  // Everything in the air is drawn a few times life size, or you'd never see it.
  function ball(x, y, z, turn) {
    if (y - cam.y < 2) return;
    const g = px(x, y, 0), b = px(x, y, z + 0.45), r = Math.max(4.5, Math.min(34, b[2] * 0.85));
    ctx.fillStyle = "rgba(0,0,0,.22)";
    ctx.beginPath(); ctx.ellipse(g[0], g[1], r * 0.9, r * 0.24, 0, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(b[0], b[1]); ctx.rotate(turn);
    ctx.fillStyle = C.ball;
    ctx.beginPath(); ctx.moveTo(-r, 0); ctx.quadraticCurveTo(0, -r * 1.12, r, 0); ctx.quadraticCurveTo(0, r * 1.12, -r, 0); ctx.fill();
    if (r > 7) {
      ctx.strokeStyle = "#fff"; ctx.lineWidth = r * 0.075; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-r * 0.36, -r * 0.14); ctx.lineTo(r * 0.36, -r * 0.14);
      for (let i = -2; i <= 2; i++) { ctx.moveTo(i * r * 0.15, -r * 0.27); ctx.lineTo(i * r * 0.15, -r * 0.01); }
      ctx.stroke();
    }
    ctx.restore();
  }
  function flag(x, y, u) {
    if (y - cam.y < 2) return;
    const t = clamp(u / 0.75), z = 8 * (1 - t) * (1 + t * 1.3), fx = lerp(x + 11, x, t);
    const [sx, sy, s] = px(fx, y, z), r = clamp(s * 1.15, 7, 60), wob = (1 - t) * Math.sin(u * 26) * 0.5;
    ctx.save(); ctx.translate(sx, sy); ctx.rotate((1 - t) * 5); ctx.scale(1, lerp(1, 0.42, t));
    ctx.fillStyle = C.flag;
    ctx.beginPath(); ctx.moveTo(-r, -r * 0.5);
    ctx.quadraticCurveTo(-r * 0.2, -r * (0.9 + wob), r * 0.9, -r * 0.65);
    ctx.quadraticCurveTo(r * (0.7 + wob), 0, r, r * 0.7);
    ctx.quadraticCurveTo(0, r * (0.45 - wob), -r * 0.8, r * 0.75);
    ctx.closePath(); ctx.fill(); ctx.restore();
  }

  // Where the ball is at time u of a move.
  const SIDE = 1.6;
  function pos(m, u) {
    const y = lerp(m.from, m.to, u);
    if (m.k === "kick") {
      const peak = low ? 3.5 : 5 + (m.to - m.from) * 0.13; // phones: keep it under the caption
      return m.blocked ? [SIDE + u * 4, lerp(m.from, m.from + 8, u), 4 * u * (1 - u) * 2]
        : [lerp(SIDE, m.good ? 0 : 6.5, u) + Math.sin(u * 3.1) * 1.2, y, 4 * peak * u * (1 - u) + 5.5 * u];
    }
    if (m.k === "punt") return [lerp(SIDE, low ? 3.6 : 5.5, u), y, 4 * (low ? 6 : 13) * u * (1 - u)];
    if (m.k === "pass") return [lerp(-4, 3, u), y, 1.6 + 4 * Math.min(7, 1 + (m.to - m.from) * 0.12) * u * (1 - u) - u];
    if (m.k === "bounce") return [SIDE + u * 3, y, Math.abs(Math.sin(u * 9)) * 2 * (1 - u)];
    if (m.k === "run") return [SIDE + Math.sin(u * 5) * Math.min(5, (m.to - m.from) * 0.12), y, 1];
    return [SIDE, y, 0];
  }
  function trail(m, u) {
    const air = m.k === "kick" || m.k === "punt" || m.k === "pass";
    ctx.strokeStyle = air ? C.ink : C.chalk; ctx.lineWidth = air ? 2.5 : 4; ctx.lineCap = "round";
    ctx.setLineDash(air ? [2, 8] : []);
    ctx.beginPath();
    const n = 48;
    for (let i = 0, open = false; i <= n; i++) {
      const [x, y, z] = pos(m, u * i / n);
      if (y - cam.y < 2) continue;
      const q = px(x, y, air ? z + 0.45 : 0.05);
      open ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); open = true;
    }
    ctx.stroke(); ctx.setLineDash([]);
  }
  function play(P, u, alpha) {
    ctx.globalAlpha = alpha;
    const n = P.moves.length, at = clamp(u) * n;
    let live = null;
    P.moves.forEach((m, i) => {
      const t = clamp(at - i);
      if (t <= 0 && i) return;
      if (m.k === "flag") { if (!live) ball(SIDE, m.from - 1.5, 0, 0.2); flag(-1.5, m.from, t); return; }
      if (m.k === "walk") {
        const to = lerp(m.from, m.to, ease(t));
        ctx.globalAlpha = alpha * 0.4;
        quad(-HASH, HASH, Math.min(m.from, to), Math.max(m.from, to), C.flag);
        ctx.globalAlpha = alpha;
        flag(-1.5, m.from, 1);
        return;
      }
      if (m.k !== "rest") trail(m, t);
      live = [m, t];
    });
    if (live) {
      const [m, t] = live, [x, y, z] = pos(m, t);
      ball(x, y, z, m.k === "run" || m.k === "rest" ? -0.35 : m.k === "pass" ? -0.2 : t * 17);
    }
    ctx.globalAlpha = 1;
  }

  function camFor(P, u) {
    if (!P) return { x: 0, y: -31, z: 17 };
    const from = P.moves[0].from, to = P.moves[P.moves.length - 1].to;
    const kick = P.moves[0].k === "kick";
    return { x: 0, y: Math.min(68, lerp(from - 15, kick ? lerp(from, to, 0.42) - 15 : to - (low ? 24 : 19), ease(u))), z: lerp(6.5, 7.5, u) };
  }
  const localU = (p, k) => clamp((p - (k - 0.28)) / 0.56);

  function scene(el, events) {
    const plays = [null, ...events.map(parsePlay)];
    colors();
    return OPS.scene({
      el, resize: colors, calmStep: p => p,
      draw(p, c, w, full, h) {
        ctx = c;
        low = w < 760; HY = h * (low ? 0.59 : 0.47);
        // Wide screens: plays sit right of center, clear of the caption.
        CX = w * (low ? 0.5 : lerp(0.5, 0.64, ease(p / 0.8))); F = Math.max(h * 0.95, w * 0.5);
        const k = Math.min(plays.length - 1, Math.floor(p + 0.5));
        // Between plays the camera lifts, travels and drops in behind the ball.
        const a = Math.min(plays.length - 1, Math.floor(p)), b = Math.min(plays.length - 1, a + 1), s = ease((p - a - 0.28) / 0.44);
        const A = camFor(plays[a], localU(p, a)), B = camFor(plays[b], localU(p, b));
        cam = { x: 0, y: lerp(A.y, B.y, s), z: lerp(A.z, B.z, s) + (a && b !== a ? Math.sin(Math.PI * s) * 9 : 0) };
        if (OPS.calm) { // the camera holds still; only the ball moves
          cam = camFor(plays[k], 0.45);
          CX = w * (low || !k ? 0.5 : 0.64);
        }
        const edge = OPS.calm ? 1 : clamp((Math.abs(p - Math.floor(p) - 0.5)) / 0.16);
        // Opaque, because the stage itself is green: iPhone Safari tints its
        // toolbar with the color of whatever is pinned at the bottom edge.
        ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, full);
        turf(plays[k] && plays[k].far, plays[k] && plays[k].near, plays[k] ? edge : 1);
        posts();
        if (plays[k]) play(plays[k], localU(p, k), k === plays.length - 1 && p > k ? 1 : edge);
      },
    });
  }
  return { scene, parsePlay };
})();
