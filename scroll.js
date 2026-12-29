/* =========================================================
   One-Point Safety: scroll engine shared by every page.
   - The ball on the yard strip under the header tracks how far down
     the page you are.
   - OPS.scene() pins a full-screen stage and turns scrolling into a
     step number (0, 0.4, 1, 1.7, ...) that field.js, flags.js and
     history.js draw from. The page itself is never hijacked: it's a
     tall section with a sticky child, so scrolling works as usual.
   - OPS.countUp() rolls the totals up the first time they're seen.
   Visitors whose device asks for reduced motion (common on iPhones) get
   the "calm" version: scenes still pin and step as you scroll, but each
   step fades in instead of flying there. A button in the opening switches
   to the full version and remembers it.
   ========================================================= */
const OPS = (() => {
  const MOTION_KEY = "ops-motion";
  const reduce = matchMedia("(prefers-reduced-motion:reduce)").matches;
  let full = false;
  try { full = localStorage.getItem(MOTION_KEY) === "full"; } catch (err) {}
  const calm = reduce && !full;
  document.documentElement.classList.toggle("calm", calm);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
  const cssVar = n => getComputedStyle(document.body).getPropertyValue(n).trim();

  /* ---------- Yard strip ---------- */
  const strip = document.getElementById("strip");
  let ticking = false;
  function moveBall() {
    ticking = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    strip.style.setProperty("--at", max > 0 ? clamp(scrollY / max).toFixed(4) : 0);
  }
  if (strip) {
    const ask = () => { if (!ticking) { ticking = true; requestAnimationFrame(moveBall); } };
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    new ResizeObserver(ask).observe(document.body);
  }

  /* ---------- Pinned scene ----------
     el      the .scene section, holding .stage > (canvas or svg) + .caps
     draw    draw(p, ctx, w, h, seen): p is the step you're on, with
             fractions. The stage runs behind Safari's toolbar, so h is the
             full height and seen is the part that's never covered; keep
             anything that matters above seen. Return true to be drawn again
             next frame, for something that runs on a clock.
     calm    what p to draw in the calm version (default: whole steps)
     STEP    how many stage heights of scrolling one step takes
     FADE    ms for a caption to fade out, and again for the next to fade in.
             It runs on a timer, not on scroll, so wherever a swipe stops
             the screen always ends on a finished caption. */
  const STEP = 0.95, HOLD = 0.4, FADE = 150;
  function motionButton(cap) {
    let row = cap.querySelector(".actions");
    if (!row) { row = document.createElement("div"); row.className = "actions"; cap.append(row); }
    const b = document.createElement("button");
    b.className = "btn"; b.textContent = calm ? "Play full animation" : "Reduce animation";
    b.addEventListener("click", () => {
      try { calm ? localStorage.setItem(MOTION_KEY, "full") : localStorage.removeItem(MOTION_KEY); } catch (err) {}
      location.reload();
    });
    row.append(b);
  }
  function scene({ el, draw, resize, calmStep = p => Math.round(p) }) {
    const stage = el.querySelector(".stage"), canvas = el.querySelector("canvas"), box = el.querySelector(".caps");
    const ctx = canvas && canvas.getContext("2d"), art = canvas || stage.querySelector("svg");
    let caps = [], cur = null, at = null, vis = 1, busy = false, last = 0, raf = 0, w = 0, h = 0, seen = 0, backdrop = "";

    function measure() {
      const r = (canvas || stage).getBoundingClientRect();
      w = r.width; h = r.height; seen = box.offsetHeight; backdrop = getComputedStyle(el).backgroundColor;
      if (canvas) {
        const dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      el.style.height = `${Math.round(stage.offsetHeight + seen * STEP * (caps.length - 1 + HOLD))}px`;
      if (resize) resize(w, h, seen);
    }
    const top = () => el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(stage).top || 0);
    const target = () => clamp((scrollY - top()) / (seen * STEP), 0, caps.length - 1 + HOLD);

    // at is the caption on show and vis how far it has faded in.
    function paint(p) {
      caps.forEach((c, k) => {
        c.style.opacity = k === at ? vis : 0;
        if (!calm) c.style.transform = `translateY(${((k - p) * 26).toFixed(1)}px)`;
        c.classList.toggle("on", k === at && vis > 0.5);
      });
      if (ctx) ctx.clearRect(0, 0, w, h);
      busy = draw(calm ? calmStep(clamp(p, at - 0.49, at + 0.49)) : p, ctx, w, h, seen);
      if (!calm) return;
      if (!ctx) art.style.opacity = vis;
      else if (vis < 1) { // fade to the backdrop, not to whatever is behind the canvas
        ctx.globalAlpha = 1 - vis; ctx.fillStyle = backdrop; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
      }
    }
    function frame(now) {
      raf = 0;
      const to = target(), dt = Math.min(64, now - last || 16);
      last = now;
      cur = cur === null || Math.abs(to - cur) < 0.0008 ? to : cur + (to - cur) * (1 - Math.exp(-dt / 95));
      const want = Math.min(caps.length - 1, Math.round(cur));
      if (at === null) { at = want; vis = 1; }
      else if (at !== want) { vis = Math.max(0, vis - dt / FADE); if (!vis) at = want; }
      else vis = Math.min(1, vis + dt / FADE);
      paint(cur);
      if (busy || cur !== to || at !== want || vis < 1) raf = requestAnimationFrame(frame);
    }
    const ask = () => {
      if (raf || !el.offsetParent) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < -50 || r.top > innerHeight + 50) return;
      raf = requestAnimationFrame(frame);
    };
    function refresh() { caps = [...box.children]; measure(); cur = at = null; ask(); }

    if (reduce) motionButton(box.children[0]);
    // Tabbing to a button in a caption scrolls to that step.
    box.addEventListener("focusin", ev => {
      const k = caps.findIndex(c => c.contains(ev.target));
      if (k >= 0 && Math.abs(target() - k) > 0.35) scrollTo({ top: top() + k * STEP * seen });
    });
    addEventListener("scroll", ask, { passive: true });
    let lastW = innerWidth, lastH = innerHeight;
    addEventListener("resize", () => {
      // Phones fire resize as the address bar slides; the stage uses svh,
      // so only a real change of size matters.
      if (innerWidth === lastW && Math.abs(innerHeight - lastH) < 130) return;
      lastW = innerWidth; lastH = innerHeight; refresh();
    });
    matchMedia("(prefers-color-scheme:dark)").addEventListener("change", refresh);
    if (document.fonts) document.fonts.ready.then(refresh);
    refresh();
    return { refresh, redraw: ask };
  }

  /* ---------- First look ---------- */
  function countUp(node) {
    const to = +node.textContent.replace(/,/g, "");
    if (calm || !Number.isFinite(to) || to < 2) return;
    const t0 = performance.now();
    (function tick(now) {
      if (!node.isConnected) return;
      const t = clamp((now - t0) / 900);
      node.textContent = Math.round(to * (1 - (1 - t) ** 3)).toLocaleString("en-US");
      if (t < 1) requestAnimationFrame(tick);
    })(t0);
  }
  function onSeen(nodes, fn, margin = "0px 0px -12% 0px") {
    const io = new IntersectionObserver(es => es.forEach(x => {
      if (x.isIntersecting) { io.unobserve(x.target); fn(x.target); }
    }), { rootMargin: margin });
    nodes.forEach(n => io.observe(n));
    return io;
  }
  return { calm, clamp, lerp, ease, cssVar, scene, countUp, onSeen };
})();
