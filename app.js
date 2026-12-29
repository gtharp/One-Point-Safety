/* =========================================================
   One-Point Safety: front end
   Loads static JSON built by scripts/build_data.py (NFL, from
   nflverse play-by-play) or scripts/build_ncaa_data.py (college,
   from CollegeFootballData.com). No build step, no frameworks.
   The page picks the league: <body data-league="ncaa"> loads
   data/ncaa/*.json, anything else loads data/*.json.
   ========================================================= */

const $ = id => document.getElementById(id);
const LEAGUE = document.body.dataset.league === "ncaa" ? "ncaa" : "nfl";
const NCAA = LEAGUE === "ncaa";
const DATA = NCAA ? "data/ncaa/" : "data/";

/* ---------- League toggle (NFL | College) ----------
   The last league picked with the header toggle is remembered. A fresh
   visit to the NFL page (not arriving from another page on this site)
   by someone who last picked College goes straight to college.html. */
const LEAGUE_KEY = "ops-league";
function getLeaguePref() { try { return localStorage.getItem(LEAGUE_KEY); } catch (err) { return null; } }
function setLeaguePref(v) { try { localStorage.setItem(LEAGUE_KEY, v); } catch (err) {} }
(function leagueRedirect() {
  if (NCAA || getLeaguePref() !== "ncaa") return;
  let internal = false;
  try { internal = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (err) {}
  if (!internal) location.replace("college.html" + location.hash);
})();
document.addEventListener("click", ev => {
  const a = ev.target.closest("[data-league-link]");
  if (a) setLeaguePref(a.dataset.leagueLink);
});
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const SHORT_DAY = { Sunday: "Sun", Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TIER_RANK = { wild: 3, rare: 2, uncommon: 1 };
const TIER_NAME = { 3: "Wild", 2: "Rare", 1: "Uncommon" };
const LBL = { td: "Touchdown", fg: "Field goal", safety: "Safety", pen: "Penalty", inj: "Injury", int: "Interception", fum: "Fumble lost", sack: "Sack", odd: "Notable play" };
const METRICS = [
  ["td", "Touchdowns"], ["fg", "Field goals"], ["safety", "Safeties"], ["pen", "Penalties"],
  ["inj", NCAA ? "Injuries (AP Top 25 games)" : "Injuries"], ["int", "Interceptions"], ["fum", "Fumbles lost"], ["sack", "Sacks"],
];

let META = null, GAMES = [], EVENTS = [], ODD = {}, RARE_PEN = {}, PEN_HIST = {}, ODD_HIST = {}, PEN_SEASON = {}, GAMES_BY_ID = new Map(), EVENTS_BY_GAME = new Map(), WEATHER = null;
let FEED = [];
const PEN_SORTS = ["count_desc", "count_asc", "common", "rare"];
function getPenSort() { try { const v = localStorage.getItem("ops-pen-sort"); return PEN_SORTS.includes(v) ? v : "count_desc"; } catch (err) { return "count_desc"; } }
function setPenSort(v) { try { localStorage.setItem("ops-pen-sort", v); } catch (err) {} }
let oddBoardEmpty = false;
const LOG_STEP = 40, LOG_AUTO = 5; // the log loads this many rows at a time, and this many times before it waits for a tap
const S = { scope: "season", week: 1, day: "all", type: null, sub: null, odd: null, game: null, ap: false, penSort: getPenSort(), feedAll: false, penAll: false };

/* ---------- Load ---------- */
async function loadJSON(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function boot() {
  try {
    META = await loadJSON(DATA + "meta.json");
  } catch (err) {
    $("loading").textContent = "Couldn't load season data. Try again shortly.";
    return;
  }
  if (!META.has_data) {
    $("loading").hidden = true;
    $("offseason").hidden = false;
    return;
  }
  const [games, events, oddities, weather, rarity] = await Promise.all([
    loadJSON(DATA + "games.json"),
    // College splits events into one file per week (meta.event_files);
    // the NFL side keeps a single events.json.
    META.event_files
      ? Promise.all(META.event_files.map(f => loadJSON(DATA + f))).then(parts => parts.flat())
      : loadJSON(DATA + "events.json"),
    loadJSON(DATA + "oddities.json"),
    NCAA ? Promise.resolve(null) : loadJSON(DATA + "weather.json").catch(() => null), // no weather for college
    // Historical rates for every penalty type (scripts/build_rarity.py,
    // scripts/build_ncaa_rarity.py). Optional: the page works without it.
    loadJSON(DATA + "rarity.json").catch(() => null),
  ]);
  PEN_HIST = (rarity && rarity.penalties) || {};
  ODD_HIST = (rarity && rarity.oddities) || {};
  WEATHER = weather;
  GAMES = games;
  GAMES_BY_ID = new Map(GAMES.map(g => [g.id, g]));
  EVENTS = events;
  EVENTS.forEach(e => { e.g = GAMES_BY_ID.get(e.game_id) || null; });
  EVENTS = EVENTS.filter(e => e.g);
  // Clicks look events up by position (EVENTS[id]), so number them by
  // position after concatenating/filtering.
  EVENTS.forEach((e, i) => { e.id = i; });
  // Per-game index: college has ~7x the NFL's games, so per-game lookups
  // shouldn't rescan every event.
  EVENTS.forEach(e => {
    if (!EVENTS_BY_GAME.has(e.game_id)) EVENTS_BY_GAME.set(e.game_id, []);
    EVENTS_BY_GAME.get(e.game_id).push(e);
  });

  oddities.oddities.forEach(o => { ODD[o.id] = o; });
  RARE_PEN = oddities.rare_penalties || {};
  EVENTS.forEach(e => {
    if (e.type !== "pen") return;
    const p = e.penalty_type || "Penalty (unspecified)";
    PEN_SEASON[p] = (PEN_SEASON[p] || 0) + 1;
  });

  S.week = META.current_week;
  $("loading").hidden = true;
  $("layout").hidden = $("controlbar").hidden = false;
  $("updated").textContent = `Data updated ${fmtUpdated(META.last_updated)} · ${META.season} season`;

  renderWeather();
  render();
  startScene();
  watchSections();
}

/* ---------- Pinned scene ----------
   The NFL page walks through the latest week's oddest plays on a drawn
   field (field.js). College sorts every flag of the season (flags.js),
   then lists its latest oddest plays. All numbers come from the data. */
const num = n => n.toLocaleString("en-US");
const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const kickLen = e => +((e.detail.match(/(\d+) (?:yard|Yd) field goal/i) || [])[1] || 0);
const headline = e => (primaryOddityId(e) === "fg_60" && kickLen(e) ? `${kickLen(e)}-yard field goal` : titleOf(e));

// The oddest plays of a week, one per kind; the longest kick wins a tie.
function oddest(wk, max) {
  const out = [];
  EVENTS.filter(e => e.g.week === wk && e.tier)
    .sort((a, b) => b.tier - a.tier || kickLen(b) - kickLen(a) || b.id - a.id)
    .forEach(e => { if (out.length < max && !out.some(p => titleOf(p) === titleOf(e))) out.push(e); });
  return out;
}
const playMeta = e => `${gameName(e.g)} · ${gDate(e.g)} · ${qShort(e.qtr)} ${clock(e.clock_secs)}`;

function startScene() {
  const played = GAMES.filter(g => g.final);
  if (!$("scene") || !played.length) return;
  const wk = Math.max(...played.map(g => g.week)), all = GAMES.filter(g => g.week === wk);
  const label = /^Week/.test(wkName(wk)) ? wkName(wk) : `the ${wkName(wk).toLowerCase()}`;
  $("openWeek").hidden = false;
  $("openWeek").dataset.week = wk;
  $("openWeek").textContent = `All ${/^Week/.test(wkName(wk)) ? wkName(wk) : wkName(wk).toLowerCase()} plays`;
  (NCAA ? collegeScene : nflScene)(wk, all, label);
}

function nflScene(wk, all, label) {
  const done = all.filter(g => g.final).length, ev = EVENTS.filter(e => e.g.week === wk);
  const picks = oddest(wk, 5);
  // A thin week (early playoffs) borrows from the weeks before it.
  for (let w = wk - 1; picks.length < 3 && w >= META.weeks[0]; w--) {
    oddest(w, 5).forEach(e => { if (picks.length < 3 && !picks.some(p => titleOf(p) === titleOf(e))) picks.push(e); });
  }
  $("introTitle").textContent = wkName(wk);
  $("introText").textContent = `${done < all.length ? `${done} of ${count(all.length, "game", "games")} finished` : count(done, "game", "games")}, ` +
    `${count(ev.filter(e => e.type === "pen").length, "flag", "flags")}, ${count(ev.filter(e => e.tier).length, "odd play", "odd plays")}.`;
  $("caps").insertAdjacentHTML("beforeend", picks.map(e => `<div class="cap"><span class="tier t${e.tier}">${TIER_NAME[e.tier]}</span>
    <h3>${esc(headline(e))}</h3><p class="d">${esc(e.detail)}</p><p class="m">${playMeta(e)}</p>
    <div class="actions"><button class="btn" data-e="${e.id}">Details and replay</button></div></div>`).join(""));
  Field.scene($("scene"), picks);
}

function collegeScene(wk, all, label) {
  const sum = Flags.summarize(EVENTS, wkName), total = sum.pens.length;
  if (!total) return;
  const [topWk, topN] = sum.weeks.reduce((a, b) => (b[1] > a[1] ? b : a)), [topType, topTypeN] = sum.types[0];
  const rareN = sum.rare.reduce((a, x) => a + x[1], 0);
  const cap = (h, p) => `<div class="cap"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`;
  $("introTitle").textContent = `${num(total)} flags`;
  $("introText").textContent = `Every penalty in FBS this season, one square each.`;
  $("caps").insertAdjacentHTML("beforeend",
    cap(`${wkName(topWk)} had the most`, `${count(topN, "flag", "flags")} in ${count(GAMES.filter(g => g.week === topWk && g.final).length, "game", "games")}.`) +
    cap(`${topType} leads`, `Called ${num(topTypeN)} times, ${Math.round(topTypeN / total * 100)}% of all flags.${rareN ? " The white squares are the rare types." : ""}`) +
    (rareN ? cap(count(rareN, "rare flag", "rare flags"), `None of these was called more than ${count(sum.rare[0][1], "time", "times")} all season.`) : "") +
    `<div class="cap wide"><h3>Oddest of ${esc(label)}</h3><ul class="picks">${oddest(wk, 4).map(e => `<li><button data-e="${e.id}"><b>${esc(headline(e))}</b>
      <span class="tier t${e.tier}">${TIER_NAME[e.tier]}</span><span class="m">${playMeta(e)}</span></button></li>`).join("")}</ul></div>`);
  Flags.scene($("scene"), sum);
}

/* Totals roll up and penalty bars grow the first time they come into view,
   and the play log fetches its next rows as you get near the end of it. */
function watchSections() {
  const secs = [...document.querySelectorAll("main section")];
  if (!OPS.still) document.querySelector(".a-pen").classList.add("wait");
  OPS.onSeen(secs, s => { s.classList.remove("wait"); s.querySelectorAll(".card .n:not(.word), .tile .n").forEach(OPS.countUp); });
  new IntersectionObserver(es => { if (es[0].isIntersecting) autoLog(); }, { rootMargin: "0px 0px 500px 0px" }).observe($("moreLog"));
}

function fmtUpdated(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/* ---------- Helpers ---------- */
const rk = r => (r ? `#${r} ` : "");
const gameName = g => `${rk(g.away_rank)}${g.away} @ ${rk(g.home_rank)}${g.home}`;
const wkName = w => (META.week_labels && META.week_labels[w]) || `Week ${w}`;
const wkShort = w => (META.week_labels && META.week_labels[w]) || `Wk ${w}`;
const clock = s => (s == null ? "" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const qShort = q => (q == null ? "" : q >= 5 ? (q === 5 ? "OT" : `OT${q - 4}`) : "Q" + q);
const qLong = q => (q == null ? "" : q >= 5 ? (q === 5 ? "Overtime" : `Overtime ${q - 4}`) : ["1st", "2nd", "3rd", "4th"][q - 1] + " quarter");

function parseDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function gDate(g) {
  const d = parseDate(g.date);
  return `${SHORT_DAY[g.weekday] || g.weekday} ${MON[d.getMonth()]} ${d.getDate()}`;
}
function finalScore(g) {
  return g.final ? `${g.away} ${g.away_score}, ${g.home} ${g.home_score}` : "Not yet final";
}

const gIn = g => S.scope === "season" || (g.week === S.week && (S.day === "all" || g.weekday === S.day));
const inScope = e => e.g && gIn(e.g) && (S.game === null || e.game_id === S.game);
const matchesTypeSub = e => (!S.type || e.type === S.type) && (!S.sub || e.penalty_type === S.sub);
const matchesOdd = e => !S.odd || (S.odd === "rare_pen" ? e.rare_penalty : e.oddity_ids.includes(S.odd));
const matchesAp = e => !S.ap || e.ap_top25;
const hasActiveFilter = () => !!(S.type || S.sub || S.odd || S.game !== null || S.ap);

function primaryOddityId(e) {
  if (!e.oddity_ids || !e.oddity_ids.length) return null;
  return e.oddity_ids.reduce((best, id) => {
    const t = TIER_RANK[ODD[id]?.tier] || 0;
    const bt = best == null ? -1 : TIER_RANK[ODD[best]?.tier] || 0;
    return t > bt ? id : best;
  }, null);
}
function titleOf(e) {
  const oid = primaryOddityId(e);
  if (oid && ODD[oid]) return ODD[oid].label;
  if (e.type === "pen") return e.penalty_type || "Penalty";
  return LBL[e.type] || "Notable play";
}
function whyOf(e) {
  const oid = primaryOddityId(e);
  if (oid && ODD[oid]) return ODD[oid].why;
  if (e.rare_penalty) return (RARE_PEN[e.penalty_type] && RARE_PEN[e.penalty_type].why) || "Called only a handful of times this season.";
  return "";
}
function rarityOf(e) {
  const oid = primaryOddityId(e);
  // oddities.json carries rarity once the daily build has merged it; read
  // rarity.json directly as well, so new numbers show up even when the
  // daily job isn't running (the college offseason).
  const r = oid ? (ODD[oid].rarity || ODD_HIST[oid])
    : e.rare_penalty ? (RARE_PEN[e.penalty_type]?.rarity || PEN_HIST[e.penalty_type]) : null;
  if (!r) return "No past seasons counted for this one yet.";
  return `About ${r.avg_per_season} per season (last ${r.seasons} seasons${NCAA ? ", all of FBS" : ""})`;
}

/* ---------- Header ---------- */
function renderHeader() {
  const gs = GAMES.filter(gIn);
  $("scope").innerHTML = ["season", "week"].map(k =>
    `<button data-scope="${k}" class="${S.scope === k ? "on" : ""}">${k === "season" ? "Season" : "Week"}</button>`
  ).join("");
  const weeks = META.weeks;
  const minWk = weeks[0], maxWk = weeks[weeks.length - 1];
  $("wknav").hidden = $("days").hidden = S.scope !== "week";
  $("wkLabel").textContent = wkName(S.week);
  $("wkPrev").disabled = S.week <= minWk;
  $("wkNext").disabled = S.week >= maxWk;

  const daysPresent = [];
  GAMES.filter(g => g.week === S.week).forEach(g => { if (!daysPresent.includes(g.weekday)) daysPresent.push(g.weekday); });
  $("days").innerHTML = [["all", "All days"], ...daysPresent.map(w => [w, SHORT_DAY[w] || w])]
    .map(([k, l]) => `<button class="chip ${S.day === k ? "on" : ""}" data-day="${esc(k)}">${esc(l)}</button>`).join("");

  if (S.scope === "season") {
    $("subline").textContent = `${META.season} season · Weeks ${minWk}–${maxWk} · ${GAMES.length} games`;
  } else {
    const wk = GAMES.filter(g => g.week === S.week);
    const first = wk[0], last = wk[wk.length - 1];
    $("subline").textContent = first ? `${wkName(S.week)} · ${gDate(first)} to ${gDate(last)} · ${gs.length} games` : wkName(S.week);
  }
  if ($("apOnly")) { $("apOnly").classList.toggle("on", S.ap); $("apOnly").setAttribute("aria-pressed", String(S.ap)); }

  $("resetAll").hidden = !hasActiveFilter();
}

/* ---------- Oddities ---------- */
function oddCard(e) {
  const t = e.tier || 0;
  return `<button class="ocard k${t}" data-e="${e.id}">
    <span class="tier t${t}">${TIER_NAME[t] || ""}</span>
    <div class="tt">${esc(titleOf(e))}</div>
    <div class="d">${esc(e.detail)}</div>
    <div class="m">${gameName(e.g)} · ${gDate(e.g)} · ${qShort(e.qtr)} ${clock(e.clock_secs)} · ${esc(e.team || "")}</div></button>`;
}

function renderOdd() {
  // Board tiles respect the type/penalty filter (so clicking "Safeties" in
  // League totals narrows these too) but not S.odd itself, so all tiles
  // stay clickable to switch the selection rather than disappearing.
  const ev = EVENTS.filter(e => inScope(e) && matchesTypeSub(e) && matchesAp(e) && (e.oddity_ids.length || e.rare_penalty));
  const counts = {};
  ev.forEach(e => {
    e.oddity_ids.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
    if (e.rare_penalty) counts.rare_pen = (counts.rare_pen || 0) + 1;
  });
  const tierOfKey = k => (k === "rare_pen" ? 2 : TIER_RANK[ODD[k].tier]);
  const labelOfKey = k => (k === "rare_pen" ? "Rare penalties" : ODD[k].label);
  const keys = Object.keys(counts).sort((a, b) => tierOfKey(b) - tierOfKey(a) || counts[a] - counts[b]);

  oddBoardEmpty = keys.length === 0;
  $("oddCount").textContent = `${num(ev.length)} this ${S.scope === "season" ? "season" : S.day === "all" ? "week" : "day"}`;
  $("board").innerHTML = keys.length ? keys.map(k => {
    const t = tierOfKey(k);
    return `<button class="tile k${t} ${S.odd === k ? "on" : ""}" data-o="${k}"><span class="tier t${t}">${TIER_NAME[t]}</span>
      <div class="n">${num(counts[k])}</div><div class="l">${esc(labelOfKey(k))}</div></button>`;
  }).join("") : `<div class="empty">Nothing odd matches that filter. Every play is in the log.</div>`;

  FEED = ev.filter(matchesOdd).sort((a, b) => (b.tier || 0) - (a.tier || 0) || b.id - a.id);
  const lim = S.feedAll ? FEED.length : 6;
  $("feed").innerHTML = FEED.length ? FEED.slice(0, lim).map(oddCard).join("") : `<div class="empty">None yet.</div>`;
  $("moreFeed").hidden = FEED.length <= 6;
  $("moreFeed").textContent = S.feedAll ? "Show fewer" : `Show all ${FEED.length}`;

  renderWaiting();
}

function renderWaiting() {
  const waiting = Object.values(ODD).filter(o => o.tier === "wild" && o.count === 0).map(o => o.label);
  $("waiting").textContent = waiting.length ? `Not seen yet this season: ${waiting.join(", ")}.` : "";
}

let tvIdx = 0;
function renderFeatured() {
  if (!FEED.length) { $("featured").innerHTML = ""; return; }
  const e = FEED[tvIdx % FEED.length], t = e.tier || 0;
  $("featured").innerHTML = `<div class="big k${t}"><span class="tier t${t}">${TIER_NAME[t]} · ${tvIdx % FEED.length + 1} of ${FEED.length}</span>
    <div class="tt">${esc(titleOf(e))}</div><div class="d">${esc(e.detail)}</div>
    <div class="m">${gameName(e.g)} · ${gDate(e.g)} · ${qLong(e.qtr)}, ${clock(e.clock_secs)} · ${esc(e.team || "")}</div></div>`;
}

/* ---------- Totals ---------- */
function renderCards() {
  const ev = EVENTS.filter(inScope);
  const nG = S.game !== null ? 1 : (GAMES.filter(gIn).length || 1);
  $("cards").innerHTML = METRICS.map(([k, label]) => {
    const n = ev.filter(e => e.type === k).length;
    return `<button class="card ${S.type === k && !S.sub ? "on" : ""}" data-t="${k}"><div class="n">${num(n)}</div>
      <div class="l">${label}</div><div class="a">${(n / nG).toFixed(n && n / nG < 0.1 ? 2 : 1)} per game</div></button>`;
  }).join("");
}

/* ---------- Weather ---------- */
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
function wxCard(key, r) {
  return `<button class="card" data-gf="${esc(r.game_id)}"><div class="n${/\d/.test(wxUnit(key, r)) ? "" : " word"}">${esc(wxUnit(key, r))}</div>
    <div class="l">${WX_LABELS[key]}</div><div class="a">${esc(gameName({ away: r.away, home: r.home }))} · ${wkShort(r.week)}</div></button>`;
}
function renderWeather() {
  const sec = $("wxSec");
  if (!sec) return;
  if (!WEATHER || !WEATHER.records || !Object.values(WEATHER.records).some(Boolean)) { sec.hidden = true; return; }
  sec.hidden = false;
  const r = WEATHER.records;
  const order = ["coldest", "hottest", "muggiest", "driest", "windiest", "rainiest", "snowiest"];
  $("wxCards").innerHTML = order.filter(k => r[k]).map(k => wxCard(k, r[k])).join("");
  $("wxNote").textContent = `From the ${WEATHER.eligible_games} outdoor games with a weather report so far.${r.snowiest ? "" : " No snow in them yet."}`;
}

/* ---------- Penalties ----------
   Four sorts: by how many times each type was called in the current
   scope (high->low, low->high), or by how common the type is in general
   (common->rare, rare->common). "How common" is a calls-per-game rate
   that doesn't change with the scope, from the league's rarity.json
   (past seasons; college entries carry their own per_game rate since
   FBS season sizes vary), falling back to this season's rate for a type
   with no history. Tags: RARE is the build script's dynamic
   rare set (same one the Oddities board uses); COMMON is anything called
   at least COMMON_PER_GAME times per game (~100 a season in the NFL). */
const COMMON_PER_GAME = 0.35;
const PEN_LIMIT = 14;
const NFL_GAMES_PER_SEASON = 272;
function penRate(p) {
  const h = PEN_HIST[p];
  if (h && h.per_game != null) return h.per_game;
  if (h && h.avg_per_season != null) return h.avg_per_season / NFL_GAMES_PER_SEASON;
  const played = GAMES.filter(g => g.final).length || GAMES.length || 1;
  return (PEN_SEASON[p] || 0) / played;
}
function penTag(p) {
  if (RARE_PEN[p]) return `<span class="rare" title="Called only a handful of times this season">Rare</span>`;
  const r = penRate(p);
  if (r >= COMMON_PER_GAME) {
    const per = PEN_HIST[p] ? `about ${Math.round(PEN_HIST[p].avg_per_season)} a season (last ${PEN_HIST[p].seasons} seasons)` : `about ${r.toFixed(1)} a game this season`;
    return `<span class="common" title="Called ${per}">Common</span>`;
  }
  return "";
}
function renderPen() {
  const counts = {};
  EVENTS.filter(e => inScope(e) && e.type === "pen").forEach(e => {
    const p = e.penalty_type || "Penalty (unspecified)";
    counts[p] = (counts[p] || 0) + 1;
  });
  const byName = (a, b) => a[0].localeCompare(b[0]);
  const cmp = {
    count_desc: (a, b) => b[1] - a[1] || byName(a, b),
    count_asc: (a, b) => a[1] - b[1] || byName(a, b),
    common: (a, b) => penRate(b[0]) - penRate(a[0]) || b[1] - a[1] || byName(a, b),
    rare: (a, b) => penRate(a[0]) - penRate(b[0]) || a[1] - b[1] || byName(a, b),
  }[S.penSort] || ((a, b) => b[1] - a[1]);
  const rows = Object.entries(counts).sort(cmp);
  const max = Math.max(1, ...rows.map(r => r[1]));
  $("penSort").value = S.penSort;
  // Long tail stays folded, except on the big screen where the panel scrolls.
  const all = S.penAll || document.body.classList.contains("tv") || rows.length <= PEN_LIMIT + 3;
  const shown = all ? rows : rows.filter(([p], i) => i < PEN_LIMIT || p === S.sub);
  $("morePen").hidden = rows.length <= PEN_LIMIT + 3 || document.body.classList.contains("tv");
  $("morePen").textContent = S.penAll ? "Show fewer" : `Show all ${rows.length}`;
  $("penalties").innerHTML = rows.length ? shown.map(([p, n]) => `
    <button class="pen ${S.sub === p ? "on" : ""}" data-s="${esc(p)}"><div><div class="name">${esc(p)}${penTag(p)}</div>
    <div class="bar" style="width:${Math.max(3, n / max * 100)}%"></div></div><div class="ct">${num(n)}</div></button>`).join("")
    : `<div class="empty">No flags.</div>`;
}

/* ---------- Play log ----------
   Season view runs newest week first with a heading per week. Rows load in
   steps as you scroll; after LOG_AUTO steps a button takes over, so the
   footer stays reachable. */
let LOG = [], logShown = 0, logAuto = 0;
function renderLog() {
  LOG = EVENTS.filter(e => inScope(e) && matchesTypeSub(e) && matchesOdd(e) && matchesAp(e));
  const byWeek = S.scope === "season" && S.game === null;
  if (byWeek) LOG.sort((a, b) => b.g.week - a.g.week || a.id - b.id);

  const tags = [];
  if (S.ap) tags.push("AP Top 25");
  if (S.odd) tags.push(S.odd === "rare_pen" ? "Rare penalties" : ODD[S.odd].label);
  else if (S.type) tags.push(S.sub || METRICS.find(m => m[0] === S.type)[1]);
  if (S.game !== null) { const g = GAMES_BY_ID.get(S.game); if (g) tags.push(gameName(g)); }

  $("filterbar").innerHTML = `${count(LOG.length, "play", "plays")}${tags.map(t => ` <span class="tag">${esc(t)}</span>`).join("")}${tags.length ? ` <button class="linkbtn" id="clear">Clear</button>` : ". Tap any total, play, penalty or game to narrow this down."}`;
  $("log").innerHTML = "";
  logShown = 0; logAuto = 0;
  moreLog(true);
}
function moreLog(first) {
  const byWeek = S.scope === "season" && S.game === null, from = logShown;
  logShown = Math.min(LOG.length, logShown + LOG_STEP);
  $("log").insertAdjacentHTML("beforeend", LOG.slice(from, logShown).map((e, i) => {
    const t = e.tier || 0, prev = LOG[from + i - 1];
    const head = byWeek && (!prev || prev.g.week !== e.g.week)
      ? `<h3 class="wkmark">${esc(wkName(e.g.week))}<small>${count(LOG.reduce((n, x) => n + (x.g.week === e.g.week), 0), "play", "plays")}</small></h3>` : "";
    return `${head}<button class="row${first ? "" : " new"}" style="--i:${Math.min(i, 14)}" data-e="${e.id}"><div class="a">${t ? `<span class="dot k${t}"></span>` : ""}<b>${esc(titleOf(e))}</b> · ${esc(e.detail)}</div>
      <div class="b">${gDate(e.g)} · ${gameName(e.g)} · ${qShort(e.qtr)} ${clock(e.clock_secs)} · ${esc(e.team || "")}${e.injury ? (NCAA ? " · approximate · AP Top 25 games only" : " · approximate") : ""}</div></button>`;
  }).join(""));
  $("moreLog").hidden = logShown >= LOG.length;
}
function autoLog() {
  if (logAuto >= LOG_AUTO || logShown >= LOG.length) return;
  logAuto++;
  moreLog();
  // Still near the end (a tall screen)? Keep going.
  requestAnimationFrame(() => { if (!$("moreLog").hidden && $("moreLog").getBoundingClientRect().top < innerHeight + 500) autoLog(); });
}

/* ---------- Games ---------- */
const WX_ORDER = ["coldest", "hottest", "muggiest", "driest", "windiest", "rainiest", "snowiest"];
function gameWeatherTags(gid) {
  if (!WEATHER || !WEATHER.records) return [];
  return WX_ORDER.filter(k => WEATHER.records[k] && WEATHER.records[k].game_id === gid).map(k => WX_LABELS[k]);
}

function renderGames() {
  // A game's "weirdness" counts both oddity-tagged plays and any season
  // weather record it holds (coldest, hottest, etc.) -- a game with 2
  // oddities that's also this season's coldest shows "3 odd," not 2.
  const evOf = gid => EVENTS_BY_GAME.get(gid) || [];
  const weird = gid => evOf(gid).reduce((s, e) => s + (e.tier || 0), 0) + gameWeatherTags(gid).length;
  let gs;
  if (S.scope === "season") {
    gs = GAMES.map(g => [g, weird(g.id)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map(x => x[0]);
    $("gamesTitle").textContent = "Weirdest games of the season";
  } else {
    gs = GAMES.filter(gIn);
    $("gamesTitle").textContent = "Games";
  }
  $("games").innerHTML = gs.map(g => {
    const ev = evOf(g.id);
    const c = t => ev.filter(e => e.type === t).length;
    const odd = ev.filter(e => e.tier);
    const wxTags = gameWeatherTags(g.id);
    const oddCount = odd.length + wxTags.length;
    const top = Math.max(0, ...odd.map(e => e.tier || 0), wxTags.length ? 1 : 0);
    const oddLabel = wxTags.length ? `${oddCount} odd (${wxTags.join(", ")})` : `${oddCount} odd`;
    const score = g.final ? `${g.away_score}–${g.home_score}` : "";
    return `<button class="game ${S.game === g.id ? "on" : ""}" data-g="${esc(g.id)}"><div class="teams">${gameName(g)}</div>
      <div class="score">${score}</div>
      <div class="meta">${S.scope === "season" ? `${wkShort(g.week)} · ` : ""}${gDate(g)} · ${g.kickoff_ct || ""} · ${c("td")} TD · ${c("pen")} flags${oddCount ? ` · <span class="tier t${top}">${esc(oddLabel)}</span>` : ""}</div></button>`;
  }).join("");
}

function render() {
  renderHeader(); renderOdd(); renderCards(); renderPen(); renderLog(); renderGames();
  if (document.body.classList.contains("tv")) renderFeatured();
}

/* ---------- Detail sheet ---------- */
function openSheet(e) {
  const g = e.g, t = e.tier || 0, why = whyOf(e), d = parseDate(g.date);
  const title = titleOf(e);
  const q = `${g.away} vs ${g.home}${NCAA ? " football" : ""} ${title} ${MON[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
  $("sheet").innerHTML = `<button class="x" id="sheetClose" aria-label="Close">×</button>
    <span class="tier ${t ? "t" + t : ""}">${t ? TIER_NAME[t] : LBL[e.type]}</span>
    <h3>${esc(title)}</h3><div class="d">${esc(e.detail)}</div>
    <dl class="kv">
      <dt>Game</dt><dd>${gameName(g)} · final ${esc(finalScore(g))}</dd>
      <dt>Date</dt><dd>${gDate(g)} · ${wkName(g.week)} · kickoff ${g.kickoff_ct || "TBD"}</dd>
      ${g.notes ? `<dt>Note</dt><dd>${esc(g.notes)}</dd>` : ""}
      <dt>When</dt><dd>${qLong(e.qtr)}${e.clock_secs != null ? `, ${clock(e.clock_secs)} left` : ""}</dd>
      ${e.team ? `<dt>Team</dt><dd>${esc(e.team)}</dd>` : ""}
      ${e.players.length ? `<dt>Players</dt><dd>${esc(e.players.join(", "))}</dd>` : ""}
      ${t ? `<dt>How rare</dt><dd>${esc(rarityOf(e))}</dd>` : ""}
    </dl>
    ${why ? `<div class="why"><b>Why it's odd:</b> ${esc(why)}</div>` : ""}
    <div class="actions">
      <a class="btn pri" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(q + " replay")}">Find the replay</a>
      <a class="btn" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}">Search YouTube</a>
      <button class="btn" data-gf="${esc(g.id)}">All plays this game</button>
    </div>
    ${e.injury ? `<div class="note">We spot injuries from the play-by-play text, so this may miss a few or catch a few extra.${NCAA ? " College injuries are only tracked in games involving an AP Top 25 team." : ""}</div>` : ""}`;
  $("sheet").classList.add("open"); $("scrim").classList.add("open");
}
function closeSheet() { $("sheet").classList.remove("open"); $("scrim").classList.remove("open"); }

/* ---------- Big-screen mode ---------- */
let tvTimer = null;
function setTV(on) {
  document.body.classList.toggle("tv", on); document.documentElement.classList.toggle("tvroot", on);
  $("tvBtn").textContent = on ? "Exit big screen" : "Big screen";
  clearInterval(tvTimer);
  renderPen();
  if (on) {
    try { const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
    tvIdx = 0; renderFeatured(); tvTimer = setInterval(() => { tvIdx++; renderFeatured(); }, 8000);
  } else if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); }
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && document.body.classList.contains("tv")) setTV(false); });

/* ---------- Clicks ---------- */
document.addEventListener("click", ev => {
  const t = ev.target.closest("[data-scope],[data-wk],[data-day],[data-t],[data-s],[data-g],[data-o],[data-e],[data-gf],#openWeek,#morePen,#apOnly,#clear,#resetAll,#moreLog,#moreFeed,#tvBtn,#sheetClose,#scrim");
  if (!t) return;
  const d = t.dataset;
  if (d.e !== undefined) { openSheet(EVENTS[+d.e]); return; }
  if (t.id === "sheetClose" || t.id === "scrim") { closeSheet(); return; }
  if (t.id === "tvBtn") { setTV(!document.body.classList.contains("tv")); return; }
  if (t.id === "moreLog") { logAuto = LOG_AUTO; moreLog(); return; }
  if (t.id === "moreFeed") { S.feedAll = !S.feedAll; renderOdd(); return; }
  if (d.gf !== undefined) {
    S.game = d.gf; S.type = S.sub = S.odd = null;
    const g = GAMES_BY_ID.get(S.game);
    if (g && !gIn(g)) { S.scope = "week"; S.week = g.week; S.day = "all"; }
    closeSheet(); render(); $("logSec").scrollIntoView({ behavior: "smooth" }); return;
  }
  if (t.id === "morePen") { S.penAll = !S.penAll; renderPen(); return; }
  if (t.id === "openWeek") {
    S.scope = "week"; S.week = +d.week; S.day = "all"; S.type = S.sub = S.odd = null; S.game = null;
    S.feedAll = false; render(); $("layout").scrollIntoView({ behavior: "smooth" }); return;
  }
  let drilledIn = false;
  if (d.scope) { S.scope = d.scope; S.game = null; }
  else if (d.wk) { S.week = Math.min(META.weeks[META.weeks.length - 1], Math.max(META.weeks[0], S.week + +d.wk)); S.day = "all"; S.game = null; }
  else if (d.day) { S.day = d.day; if (S.game !== null) { const g = GAMES_BY_ID.get(S.game); if (g && !gIn(g)) S.game = null; } }
  else if (d.t) { const same = S.type === d.t && !S.sub; S.type = same ? null : d.t; S.sub = null; S.odd = null; drilledIn = !same; }
  else if (d.s) { const same = S.sub === d.s; S.type = same ? null : "pen"; S.sub = same ? null : d.s; S.odd = null; drilledIn = !same; }
  else if (d.o) { S.odd = S.odd === d.o ? null : d.o; S.type = S.sub = null; }
  else if (d.g !== undefined) { S.game = S.game === d.g ? null : d.g; }
  else if (t.id === "apOnly") { S.ap = !S.ap; }
  else if (t.id === "clear" || t.id === "resetAll") { S.type = S.sub = S.odd = null; S.game = null; S.ap = false; }
  S.feedAll = false; tvIdx = 0;
  render();
  // Clicking a League total or penalty that isn't also an oddity leaves
  // the Oddities board empty while the plays it actually matched sit in
  // the log, well below League totals/Penalties -- jump straight there
  // instead of leaving a dead-looking gap up top.
  if (drilledIn && oddBoardEmpty) $("logSec").scrollIntoView({ behavior: "smooth" });
});
document.addEventListener("change", ev => {
  if (ev.target.id !== "penSort") return;
  S.penSort = PEN_SORTS.includes(ev.target.value) ? ev.target.value : "count_desc";
  setPenSort(S.penSort); renderPen();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

boot();
