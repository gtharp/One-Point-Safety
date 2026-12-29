/* =========================================================
   One-Point Safety: history page
   Renders data/history.json, a hand-curated (not generated) set of
   football stories, as a book: chapters in the order the categories
   are listed in the file, or one long run by year. See README.md for
   how to add an entry.
   ========================================================= */

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CAUSE_LABEL = { direct: "Injury on the field", indirect: "Heart, heat or other medical cause", long_term: "Linked to CTE", mixed: "Several causes" };

// Section headings for the by-year view. "to" is the last year included.
const ERAS = [
  { id: "era-1", to: 1919, label: "The rough early years", short: "1892 to 1919" },
  { id: "era-2", to: 1949, label: "Leather helmets", short: "1920 to 1949" },
  { id: "era-3", to: 1979, label: "Football on television", short: "1950 to 1979" },
  { id: "era-4", to: 1999, label: "The replay years", short: "1980 to 1999" },
  { id: "era-5", to: 9999, label: "Not so long ago", short: "2000 to today" },
];
const WEDGE_AFTER = "1892-flying-wedge-invented";

let CATS = [], EVENTS = [], view = "topic";
const wedge = $("wedgeFig"), wxFig = $("wxFig");

async function loadJSON(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function boot() {
  let data, wr;
  try {
    [data, wr] = await Promise.all([
      loadJSON("data/history.json"),
      loadJSON("data/weather_records.json").catch(() => null),
    ]);
  } catch (err) {
    $("loading").textContent = "Couldn't load the stories. Try again in a minute.";
    return;
  }
  CATS = data.categories;
  EVENTS = data.events.slice().sort((a, b) => a.year - b.year || (a.date || "").localeCompare(b.date || ""));
  fillWeather(wr);
  $("loading").hidden = true;
  $("book").hidden = false;
  $("histCount").textContent = `${EVENTS.length} stories, ${EVENTS[0].year} to ${EVENTS[EVENTS.length - 1].year}`;
  render();
  // Stories are drawn after load, so the browser can't find #hash itself.
  goToHash();
}

function goToHash() {
  let id = "";
  try { id = decodeURIComponent(location.hash.slice(1)); } catch (err) { return; }
  const el = id && document.getElementById(id);
  if (el) el.scrollIntoView();
}

/* ---------- Stories ---------- */
function whenHtml(e) {
  if (!e.date) return `${e.year}`;
  const [, m, d] = e.date.split("-").map(Number);
  return `${e.year}<small>${MONTHS[m - 1]} ${d}</small>`;
}

function storyHtml(e) {
  const facts = [];
  if (e.people && e.people.length) facts.push(`People: ${esc(e.people.join(", "))}`);
  if (e.is_death && e.cause) facts.push(`Cause: ${esc(CAUSE_LABEL[e.cause] || e.cause)}`);
  const sources = (e.sources || []).map(s => `<li><a target="_blank" rel="noopener" href="${esc(s.url)}">${esc(s.label || "Source")}</a></li>`).join("");
  return `<article class="story" id="${esc(e.id)}">
    <div class="when">${whenHtml(e)}</div>
    <div>
      <h3>${esc(e.title)}</h3>
      ${e.record ? `<div class="stamp">${esc(e.record.label)}: ${esc(e.record.value)}</div>` : ""}
      <p>${esc(e.summary)}</p>
      <details><summary>${e.disputed ? "Sources, and where they disagree" : "Sources"}</summary>
        ${e.note ? `<p>${esc(e.note)}</p>` : ""}
        ${facts.length ? `<p>${facts.join("<br>")}</p>` : ""}
        <ul>${sources}</ul></details>
    </div></article>`;
}

/* ---------- Page ---------- */
function sections() {
  if (view === "topic") {
    return CATS.map(c => ({ ...c, events: EVENTS.filter(e => e.category === c.id) }));
  }
  let from = -Infinity;
  return ERAS.map(era => {
    const events = EVENTS.filter(e => e.year > from && e.year <= era.to);
    from = era.to;
    return { ...era, events };
  });
}

function render() {
  const secs = sections().filter(s => s.events.length);
  const firstHeavy = secs.findIndex(s => s.heavy);
  document.querySelectorAll("[data-view]").forEach(b => {
    b.classList.toggle("on", b.dataset.view === view);
    b.setAttribute("aria-pressed", String(b.dataset.view === view));
  });
  $("toc").innerHTML = secs.map(s => `<li><a href="#${esc(s.id)}">${esc(s.short || s.label)}</a></li>`).join("");
  $("chapters").innerHTML = secs.map((s, i) => `
    ${i === firstHeavy ? `<p class="pause">The chapters below are about serious injuries and deaths.</p>` : ""}
    <section class="chapter" id="${esc(s.id)}"><h2>${esc(s.label)}</h2>
      ${s.blurb ? `<p class="blurb">${esc(s.blurb)}</p>` : ""}
      ${s.events.map(storyHtml).join("")}</section>`).join("");

  // The two exhibits are live nodes from history.html, set back in place
  // after each redraw so the wedge keeps its animation and listeners.
  const after = document.getElementById(WEDGE_AFTER);
  if (after) { after.after(wedge); wedge.hidden = false; }
  const wx = document.getElementById("weather_extremes");
  if (wx && wxFig.dataset.ready) { wx.append(wxFig); wxFig.hidden = false; }
  watchStories();
}

/* ---------- Year counter, contents list and laces ----------
   Each story ties its stitch as it comes up. The story being read (the last
   one above the 35% line) sets the year counter and marks its chapter. */
let laceSpy = null, stories = [], reading = null, asked = false;
$("year").innerHTML = "<i></i>".repeat(4);
[...$("year").children].forEach(r => { r.innerHTML = "0123456789".split("").map(n => `<b>${n}</b>`).join(""); });
function markReading() {
  asked = false;
  if (!stories.length) return;
  const line = innerHeight * 0.35;
  const now = stories.reduce((hit, s) => (s.el.getBoundingClientRect().top < line ? s : hit), stories[0]);
  if (now === reading) return;
  reading = now;
  [...String(now.year)].forEach((n, i) => { $("year").children[i].style.transform = `translateY(-${n}em)`; });
  const chapter = "#" + now.el.closest(".chapter").id;
  $("toc").querySelectorAll("a").forEach(a => {
    if (a.getAttribute("href") === chapter) a.setAttribute("aria-current", "true");
    else a.removeAttribute("aria-current");
  });
}
addEventListener("scroll", () => { if (!asked) { asked = true; requestAnimationFrame(markReading); } }, { passive: true });
function watchStories() {
  if (laceSpy) laceSpy.disconnect();
  const years = new Map(EVENTS.map(e => [e.id, e.year]));
  stories = [...document.querySelectorAll(".story")].map(el => ({ el, year: years.get(el.id) }));
  reading = null;
  markReading();
  if (OPS.calm) return;
  stories.forEach(s => s.el.classList.add("wait"));
  laceSpy = OPS.onSeen(stories.map(s => s.el), el => el.classList.remove("wait"), "0px 0px -14% 0px");
}

/* ---------- Opening: laces to whole ball ---------- */
OPS.scene({
  el: $("scene"),
  draw(p, ctx, w, h, seen) {
    const box = $("scene").querySelector(".stage"), W = box.clientWidth, H = seen, all = box.clientHeight, small = W < 760;
    const t = OPS.ease(p / 0.95), out = OPS.clamp((p - 1) / 0.4);
    // Start zoomed in until the leather fills the stage, end as a ball beside the words.
    // On a phone the ball stands on end so more of the laces fit.
    const near = small ? Math.max(W / 145, all / 290) : Math.max(W, all * 1.4) / 190, far = Math.min(small ? W * 0.86 : W * 0.44, H * (small ? 0.62 : 0.9)) / 600;
    const s = near * (far / near) ** t, x = OPS.lerp(W * (small ? 0.55 : 0.5), small ? W * 0.5 : W * 0.72, t), y = OPS.lerp(H * (small ? 0.9 : 0.62), small ? H * 0.7 : H * 0.5, t);
    $("ball").querySelector(".band").style.opacity = OPS.clamp((t - 0.2) / 0.3); // the stripes would cross the title up close
    $("ball").setAttribute("transform", `translate(${x} ${y - out * 30}) rotate(${OPS.lerp(small ? -84 : -8, -38 - out * 25, t)}) scale(${s})`);
  },
});

/* ---------- Weather since 2002 (data/weather_records.json) ---------- */
const WX_LABELS = {
  coldest: "Coldest", hottest: "Hottest", muggiest: "Muggiest", driest: "Driest",
  windiest: "Windiest", rainiest: "Rainiest", snowiest: "Snowiest",
};
function wxUnit(key, r) {
  if (key === "muggiest" || key === "driest") return `${r.humidity}%`;
  if (key === "windiest") return `${r.wind} mph`;
  if (key === "snowiest") return r.snow_inches != null ? `${r.snow_inches}"` : (r.condition || "Snow");
  if (key === "rainiest") return r.condition || "Rain";
  return `${r.temp}°F`;
}
function fillWeather(wr) {
  const keys = wr && wr.records ? Object.keys(WX_LABELS).filter(k => wr.records[k]) : [];
  if (!keys.length) return;
  $("wxCards").innerHTML = keys.map(k => {
    const r = wr.records[k], v = wxUnit(k, r), [y, m, d] = r.date.split("-").map(Number);
    return `<div class="card"><div class="n${/\d/.test(v) ? "" : " word"}">${esc(v)}</div>
      <div class="l">${WX_LABELS[k]}${r.caveat ? "*" : ""}</div>
      <div class="a">${esc(r.away)} @ ${esc(r.home)}<br>${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}</div></div>`;
  }).join("");
  const seasons = wr.seasons_used || [], fine = [];
  if (seasons.length) fine.push(`${wr.eligible_games.toLocaleString("en-US")} outdoor games, ${seasons[0]} through ${seasons[seasons.length - 1]}.`);
  if (keys.some(k => wr.records[k].caveat)) fine.push("*We doubt this one. It's what the data says, but that's a hurricane, and it may be a typo in the original report.");
  $("wxFine").textContent = fine.join(" ");
  wxFig.dataset.ready = "1";
}

document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-view]");
  if (!b || b.dataset.view === view) return;
  view = b.dataset.view;
  render();
});
window.addEventListener("hashchange", goToHash);

boot();
