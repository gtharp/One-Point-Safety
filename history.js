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

let CATS = [], EVENTS = [], view = "topic", spy = null;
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
    $("loading").textContent = "We couldn't open the history book. Try again in a minute.";
    return;
  }
  CATS = data.categories;
  EVENTS = data.events.slice().sort((a, b) => a.year - b.year || (a.date || "").localeCompare(b.date || ""));
  fillWeather(wr);
  $("loading").hidden = true;
  $("book").hidden = false;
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
    ${i === firstHeavy ? `<p class="pause">The last chapters are about serious injuries and deaths. They matter, and they're here when you want them. If tonight is for lighter reading, this is a good place to stop.</p>` : ""}
    <section class="chapter" id="${esc(s.id)}"><h2>${esc(s.label)}</h2>
      ${s.blurb ? `<p class="blurb">${esc(s.blurb)}</p>` : ""}
      ${s.events.map(storyHtml).join("")}</section>`).join("");

  // The two exhibits are live nodes from history.html, set back in place
  // after each redraw so the wedge keeps its animation and listeners.
  const after = document.getElementById(WEDGE_AFTER);
  if (after) { after.after(wedge); wedge.hidden = false; }
  const wx = document.getElementById("weather_extremes");
  if (wx && wxFig.dataset.ready) { wx.append(wxFig); wxFig.hidden = false; }
  watchChapters();
}

// Mark the chapter being read in the contents list.
function watchChapters() {
  if (spy) spy.disconnect();
  spy = new IntersectionObserver(entries => {
    const hit = entries.find(x => x.isIntersecting);
    if (!hit) return;
    $("toc").querySelectorAll("a").forEach(a => {
      if (a.getAttribute("href") === "#" + hit.target.id) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
  }, { rootMargin: "-25% 0px -70% 0px" });
  document.querySelectorAll(".chapter").forEach(c => spy.observe(c));
}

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
