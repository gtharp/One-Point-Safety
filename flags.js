/* =========================================================
   One-Point Safety: every college flag of the season
   One gold square per penalty. Scrolling moves the same squares from a
   heap, to a column per week, to a row per penalty type, until only the
   rare ones are left. Pale squares are the rare types.
   ========================================================= */
const Flags = (() => {
  const { clamp, lerp, ease, cssVar } = OPS;
  const TOP_TYPES = 8;

  function summarize(events, weekName) {
    const pens = events.filter(e => e.type === "pen");
    const weeks = new Map(), types = new Map(), rare = new Map();
    const add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    pens.forEach(e => { add(weeks, e.g.week); add(types, e.penalty_type || "Unspecified"); if (e.rare_penalty) add(rare, e.penalty_type); });
    const desc = m => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0]));
    return { pens, weeks: [...weeks].sort((a, b) => a[0] - b[0]), types: desc(types), rare: desc(rare), weekName };
  }

  function scene(el, sum) {
    const n = sum.pens.length;
    // Fixed random numbers per flag, so the heap looks the same every time.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const R = sum.pens.map(() => [rnd(), rnd(), rnd()]);
    const isRare = Uint8Array.from(sum.pens, e => (e.rare_penalty ? 1 : 0));
    let stages = [], labels = [], C = {};

    // Squares too small to show a gap between them are drawn as solid blocks.
    const dot = s => (s < 4 ? s + 0.4 : s * 0.84);
    const blank = () => ({ x: new Float32Array(n), y: new Float32Array(n), s: new Float32Array(n) });

    function resize(w, full, h) {
      C = { flag: cssVar("--flag"), rare: cssVar("--flag-rare"), text: cssVar("--stage-ink"), dim: cssVar("--stage-dim"), font: cssVar("--sans"), display: cssVar("--display") };
      const small = w < 700, pad = Math.max(16, (w - 1168) / 2), inner = w - pad * 2, base = h - (small ? 34 : 44), room = h * (small ? 0.56 : 0.56);
      stages = []; labels = [];

      // 0: a heap along the bottom, a few still in the air
      const heap = blank(), sz = small ? 4.5 : 7;
      for (let i = 0; i < n; i++) {
        const [a, b, c] = R[i], hill = 0.32 + 0.68 * Math.exp(-(((a - 0.62) / 0.27) ** 2));
        heap.x[i] = a * w; heap.y[i] = c > 0.985 ? h * (0.4 + b * 0.35) : full - (b ** 1.35) * (full - h + h * 0.52 * hill); heap.s[i] = sz * (0.7 + c * 0.6);
      }
      stages.push(heap); labels.push([]);

      // 1: a column per week
      const wk = blank(), cw = inner / sum.weeks.length, gap = small ? 3 : 10, colW = cw - gap;
      const most = Math.max(...sum.weeks.map(x => x[1]));
      let s = Math.sqrt(colW * room / most), per = Math.max(3, Math.ceil(colW / s));
      s = colW / per;
      const slot = new Map(sum.weeks.map((x, i) => [x[0], [i, 0]]));
      sum.pens.forEach((e, i) => {
        const q = slot.get(e.g.week), j = q[1]++;
        wk.x[i] = pad + q[0] * cw + gap / 2 + (j % per) * s; wk.y[i] = base - s * (Math.floor(j / per) + 1); wk.s[i] = dot(s);
      });
      stages.push(wk);
      labels.push(sum.weeks.flatMap(([k, c], i) => {
        const x = pad + (i + 0.5) * cw, post = /^Week/.test(sum.weekName(k)) ? String(k) : small ? "PS" : "Post";
        const out = [{ t: post, x, y: base + 20, a: "center" }];
        if (!small) out.push({ t: c.toLocaleString("en-US"), x, y: base - s * Math.ceil(c / per) - 9, a: "center", dim: 1 });
        return out;
      }));

      // 2 and 3: a row per type
      const rows = (list, pick, top, height, maxS, cols = 1) => {
        const lines = Math.ceil(list.length / cols), across = inner / cols;
        const st = blank(), lab = [], rh = height / lines, lw = small ? 0 : 190 + (cols > 1 ? 30 : 0), head = small ? 15 : 0;
        const rw = across - lw - (small ? 0 : 60), band = rh - head - (small ? 5 : 9), big = Math.max(...list.map(x => x[1]));
        // A handful each (the rare types): one line of big squares.
        let q = Math.min(maxS, Math.sqrt(rw * band / big)), high = big <= 12 ? 1 : Math.max(1, Math.floor(band / q));
        q = Math.min(maxS, band / high, high === 1 ? rw / big : Infinity); while (Math.ceil(big / high) * q > rw) { high++; q = band / high; }
        const count = new Map();
        for (let i = 0; i < n; i++) {
          const r = pick(i);
          if (r < 0) { st.x[i] = R[i][0] * w; st.y[i] = full + 20 + R[i][1] * 200; st.s[i] = 3; continue; }
          const j = count.get(r) || 0; count.set(r, j + 1);
          st.x[i] = pad + Math.floor(r / lines) * across + lw + Math.floor(j / high) * q; st.y[i] = top + (r % lines) * rh + head + (band - high * q) / 2 + (j % high) * q; st.s[i] = dot(q);
        }
        list.forEach(([name, c], r) => {
          const x = pad + Math.floor(r / lines) * across, y = top + (r % lines) * rh, len = Math.ceil(c / high) * q;
          if (small) lab.push({ t: `${name}  ${c.toLocaleString("en-US")}`, x, y: y + 11, a: "left" });
          else lab.push({ t: name, x: x + lw - 16, y: y + band / 2 + 5, a: "right" }, { t: c.toLocaleString("en-US"), x: x + lw + len + 10, y: y + band / 2 + 5, a: "left", dim: 1 });
        });
        return [st, lab];
      };
      const top = sum.types.slice(0, TOP_TYPES), rest = sum.types.slice(TOP_TYPES).reduce((a, x) => a + x[1], 0);
      const idx = new Map(top.map((x, i) => [x[0], i]));
      const list = rest ? [...top, ["All other types", rest]] : top;
      const y0 = h - room - (small ? 14 : 24);
      let [st, lab] = rows(list, i => { const r = idx.get(sum.pens[i].penalty_type || "Unspecified"); return r === undefined ? TOP_TYPES : r; }, y0, room, 40);
      stages.push(st); labels.push(lab);
      if (sum.rare.length) {
        const ridx = new Map(sum.rare.map((x, i) => [x[0], i]));
        [st, lab] = rows(sum.rare, i => (isRare[i] ? ridx.get(sum.pens[i].penalty_type) : -1), y0, room, small ? 13 : 40, small ? 1 : 2);
        stages.push(st); labels.push(lab);
      }

      // last: the rare ones drop to the bottom edge, everything else is gone
      const end = blank(); let j = 0;
      const e = small ? 7 : 12, span = Math.max(1, isRare.reduce((a, b) => a + b, 0) - 1);
      for (let i = 0; i < n; i++) {
        end.x[i] = isRare[i] ? lerp(pad, w - pad - e, j++ / span) : R[i][0] * w;
        end.y[i] = isRare[i] ? h - e - 16 : full + 20 + R[i][1] * 200; end.s[i] = isRare[i] ? e : 3;
      }
      stages.push(end); labels.push([]);
    }

    function draw(p, ctx, w, h) {
      const a = Math.min(stages.length - 1, Math.floor(p)), b = Math.min(stages.length - 1, a + 1);
      const t = clamp((p - a - 0.24) / 0.6), A = stages[a], B = stages[b];
      for (const pass of [0, 1]) {
        ctx.fillStyle = pass ? C.rare : C.flag;
        for (let i = 0; i < n; i++) {
          if (isRare[i] !== pass) continue;
          // Each flag leaves at its own moment and swings out on the way.
          const u = t <= 0 ? 0 : t >= 1 ? 1 : ease(t * 1.55 - R[i][2] * 0.55), arc = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
          const y = lerp(A.y[i], B.y[i], u) - arc * 50 * R[i][1];
          if (y > h) continue;
          const s = lerp(A.s[i], B.s[i], u);
          ctx.fillRect(lerp(A.x[i], B.x[i], u) + arc * (R[i][0] - 0.5) * 130, y, s, s);
        }
      }
      const show = (list, alpha) => {
        if (alpha <= 0) return;
        ctx.font = `600 ${w < 700 ? 11.5 : 13.5}px ${C.font}`; ctx.globalAlpha = alpha;
        list.forEach(l => { ctx.fillStyle = l.dim ? C.dim : C.text; ctx.textAlign = l.a; ctx.fillText(l.t, l.x, l.y); });
        ctx.globalAlpha = 1;
      };
      show(labels[a], clamp(1 - t * 5)); if (b !== a) show(labels[b], clamp(t * 5 - 4));
    }
    return OPS.scene({ el, draw, resize });
  }
  return { summarize, scene };
})();
