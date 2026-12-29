/* =========================================================
   One-Point Safety: the Flying Wedge, the History page's opening.

   A reconstruction of Harvard's kickoff against Yale on November 19,
   1892, drawn on the scene canvas (scroll.js). It plays by itself when
   the page opens, then scrolling walks through it a step at a time.

   Where the positions come from:
   - Stagg and Williams, Treatise on American Football (1893), diagram 60:
     the heavy men 20 to 30 yards back on the right, the lighter men closer
     on the left, the heavy men passing just in front of the ball, the slant
     at the opposing right tackle, the runner going out between the men on
     the left side of the wedge, and where Yale's eleven stood.
   - McQuilkin and Smith, Journal of Sport History (1993), from the 1892
     newspapers: five heavy men and four fast ones, 45 degree angles, the
     ball at midfield, Trafford to Brewer, aimed at Wallis.
   - Parke Davis, Football (1911): both groups moving before the ball was in
     play, Yale standing still, the tackle at Yale's 25-yard line.
   - The drawing of Percy Haughton's account (Kansas City Star, 1924): the
     same five and four, the slant to the left, Yale 10 yards off the ball.
   The accounts disagree on details; the story's note in data/history.json
   says where. Exact spacing and speed are our estimate.

   Units are yards. (0, 0) is the ball at midfield, +y is toward Yale's goal,
   +x is Harvard's right. Fields were 110 yards long, so midfield is the 55.
   Time is in seconds from Trafford's signal.
   ========================================================= */
