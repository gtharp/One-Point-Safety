/* =========================================================
   One-Point Safety: the overhead field used by the old-play drawings
   (flying-wedge.js and banned-plays.js).

   Units are yards: +y runs up the field, z is height off the grass. The view
   is from above, tipped back a little so the far end narrows. A caller sets
   v.ctx and v.cam, then draws the grass, the men and the ball.
   A man is { at: t => [x, y], color, down }, where down is when he falls.
   ========================================================= */
OPS.fieldView = () => {
  const { clamp } = OPS, TILT = 0.76;
  const v = {
    TILT, ctx: null, C: {}, cam: {}, size: 1, // size: how big the men are drawn
    colors() {
      const bg = OPS.cssVar("--stage-bg"); // a six-digit hex, so adding 00 makes it see-through
      v.C = { bg, clear: bg + "00", ink: "#fff", leather: OPS.cssVar("--leather"), seam: OPS.cssVar("--leather-2"), font: getComputedStyle(document.body).fontFamily };
    },
    // Fit wide x tall yards, centered on (x, y), into box [left, top, width, height].
    aim(box, x, y, wide, tall) {
      v.cam = { x, y, s: Math.min(box[2] / wide, box[3] / (tall * TILT)), cx: box[0] + box[2] / 2, cy: box[1] + box[3] / 2 };
    },
    put(x, y, z = 0) {
      const cam = v.cam, s = cam.s / Math.max(0.35, 1 + (y - cam.y) * 0.0105);
      return [cam.cx + (x - cam.x) * s, cam.cy - (y - cam.y) * s * TILT - z * s * 0.8, s];
    },
    line(a, b) { const p = v.put(...a), q = v.put(...b); v.ctx.moveTo(p[0], p[1]); v.ctx.lineTo(q[0], q[1]); },
    // Yard lines every five yards from one y to another, and the sidelines.
    ground(from, to) {
      const { ctx, C, line } = v;
      ctx.strokeStyle = C.ink; ctx.lineCap = "butt";
      ctx.globalAlpha = 0.3; ctx.lineWidth = 1.5; ctx.beginPath();
      for (let y = from; y <= to; y += 5) line([-26.7, y], [26.7, y]);
      line([-26.7, from], [-26.7, to]); line([26.7, from], [26.7, to]); ctx.stroke();
      ctx.globalAlpha = 1;
    },
    man(m, t) {
      const { ctx, C } = v;
      const [x, y] = m.at(t), was = m.at(t - 0.05), speed = Math.hypot(x - was[0], y - was[1]) / 0.05;
      const p = v.put(x, y), u = Math.max(p[2], 7.5) * v.size, flat = m.down && t > m.down;
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(p[0], p[1], u * (flat ? 1.1 : 0.72), u * 0.34, 0, 0, 7); ctx.fill();
      ctx.save(); ctx.translate(p[0], p[1]); ctx.lineCap = "round";
      if (flat) { ctx.translate(0, -u * 0.3); ctx.rotate(-1.45); ctx.translate(0, u * 0.9); }
      const swing = speed > 0.6 && !flat ? Math.sin(t * 15 + x * 1.7 + y) * Math.min(1, speed / 4) : 0;
      ctx.strokeStyle = C.ink; ctx.lineWidth = u * 0.26; ctx.beginPath();
      ctx.moveTo(-u * 0.17, -u * 0.75); ctx.lineTo(-u * 0.2, -u * (0.06 + Math.max(0, swing) * 0.38));
      ctx.moveTo(u * 0.17, -u * 0.75); ctx.lineTo(u * 0.2, -u * (0.06 + Math.max(0, -swing) * 0.38)); ctx.stroke();
      // Body and cap in one color, with a thin white edge so men stay apart in the pile.
      for (const [c, g] of [[C.ink, 0.13], [m.color, 0]]) {
        ctx.strokeStyle = ctx.fillStyle = c;
        ctx.lineWidth = u * (0.72 + g * 2); ctx.beginPath(); ctx.moveTo(0, -u * 0.92); ctx.lineTo(0, -u * 1.22); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -u * 1.92, u * (0.32 + g), 0, 7); ctx.fill();
      }
      ctx.restore();
    },
    // Far men first, so near ones overlap them.
    crowd(men, t) { men.map(m => [m.at(t)[1], m]).sort((a, b) => b[0] - a[0]).forEach(([, m]) => v.man(m, t)); },
    ball([x, y, z]) {
      const { ctx, C } = v, p = v.put(x, y, z), u = Math.max(p[2], 8) * 0.42;
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(-0.6);
      ctx.fillStyle = "#e9a15f"; ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(1, u * 0.24);
      ctx.beginPath(); ctx.ellipse(0, 0, u * 1.25, u * 0.8, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
    },
    // The name goes over his head, or beside him: side -1 for left, 1 for right.
    tag(m, t, alpha, side = 0) {
      if (alpha <= 0) return;
      const { ctx, C } = v, p = v.put(...m.at(t)), u = Math.max(p[2], 7.5) * v.size, size = clamp(v.cam.s * 1.15, 12.5, 17);
      ctx.globalAlpha = alpha; ctx.font = `600 ${size}px ${C.font}`; ctx.textAlign = ["right", "center", "left"][side + 1]; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
      ctx.strokeStyle = C.bg; ctx.lineWidth = 5; ctx.fillStyle = C.ink;
      const xx = p[0] + side * u * 0.75, yy = p[1] - u * (side ? 0.85 : 2.65); ctx.strokeText(m.name, xx, yy); ctx.fillText(m.name, xx, yy); ctx.globalAlpha = 1;
    },
    // A puff where the lines meet; k runs 0 to 1.
    dust([x, y], k) {
      if (k <= 0 || k >= 1) return;
      const { ctx, C } = v;
      ctx.fillStyle = C.ink;
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4, r = (1 + i % 4) * 0.9 * (1 - (1 - k) ** 2), p = v.put(x + Math.cos(a) * r, y + Math.sin(a) * r, k * (i % 3));
        ctx.globalAlpha = (1 - k) * 0.6; ctx.beginPath(); ctx.arc(p[0], p[1], p[2] * (0.1 + 0.05 * (i % 3)), 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    arrow(a, b) { // the head of an arrow pointing at a, coming from b
      const { ctx } = v, p = v.put(...a), q = v.put(...b), r = Math.atan2(p[1] - q[1], p[0] - q[0]);
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (const k of [2.6, -2.6]) ctx.lineTo(p[0] + Math.cos(r + k) * 11, p[1] + Math.sin(r + k) * 11); ctx.fill();
    },
  };
  return v;
};
