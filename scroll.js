/* =========================================================
   One-Point Safety: scroll engine shared by every page.
   - The ball on the yard strip under the header tracks how far down
     the page you are.
   - OPS.scene() pins a full-screen stage and turns scrolling into a
     step number (0, 0.4, 1, 1.7, ...) that field.js, flags.js and
     history.js draw from. The page itself is never hijacked: it's a
     tall section with a sticky child, so scrolling works as usual.
   - OPS.countUp() rolls the totals up the first time they're seen.
   Visitors who ask for reduced motion get one still picture with the
   same captions listed under it.
   ========================================================= */
const OPS = (() => {
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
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
     draw    draw(p, ctx, w, h): p is the step you're on, with fractions
     STEP    how many stage heights of scrolling one step takes */
  const STEP = 0.95, HOLD = 0.4;
  function scene({ el, draw, resize }) {
    const stage = el.querySelector(".stage"), canvas = el.querySelector("canvas"), box = el.querySelector(".caps");
    const ctx = canvas && canvas.getContext("2d");
    let caps = [], cur = null, last = 0, raf = 0, w = 0, h = 0;

    function measure() {
      const r = (canvas || stage).getBoundingClientRect();
      w = r.width; h = r.height;
      if (canvas) {
        const dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      if (!still) el.style.height = `${Math.round(stage.offsetHeight * (1 + STEP * (caps.length - 1 + HOLD)))}px`;
      if (resize) resize(w, h);
    }
    const top = () => el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(stage).top || 0);
    const target = () => (still ? 0 : clamp((scrollY - top()) / (stage.offsetHeight * STEP), 0, caps.length - 1 + HOLD));

    function paint(p) {
      if (!still) caps.forEach((c, k) => {
        const off = k === 0 ? Math.max(0, p) : k === caps.length - 1 ? Math.max(0, k - p) : Math.abs(p - k);
        const a = clamp((0.47 - off) / 0.13);
        c.style.opacity = a;
        c.style.transform = `translateY(${((k - p) * 26).toFixed(1)}px)`;
        c.classList.toggle("on", a > 0.5);
      });
      if (ctx) ctx.clearRect(0, 0, w, h);
      draw(p, ctx, w, h);
    }
    function frame(now) {
      raf = 0;
      const to = target(), dt = Math.min(64, now - last || 16);
      last = now;
      cur = cur === null || Math.abs(to - cur) < 0.0008 ? to : cur + (to - cur) * (1 - Math.exp(-dt / 95));
      paint(cur);
      if (cur !== to) raf = requestAnimationFrame(frame);
    }
    const ask = () => {
      if (raf || !el.offsetParent) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < -50 || r.top > innerHeight + 50) return;
      raf = requestAnimationFrame(frame);
    };
    function refresh() { caps = [...box.children]; measure(); cur = null; ask(); }

    el.classList.toggle("still", still);
    // Tabbing to a button in a caption scrolls to that step.
    box.addEventListener("focusin", ev => {
      const k = caps.findIndex(c => c.contains(ev.target));
      if (!still && k >= 0 && Math.abs(target() - k) > 0.35) scrollTo({ top: top() + k * STEP * stage.offsetHeight });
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
    return { refresh };
  }

  /* ---------- First look ---------- */
  function countUp(node) {
    const to = +node.textContent.replace(/,/g, "");
    if (still || !Number.isFinite(to) || to < 2) return;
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
  return { still, clamp, lerp, ease, cssVar, scene, countUp, onSeen };
})();