const FlyingWedge = (() => {
  const { clamp, lerp, ease } = OPS;
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];

  /* ---------- The play ---------- */
  const MEET = 4.1;                 // the groups reach Trafford and the ball is put in play
  const SPEED = 7;                  // yards a second, flat out in 1892 boots
  const WALLIS = [-10.5, 10];
  const AIM = WALLIS.map(v => v / Math.hypot(...WALLIS));
  const turn = (v, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
  const BACK = AIM.map(v => -v), RIGHT = turn(BACK, 27), LEFT = turn(BACK, -27);
  const HIT = MEET + (Math.hypot(...WALLIS) - 1.3 - 3) / SPEED;
  const tip = t => add([0, 0], AIM, 3 + SPEED * (Math.min(t, HIT) - MEET)); // front man of the wedge

  // Walk a curve by distance, so speed is even however the curve bends.
  function track(point) {
    const N = 48, at = [], len = [0];
    for (let i = 0; i <= N; i++) at.push(point(i / N));
    for (let i = 1; i <= N; i++) len.push(len[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]));
    const total = len[N];
    return { total, go(d) {
      d = clamp(d, 0, total);
      let i = 1; while (i < N && len[i] < d) i++;
      return mix(at[i - 1], at[i], (d - len[i - 1]) / (len[i] - len[i - 1] || 1));
    } };
  }
  const bend = (a, c, b) => track(s => mix(mix(a, c, s), mix(c, b, s), s));
  const through = pts => track(s => { // Catmull-Rom
    const n = pts.length - 1, i = Math.min(n - 1, Math.floor(s * n)), t = s * n - i;
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(n, i + 2)]];
    return [0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3));
  });
  // Standing start, full speed at the end.
  const windUp = (t, total) => { const m = SPEED * MEET / total; return total * (3 * t * t - 2 * t ** 3 + m * (t ** 3 - t * t)); };
  // Carry on at full speed from a, ending still at b.
  const coast = (a, b, t, secs) => {
    const s = clamp(t / secs), v = SPEED * secs * (s - 2 * s * s + s ** 3), h = 3 * s * s - 2 * s ** 3;
    return [0, 1].map(k => lerp(a[k], b[k], h) + AIM[k] * v);
  };

  const men = [];
  // A man in one of the two groups: start, bend, his place in the V, and who he ends up blocking.
  function flyer(start, slot, c, end, name) {
    const place = t => add(tip(t), slot), path = bend(start, add(place(MEET), c), place(MEET));
    men.push({ side: "h", name, path, at: t => t < MEET ? path.go(windUp(clamp(t / MEET), path.total)) : t < HIT ? place(t) : coast(place(HIT), end, t - HIT, 1.7) });
  }
  [[-11.3, 12.6], [-8.6, 12.3], [-6.2, 11.6], [-3.8, 10.7], [-1.5, 9.8]].forEach((end, i) =>
    flyer([16.5 + 1.25 * i, -16.5 - 1.25 * i], RIGHT.map(v => v * 1.65 * i), [3.6 - 0.3 * i, -0.4 - 0.5 * i], end, i ? "" : "Lewis"));
  [[-9.9, 15.3], [-15.7, 12.2], [-17.6, 11.6], [-15, 10]].forEach((end, i) =>
    flyer([-11 - 1.25 * i, -11 - 1.25 * i], LEFT.map(v => v * 1.65 * (i + 1)), [0.2, -3.5], end));

  const behind = (t, d) => add(tip(t), BACK, d + 1.3 * ease((t - MEET) / 0.8));
  const trafford = t => t < MEET ? [0, 0] : t < HIT ? behind(t, 3) : coast(behind(HIT, 3), [-9.2, 10.2], t - HIT, 1.5);
  const wait = [3, -6.5], take = behind(MEET, 5.2);
  const cut = through([behind(HIT, 5.2), [-10, 8.4], [-13.2, 12], [-14.3, 19], [-12.6, 29.5]]);
  const END = HIT + cut.total / 7.4;
  const brewer = t => t < MEET ? mix(wait, take, clamp((t - MEET + 1.2) / 1.2) ** 2) : t < HIT ? behind(t, 5.2) : cut.go((t - HIT) * 7.4);
  men.push({ side: "h", name: "Trafford", at: trafford }, { side: "h", name: "Brewer", at: brewer, down: END - 0.12 });

  // Yale: may not move until the ball is in play.
  [ [WALLIS, [-11.4, 14.4], "Wallis"],
    [[-18.5, 11.5], [-17, 13.6]], [[-5.5, 10], [-7.9, 13.8]], [[-1, 10], [-5.4, 13]], [[3, 10], [-3, 12.1]], [[8.5, 10], [-0.5, 11.3]], [[16.5, 11.5], [4, 13]],
    [[-6.5, 18], [-10.5, 16.9]], [[6, 18], [-4.5, 20]], [[-9, 33], [-13.2, 30.9]], [[8, 35], [-9.6, 30.6]],
  ].forEach(([from, to, name], i) => {
    const late = i > 8 ? END - 0.1 : HIT + 0.7;
    men.push({ side: "y", name, down: name ? HIT + 0.25 : 0, at: t => name
      ? add(mix(from, to, 1 - (1 - clamp((t - HIT) / 0.7)) ** 2), BACK, 0.8 * ease((t - MEET) / 1.2) * (1 - clamp((t - HIT) / 0.4)))
      : mix(from, to, ease((t - MEET - 0.15) / (late - MEET - 0.15))) });
  });

  // Trafford touches the ball to his foot, which was all a kickoff needed, and hands it back.
  function ballAt(t) {
    const from = trafford(t), dip = 1 - Math.abs(clamp((t - MEET + 0.5) / 0.4) * 2 - 1), give = ease((t - MEET) / 0.35);
    return [...mix(add(from, [0.55, 0.2]), add(brewer(t), [0.55, 0.2]), give), lerp(1.2, 0.15, ease(dip))];
  }

  /* ---------- Drawing ---------- */
  let ctx, C = {}, cam = {};
  const HARVARD = "#d5344a", YALE = "#5b9bf0";
  function colors() {
    const bg = OPS.cssVar("--stage-bg"); // a six-digit hex, so adding 00 makes it see-through
    C = { bg, clear: bg + "00", ink: "#fff", leather: OPS.cssVar("--leather"), seam: OPS.cssVar("--leather-2"), font: getComputedStyle(document.body).fontFamily };
  }
  // Overhead view, tipped back a little so the far end narrows.
  const TILT = 0.76;
  function put(x, y, z = 0) {
    const s = cam.s / Math.max(0.35, 1 + (y - cam.y) * 0.0105);
    return [cam.cx + (x - cam.x) * s, cam.cy - (y - cam.y) * s * TILT - z * s * 0.8, s];
  }
  const VIEWS = [ // time, what the camera centers on, and how many yards it takes in
    [0, 1.5, -3.5, 54, 44], [MEET - 1.4, 0, -2.5, 42, 36], [MEET, -1, 1.5, 27, 27], [HIT, -8, 10, 27, 27], [END, -10.5, 19, 36, 35],
  ];
  // Calm version: one still view per step, wide enough for all of it. The opening takes in the whole play.
  const STILLS = [[0, 1.5, 4, 57, 62], VIEWS[0], [0, 1.5, -3.5, 54, 40], [0, -2, 2.5, 30, 28], [0, -9, 18, 38, 40]];
  function aim(t, w, h, step) {
    const low = w < 760, box = low ? [0, h * 0.45, w, h * 0.55] : [w * 0.48, h * 0.03, w * 0.52, h * 0.94];
    let v = STILLS[Math.min(step, STILLS.length - 1)];
    if (!OPS.calm) {
      let i = 1; while (i < VIEWS.length - 1 && VIEWS[i][0] < t) i++;
      const a = VIEWS[i - 1], b = VIEWS[i], k = ease((t - a[0]) / (b[0] - a[0]));
      v = a.map((n, j) => lerp(n, b[j], k));
    }
    cam = { x: v[1], y: v[2], s: Math.min(box[2] / v[3], box[3] / (v[4] * TILT)), cx: box[0] + box[2] / 2, cy: box[1] + box[3] / 2 };
  }
  function line(a, b) { const p = put(...a), q = put(...b); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  function ground() {
    ctx.strokeStyle = C.ink; ctx.lineCap = "butt";
    ctx.globalAlpha = 0.3; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let y = -45; y <= 55; y += 5) line([-26.7, y], [26.7, y]);
    line([-26.7, -45], [-26.7, 55]); line([26.7, -45], [26.7, 55]); ctx.stroke();
    ctx.globalAlpha = 0.42; ctx.fillStyle = C.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let y = -30; y <= 40; y += 5) for (const x of [-24.4, 24.4]) {
      const p = put(x, y + 1.2); ctx.font = `600 ${Math.max(9, 1.5 * p[2]).toFixed(1)}px ${C.font}`; ctx.fillText(55 - Math.abs(y), p[0], p[1]);
    }
    ctx.globalAlpha = 1;
  }
  // The planned routes, as Stagg's diagram drew them.
  function routes(alpha) {
    if (alpha <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = ctx.fillStyle = "#ffd98a"; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
    for (const m of [men[0], men[5]]) {
      ctx.beginPath();
      for (let i = 0; i <= 30; i++) { const p = put(...m.path.go(m.path.total * i / 30)); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
      ctx.stroke();
    }
    ctx.beginPath(); line(tip(MEET), add(WALLIS, BACK, 1.8)); ctx.stroke(); ctx.setLineDash([]);
    const a = put(...add(WALLIS, BACK, 1.2)), b = put(...add(WALLIS, BACK, 3)), r = Math.atan2(a[1] - b[1], a[0] - b[0]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); for (const k of [2.6, -2.6]) ctx.lineTo(a[0] + Math.cos(r + k) * 11, a[1] + Math.sin(r + k) * 11); ctx.fill();
    ctx.restore();
  }
  function man(m, t) {
    const [x, y] = m.at(t), was = m.at(t - 0.05), v = Math.hypot(x - was[0], y - was[1]) / 0.05;
    const p = put(x, y), u = Math.max(p[2], 7.5), flat = m.down && t > m.down;
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(p[0], p[1], u * (flat ? 1.1 : 0.72), u * 0.34, 0, 0, 7); ctx.fill();
    const color = m.side === "h" ? HARVARD : YALE;
    ctx.save(); ctx.translate(p[0], p[1]); ctx.lineCap = "round";
    if (flat) { ctx.translate(0, -u * 0.3); ctx.rotate(-1.45); ctx.translate(0, u * 0.9); }
    const swing = v > 0.6 && !flat ? Math.sin(t * 15 + x * 1.7 + y) * Math.min(1, v / 4) : 0;
    ctx.strokeStyle = C.ink; ctx.lineWidth = u * 0.26; ctx.beginPath();
    ctx.moveTo(-u * 0.17, -u * 0.75); ctx.lineTo(-u * 0.2, -u * (0.06 + Math.max(0, swing) * 0.38));
    ctx.moveTo(u * 0.17, -u * 0.75); ctx.lineTo(u * 0.2, -u * (0.06 + Math.max(0, -swing) * 0.38)); ctx.stroke();
    // Body and cap in one color, with a thin white edge so men stay apart in the pile.
    for (const [c, g] of [[C.ink, 0.13], [color, 0]]) {
      ctx.strokeStyle = ctx.fillStyle = c;
      ctx.lineWidth = u * (0.72 + g * 2); ctx.beginPath(); ctx.moveTo(0, -u * 0.92); ctx.lineTo(0, -u * 1.22); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -u * 1.92, u * (0.32 + g), 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  function ball(t) {
    const [x, y, z] = ballAt(t), p = put(x, y, z), u = Math.max(p[2], 8) * 0.42;
    ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(-0.6);
    ctx.fillStyle = "#e9a15f"; ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(1, u * 0.24);
    ctx.beginPath(); ctx.ellipse(0, 0, u * 1.25, u * 0.8, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  function tag(name, t, alpha) {
    if (alpha <= 0) return;
    const m = men.find(q => q.name === name), p = put(...m.at(t)), u = Math.max(p[2], 7.5), size = clamp(cam.s * 1.15, 12.5, 17);
    ctx.globalAlpha = alpha; ctx.font = `600 ${size}px ${C.font}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
    ctx.strokeStyle = C.bg; ctx.lineWidth = 5; ctx.fillStyle = C.ink;
    const yy = p[1] - u * 2.65; ctx.strokeText(name, p[0], yy); ctx.fillText(name, p[0], yy); ctx.globalAlpha = 1;
  }
  function dust(t) {
    const k = (t - HIT) / 0.8; if (k <= 0 || k >= 1) return;
    ctx.fillStyle = C.ink;
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, r = (1 + i % 4) * 0.9 * (1 - (1 - k) ** 2), p = put(WALLIS[0] + Math.cos(a) * r, WALLIS[1] + 0.6 + Math.sin(a) * r, k * (i % 3));
      ctx.globalAlpha = (1 - k) * 0.6; ctx.beginPath(); ctx.arc(p[0], p[1], p[2] * (0.1 + 0.05 * (i % 3)), 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function play(t, w, full, h, p) {
    aim(t, w, h, Math.round(p)); ground();
    const plan = 1 - clamp(t / 0.9);
    routes(plan * 0.9);
    men.map(m => [m.at(t)[1], m]).sort((a, b) => b[0] - a[0]).forEach(([, m]) => man(m, t));
    ball(t); dust(t);
    const early = 1 - clamp((t - MEET + 1) / 0.4);
    tag("Lewis", t, early); tag("Trafford", t, early); tag("Wallis", t, 1 - clamp((t - HIT - 0.9) / 0.4)); tag("Brewer", t, early || clamp((t - HIT - 1.2) / 0.4));
    // Fade the field out behind the words.
    const low = w < 760, g = low ? ctx.createLinearGradient(0, 0, 0, h * (0.5 + 0.08 * clamp(1 - p * 2))) : ctx.createLinearGradient(0, 0, w * 0.6, 0);
    g.addColorStop(0, C.bg); g.addColorStop(0.78, C.bg); g.addColorStop(1, C.clear);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, full);
  }

  /* ---------- The closing football ---------- */
  const HIDE = new Path2D("M-300 0C-215-118-112-163 0-163C112-163 215-118 300 0C215 118 112 163 0 163C-112 163-215 118-300 0z");
  const SEAM = new Path2D("M-300 0H300"), BAND = new Path2D("M-196-180Q-168 0-196 180M196-180Q168 0 196 180");
  const LACE = new Path2D("M-118 0H118" + [-105, -75, -45, -15, 15, 45, 75, 105].map(x => `M${x}-31v62`).join(""));
  function football(q, out, w, h) {
    if (q <= 0) return;
    const low = w < 760, s = Math.min(low ? w * 0.86 : w * 0.44, h * (low ? 0.62 : 0.9)) / 600;
    ctx.save(); ctx.translate(low ? w * 0.5 : w * 0.72, h * (low ? 0.7 : 0.5) - out * 30);
    ctx.rotate((-38 - out * 25 - (1 - q) * 200) * Math.PI / 180); ctx.scale(s * q, s * q);
    ctx.fillStyle = C.leather; ctx.fill(HIDE); ctx.save(); ctx.clip(HIDE);
    ctx.strokeStyle = C.seam; ctx.lineWidth = 5; ctx.stroke(SEAM); ctx.strokeStyle = C.ink; ctx.lineWidth = 26; ctx.stroke(BAND); ctx.restore();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 13; ctx.lineCap = "round"; ctx.stroke(LACE); ctx.restore();
  }

  /* ---------- Scene ---------- */
  const PHOTO = 5, LAST = 6;                                   // caption numbers in history.html
  // Scroll step, play time. A swipe tends to stop a little short of a whole step, so each part is done by then.
  const CUES = [[1, 0], [1.45, 0], [2.45, MEET - 1], [2.8, MEET + 0.3], [3.45, MEET + 0.8], [3.7, HIT + 0.3], [4.4, END]];
  function timeAt(p) {
    let i = 1; while (i < CUES.length - 1 && CUES[i][0] < p) i++;
    const [a, b] = [CUES[i - 1], CUES[i]];
    return lerp(a[1], b[1], clamp((p - a[0]) / (b[0] - a[0])));
  }
  const RATE = 1.1, LEAD = 900;
  let started = null, scene = null;
  function run() { started = performance.now(); if (scene) scene.redraw(); }
  function draw(p, c, w, full, h) {
    ctx = c;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, full);
    // The opening runs on the clock; scrolling on from it winds the play back to the lineup.
    const clock = started === null ? 0 : clamp((performance.now() - started - LEAD) / 1000 * RATE, 0, END);
    const t = p < 1 ? clock * (1 - ease(p / 0.6)) : timeAt(p);
    const gone = OPS.calm ? +(p >= PHOTO - 0.5) : ease((p - PHOTO + 0.6) / 0.12);
    if (gone < 1) play(t, w, full, h, p);
    if (gone > 0) { ctx.globalAlpha = gone; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, full); ctx.globalAlpha = 1; }
    football(OPS.calm ? +(p >= LAST - 0.5) : ease((p - LAST + 0.5) / 0.35), OPS.calm ? 0 : clamp((p - LAST) / 0.4), w, h);
    return started !== null && clock < END && p < 0.6; // keep drawing while the clock runs
  }

  const again = document.getElementById("wedgeRun");
  again.addEventListener("click", () => { again.textContent = "Run it again"; run(); });
  if (OPS.calm) again.textContent = "Run the play"; else started = performance.now();
  scene = OPS.scene({ el: document.getElementById("scene"), resize: colors, calmStep: p => p, draw });
  return { run, MEET, HIT, END, men };
})();
