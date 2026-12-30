# One-Point Safety

An NFL oddities tracker, named after the one-point safety — the rarest
scoring play in football. First and foremost it answers "how many of X
rare event happened this season, and where and when did each one happen?"
Stats dashboard second.

Live data, zero paid services: a GitHub Action pulls free [nflverse](https://github.com/nflverse/nflverse-data)
play-by-play data on a schedule, runs it through a set of oddity rules, and
commits small static JSON files. The site itself is plain HTML/CSS/vanilla
JS with no build step, served by GitHub Pages straight from this repo.

Not affiliated with the NFL. Play-by-play data from
[nflverse](https://github.com/nflverse/nflverse-data).

A second league, college football (NCAA FBS), lives at `college.html`,
built from the [CollegeFootballData.com](https://collegefootballdata.com) API.
See [College football](#college-football-ncaa-fbs) below.

## How it fits together

```
.github/workflows/update-data.yml   hourly check + manual trigger
            |
            v
scripts/build_data.py               downloads pbp + schedule + roster,
   (uses scripts/oddity_rules.py)   runs oddity rules, writes JSON
            |
            v
data/*.json                         committed back to the repo
            |
            v
index.html / app.js / field.js      fetches data/*.json, no build step
            |
            v
GitHub Pages                        serves the repo root as-is
```

`data/*.json` is itself part of the repo — the Action's only job is to
keep those files current and commit them when something changes. There's
no separate deploy step: whatever's on the served branch is what's live.

## Data files

Written by `scripts/build_data.py` into `data/`:

- **`meta.json`** — season, current week, last-updated timestamp,
  `has_data: false` if the season hasn't started yet.
- **`games.json`** — one entry per game: teams, week, weekday, date,
  kickoff time (converted to Central), score, stadium, roof.
- **`events.json`** — every "notable" play (not every snap): scores,
  turnovers, sacks, penalties, injury mentions, and anything matching an
  oddity rule. Each event carries its tier, matched oddity id(s), the
  play description, team, quarter/clock, and player names.
- **`oddities.json`** — the oddity catalog (id, tier, label, "why it's
  odd" copy, season count, and rarity once `rarity.json` exists) plus the
  dynamically-detected rare penalty types.
- **`totals.json`** — season- and week-level rollups, mainly for
  reference/debugging; the front end computes totals straight from
  `events.json` instead, since that supports any scope (day/game) without
  needing a separate pre-aggregated file for each.
- **`weather.json`** — this season's coldest/hottest/muggiest/driest/
  windiest/rainiest/snowiest outdoor games, parsed from nflverse's
  per-game weather text (temperature, humidity, wind, conditions).
- **`rarity.json`** *(generated separately, see below)* — real historical
  occurrence rates, merged into `oddities.json` on the next `build_data.py`
  run.
- **`weather_records.json`** *(generated separately, see below)* — the
  same records as `weather.json`, but across every season nflverse has
  weather data for (2002 onward), not just the current one.

### Weather

`weather.json` comes from a field most of this README doesn't otherwise
mention: nflverse's pbp `weather` column is a per-game free-text string
like `"Snow Showers, 3 to 5 inches expected. Temp: 33° F, Humidity: 91%,
Wind: SE 5 mph"`, present for every *outdoor* game back to the 2002
season (domes/closed roofs leave it blank — there's no "weather" to
record). `parse_weather_text()` in `build_data.py` pulls humidity out
with a regex, splits off the condition description, and ranks rain/snow
severity by keyword (`RAIN_SEVERITY`/`SNOW_SEVERITY`) since the field
almost never gives a quantitative rain amount and only sometimes gives
one for snow (`SNOW_INCHES_RE`). Temperature and wind come from nflverse's
`temp` and `wind` columns when filled, and from the text when they're
blank (`temp_and_wind()`): nflverse stopped filling those columns after
week 4 of 2026 while the text kept coming. `build_weather()` then picks a single
record holder per category among that scope's *outdoor* games only (domes
would make "coldest game" meaningless).

`scripts/build_weather_records.py` reuses that same parser against every
season since 2002 to compute the data-verified "since 2002" records
(`data/weather_records.json`) — a separate, occasional script for the
same reason `build_rarity.py` is: it downloads two dozen seasons of pbp,
which doesn't need to happen on a daily cron
(`.github/workflows/update-weather-records.yml` runs it yearly plus
manual dispatch). Run it by hand with:

```bash
python3 scripts/build_weather_records.py               # 2002 through last season
```

Nothing here reaches further back than 2002, since that's as far as
nflverse's weather field goes — nowhere close to the sport's actual
all-time extremes (the Ice Bowl, the Freezer Bowl, both well before even
nflverse's 1999 play-by-play starts). Those live in `data/history.json`'s
`weather_extremes` category instead, hand-researched the same way the
rest of that file is — see the History appendix section below. Any event
there can carry an optional `"record"` field (`{label, value}`, e.g.
`{"label": "Coldest game on record", "value": "-13°F"}`), which
`history.js` shows as a stamp on that story. The hand-researched stories
come first in the weather chapter, and the computed "since 2002" records
follow them as a supplement for the shorter, data-verified era.

One parsed value got flagged rather than trusted outright: a 2016
Steelers-Giants game's weather text reads "71 mph" wind, which is
low-end-hurricane-force and implausible for a game that was actually
played — almost certainly a transcription error somewhere upstream of
nflverse, not reality. Rather than silently drop or silently trust it,
`build_weather_records.py` attaches a `caveat` field when windiest exceeds
50mph, and the front end marks it with an asterisk and a footnote. If you
tune the plausibility threshold, keep that spirit: surface it, don't hide
it.

## Adding or tuning an oddity rule

Everything lives in `scripts/oddity_rules.py`. Each entry in the `ODDITIES`
list is:

```python
{
    "id": "fg_60",
    "tier": "rare",   # "wild" | "rare" | "uncommon"
    "label": "60+ yard field goal",
    "why": "Field goals from 60+ yards are made only a handful of times each season...",
    "detect": detect_fg_60,
}
```

`detect` is a function `(df, ctx) -> pandas boolean Series` aligned to the
play-by-play dataframe's index — True means that play is this oddity. Most
rules are a one-liner over nflverse's pbp columns, e.g.:

```python
def detect_fg_60(df, ctx):
    return (df["field_goal_result"] == "made") & (df["kick_distance"] >= 60)
```

`ctx["position_of"]` is a `gsis_id -> position` lookup built from that
season's weekly rosters, for rules that need player position (e.g. "QB
catches a pass").

To add a new one: write a `detect_*` function, add an entry to `ODDITIES`
with a tier and copy, and re-run the build script. Column names were
verified against the live 2026-season release and cross-checked against
2013 to confirm the schema is stable; check
[nflverse's data dictionary](https://nflreadr.nflverse.com/articles/dictionary_pbp.html)
before adding a rule that uses a column not already in use here.

Rare penalties aren't a fixed list — any `penalty_type` called
`RARE_PENALTY_MAX_SEASON_COUNT` times or fewer this season (currently 5)
is automatically flagged rare. Add flavor text for one in
`RARE_PENALTY_WHY`; anything rare without an entry there gets a generic
line.

### Penalties panel: sorting and Rare/Common tags

The "Penalties by type" panel has a sort menu with four orders, and the
last choice is remembered in `localStorage` (`ops-pen-sort`):

- **Most called / Fewest called**: by how many times each type was called
  in the current scope (season, week, day or game).
- **Common → rare / Rare → common**: by how common the type is in
  general, as calls per game. This doesn't change with the scope, so in a
  single week a normally rare foul still sorts as rare. The NFL uses the
  10-season average from `data/rarity.json`, and college uses the
  `per_game` rate in `data/ncaa/rarity.json` (the front end loads both
  directly). A type with no history, including every college type until
  the college rarity script has run, falls back to this season's rate.

Tags: **RARE** is the build script's dynamic rare set above (the same one
the Oddities board uses). **COMMON** is any type called at least
`COMMON_PER_GAME` (0.35, about 100 a season in the NFL) times per game;
hovering it shows the rate. Both constants are near the top of the
penalties block in `app.js`.

### Rules that are heuristics, not clean field filters

nflverse's play-by-play doesn't have a dedicated flag for every oddity
here. These are approximations, noted in case a rule needs retuning:

- **Multi-lateral TD** — pbp's lateral flags are binary per play, so a
  5-lateral chain looks the same as a single lateral in the flags alone.
  Detected instead by counting `"Lateral to"` occurrences in the play
  description.
- **Fake punt/FG touchdown** — no dedicated flag. Detected as a
  punt/FG-formation snap that turned into a pass or run (not an actual
  kick) and scored. Could misfire on an unusual formation note in the
  description.
- **QB catches a pass / non-QB throws a TD** — joins the passer/receiver
  ID against that season's weekly roster snapshot by position. A player
  not yet in the roster file that week (just signed, practice-squad call-up)
  could be missed.
- **One-point safety** — defined correctly (blocked PAT + `safety` flag)
  but, as far as we know, has never actually happened in an NFL game, so
  it's untested against a real example.
- **Injuries** — detected from `\binjured\b` in the play description, and
  labeled approximate in the UI. (Earlier draft matched on `"injur"`,
  which also caught the unrelated "Injury Update: X has returned to the
  game" notices — fixed to match only `"injured"`.)

## College football (NCAA FBS)

`college.html` is the college counterpart of the main page: same `app.js`
and `styles.css`, but `<body data-league="ncaa">` makes `app.js` load
`data/ncaa/*.json` instead of `data/*.json`, and a `body[data-league="ncaa"]`
block in `styles.css` swaps the green theme for light blue (light-blue
fills; a mid blue, `--accent-strong`, for selected buttons/chips: white
text on it is 5.97:1 in light mode and 5.65:1 in dark, both WCAG AA).
Both pages have an **NFL | College** toggle in the header. The last choice
is remembered in `localStorage`, and a fresh visit to the NFL page by
someone who last picked College goes straight to `college.html`. The
History page stays NFL-only and isn't linked from the college page.

Not affiliated with the NCAA or any school. College data from
[CollegeFootballData.com](https://collegefootballdata.com) (CFBD), used
under its free tier. FBS games only (games with at least one FBS team).

```
.github/workflows/update-ncaa-data.yml   hourly check + manual trigger
            |
            v
scripts/build_ncaa_data.py               CFBD API -> oddity rules -> JSON
   (uses scripts/ncaa_oddity_rules.py)
            |
            v
data/ncaa/*.json                         committed back to the repo
            |
            v
college.html / app.js / styles.css       fetches data/ncaa/*.json
```

The browser never calls the CFBD API; the page only reads the committed
JSON.

### Data files

`data/ncaa/` uses the same file names and JSON shapes as the NFL side
(`meta.json`, `games.json`, `oddities.json`, `totals.json`), with a few
differences:

- **events are split by week**: `data/ncaa/events/week-NN.json`, each a
  list in the same event shape as the NFL's `events.json`, listed in
  `meta.json`'s `event_files`. The page loads them all and concatenates
  them (and numbers `id`s by position), so the front end works the same
  either way. Split because FBS plays about 7x as many games: a full
  season is ~10 MB of events, and a single file would be rewritten in
  full by every daily commit, bloating git history. Now a run that only
  refetches this week rewrites only this week's file (older weeks change
  only in the rare case that a penalty type's "rare" flag flips).

- every game and event carries **`ap_top25`**: true if either team was in
  that week's AP Top 25 (the poll released before the game; bowls and the
  CFP use the last regular-season poll). Games also have `away_rank` /
  `home_rank`, conferences, and `notes` (bowl names etc.).
- `meta.json` has `week_labels` (postseason weeks show as "Postseason"
  rather than a week number) and `rare_penalty_threshold`.
- no `weather.json`. CFBD's weather data is Patreon-only, so the weather
  panel isn't on the college page.
- `rarity.json` comes from a separate script, `build_ncaa_rarity.py`
  (see "College rarity numbers" below). Its in-progress state lives in
  `cache/rarity_progress.json`.
- `data/ncaa/cache/` holds what the next run needs so it doesn't spend
  API calls refetching it: `teams.json` (FBS team/venue info, fetched once
  a season), `ap_polls.json` (every week's AP Top 25), and `weeks.json`
  (per-week fetch state plus per-game counts behind `totals.json`). Raw
  plays are never stored: the per-week event files double as the event
  store, so a run that only refetches this week keeps every earlier
  week's events from the previous run.

Size: events grow through the season (about 7 MB raw at week 10, ~10 MB
by the end of the bowls; GitHub Pages serves it gzip-compressed, ~1/7 of
that) and start over each new season.

### The API key

The CFBD API needs a key. **It is never written into this repo**: not in
code, config, `.env` files or commit messages. `build_ncaa_data.py` reads
it only from the `CFBD_API_KEY` environment variable and exits with a clear
message if it's missing.

- In GitHub Actions it comes from the repository secret `CFBD_API_KEY`
  (Settings → Secrets and variables → Actions), passed to the build step
  as `env: CFBD_API_KEY: ${{ secrets.CFBD_API_KEY }}`.
- Locally: `export CFBD_API_KEY=...` in your shell (get a free key at
  collegefootballdata.com), then run the script. Don't put it in a file
  inside the repo.

### Call budget

The free tier is **1,000 calls per calendar month**, shared with
CollegeBasketballData (which this site doesn't use). The pipeline is built
around that:

| Run | Calls |
| --- | --- |
| `/info` quota check (start of every run) | free |
| `/games?year&classification=fbs` (whole season's schedule + results) | 1 |
| `/plays?year&week` (one call per *week*, never per game), only for weeks whose completed games changed; daily cap 4 | 0–1 |
| `/rankings?year` (every week's polls), only on daily runs when a newer AP poll than the cached one is due (a week-N game has kicked off but the cache only has polls through N-1; in the postseason, a check every 3 days for the final regular-season poll) | ~1 a week |
| `/teams/fbs` only when `cache/teams.json` is missing or from another season | ~1 a year |

A daily run is typically 1–2 calls (3 on the day a new poll is due); the
in-season weekend runs (Sun 04:30 and 08:30 UTC, `--mode weekend`)
refetch only the current week and never fetch rankings, so 1–2 calls each.
That's roughly 70–80 calls a month in season. The daily schedule only runs
August through January, so the offseason costs nothing (use **Run
workflow** if something needs refreshing then).
Every response's `X-CallLimit-Remaining` header is logged, there's a hard
ceiling of 10 calls per run, and if `/info` reports fewer than 100 calls
left the run keeps the existing data and exits without spending anything.

The daily update is due at 12:00 UTC (Aug–Jan); see
[When updates run](#when-updates-run). Every job does a `git pull --rebase`
before pushing in case another one just pushed.

```bash
export CFBD_API_KEY=...                       # never commit this
python3 scripts/build_ncaa_data.py            # daily mode (default)
python3 scripts/build_ncaa_data.py --mode weekend
python3 scripts/build_ncaa_data.py --refetch-all   # after changing a rule: ~1 call per played week
```

Season detection: the "2026" season runs late August 2026 to mid-January
2027, so August–December is that year and January–July belongs to the
previous one. Regular season and postseason (bowls/CFP) are both included.

### How the college rules differ

CFBD plays don't have nflverse's boolean columns (`touchdown`, `safety`,
`extra_point_attempt`, ...), so every rule in `scripts/ncaa_oddity_rules.py`
is rewritten on what CFBD does have: `playType` ("Rushing Touchdown",
"Field Goal Good", "Safety", ...), `playText`, `yardsGained`,
`period`/`clock`, and the score *after* each play. `build_ncaa_data.py`
derives per-play score deltas from those scores, which is what catches
things folded into one play's text (e.g. a TD and its try).
Ids, tiers and copy match the NFL rules where the play means the same
thing; the "why it's odd" copy is rewritten for college (one-point safeties
*have* happened in major college football, and the defensive 2-point return
has been legal there since 1988). Two college-only oddities:

- **Targeting ejection**: a Targeting foul that wasn't declined, offset
  or overturned on review.
- **Overtime 2-point shootout**: the game reached a third overtime (period
  7+), where college OT turns into alternating two-point tries. Counted
  once per game.

Player names are parsed from `playText`; no API calls are spent on
per-play stats. CFBD's text has used several name styles over the years,
sometimes within one season: "#2 D.Lagway" (current), "Ian Book" (most
of 2016-2024) and "DeVito, Tommy". The rules that compare players within
a game (QB catches a pass, non-QB TD pass, fake punt/FG TD) reduce every
style to one key with `person_key()` ("i.book"), so the same player
matches however he's written. Before that, those rules found a passer on
only ~2% of pre-2025 pass plays; now it's ~98% in every season.

Rare penalties use the same dynamic idea as the NFL side, but FBS plays
about 7× as many games, so a penalty type is rare when it's been called at
most `RARE_PENALTY_PER_100_GAMES` (1.0) times per 100 games played so far,
minimum 3. Penalty names are normalized across CFBD's text formats
("ST Holding", "holding" and "Holding (Smith" all become "Holding") by the
`PENALTY_NAMES` patterns in `build_ncaa_data.py`. A foul with no pattern
shows under its own name in the live season but is left out of the
historical rates, so add a pattern when a new one appears.

Tiers come from the real 2016-2025 FBS rates in `data/ncaa/rarity.json`
(below), using the NFL tiers' cutoffs per game, since FBS plays about 3.3x
as many games: wild under ~8 a season, rare under ~31, uncommon above.
The first re-tier (Nov 2026) moved 60+ yard field goal, the overtime
2-point shootout and the offensive fumble-recovery TD from Rare to Wild,
and the walk-off score from Wild to Rare (about 14 a season). Non-QB TD
pass measures ~39 a season but stays Rare, because that count includes
backup quarterbacks the heuristic can't tell apart.

### College rarity numbers

`scripts/build_ncaa_rarity.py` is the college counterpart of
`build_rarity.py`. It counts every oddity and penalty type over the last
10 completed FBS seasons and writes `data/ncaa/rarity.json`, in the same
shape as the NFL file. Each entry also has a `per_game` rate, because FBS
seasons differ in size (2020 was cut short). It reuses
`build_ncaa_data.py`'s play processing and oddity rules, so past seasons
are counted exactly the way the live season is. The detail sheet's "how
rare" line and the penalties panel's common/rare sort both use it.

The hard part is the call budget. A past season costs about 17 calls (one
`/games` plus one `/plays` per week), so 10 seasons is about 170, from the
same 1,000-a-month allowance the daily job uses. The script fills in over
several runs:

- Each run spends at most `--max-calls` (default 120). It stops before the
  month's remaining calls drop below `--reserve` (default 300), which is
  left for the daily job.
- Progress is saved after every week to
  `data/ncaa/cache/rarity_progress.json`, so a run that stops partway
  resumes next time without refetching anything.
- Seasons already in `rarity.json` are never refetched. After the first
  fill, each year costs only the newly completed season, and a run with
  nothing to do spends 0 calls.
- After changing `PENALTY_NAMES`, just run the script: it merges the names
  already saved in `rarity.json`, with 0 calls and no API key.
- After adding or changing a college oddity rule, delete
  `data/ncaa/rarity.json` (and the progress file) to recount past seasons.
  Otherwise they count the new rule as 0.

`.github/workflows/update-ncaa-rarity.yml` runs it on the 2nd of each
month from February through July, while the daily job is off, plus manual
dispatch with a `max_calls` input. It shares the daily job's concurrency
group so the two never push at the same time. The first fill needs two
runs at the default cap. Locally:

```bash
export CFBD_API_KEY=...
python3 scripts/build_ncaa_rarity.py                 # 10 seasons, up to 120 calls this run
python3 scripts/build_ncaa_rarity.py --max-calls 40  # smaller bite
```

`build_ncaa_data.py` merges the numbers into `oddities.json` on its next
run. The page also reads `rarity.json` directly, so new numbers show up
even in the offseason, when the daily job isn't running.

### Heuristic college rules

These rely on text patterns or inference rather than a dedicated field:

- **One-point safety**: "safety" in the try portion of a TD play's text
  plus a 1-point score delta. Untested against a real example so far.
- **Defensive 2-point return**: CFBD's "Defensive 2pt Conversion"
  playType, or the defense gaining exactly 2 on a TD play with a
  return/turnover word in the try text.
- **Walk-off score**: go-ahead score in the 4th quarter with 0:00 on the
  clock ("clock 00:00" in the text, else the clock field), and no later
  scoring in the game. College OT has no clock, so OT winners count as
  overtime scores instead.
- **Fake punt/FG TD**: the passer/rusher on a TD punted or kicked for that
  team in the same game, or the text says "fake". Holders are excluded
  because they're often quarterbacks, and so is that game's QB (5+ pass
  attempts) even if he punted: QBs pooch-punt often enough that every TD
  they threw would otherwise look like a fake.
- **Non-QB TD pass / QB catches a pass**: no roster positions without
  extra calls, so a "QB" is whoever threw 5+ passes for that team in that
  game. A non-QB passer has ≤2 attempts in the game and also caught or ran
  the ball, or punted/kicked.
- **Onside kick recovered**: an onside kick (or, since older text never
  says "onside", a kickoff of 20 yards or less) where the kicking team
  has the ball on the next real play.
- **Offensive fumble-recovery TD**: tagged "Fumble Recovery (Own)" in
  newer data; older seasons file it as a rushing/passing TD whose text
  says the ball was fumbled.
- **Multi-lateral TD**: 2+ "lateral" mentions on a TD play.
- **Targeting ejection**: text match on "Targeting", minus
  declined/offsetting/overturned.
- **Penalty team**: play text uses ESPN-style abbreviations (MIZZOU,
  KSTATE) that don't always match CFBD's team data. Matched by abbreviation,
  alternate names and letter order, then by elimination using each game's
  yard-line markers. A few games' abbreviations still don't resolve, and
  those penalties show no team.

### Injuries (phase 1)

Plays whose text says a player was "injured" (CFBD writes "#9 J.Smith
injured on the play") are flagged the same way as the NFL side's
`INJURY_RE`, but **only for games involving an AP Top 25 team**. The page
labels the count "Injuries (AP Top 25 games)". Pre-game availability
reports are a planned **phase 2**.

The college page also has an **AP Top 25 only** filter chip that narrows
the oddities board/feed and the play log to games involving a ranked team.

## The History appendix

`history.html` is a hand-researched collection of football stories, most
of them from well before nflverse's play-by-play data starts. It's static
content, not a pipeline. `history.js` lays it out as a book, with every
story and its sources readable in place:

- **By chapter** (default): one chapter per category, in the order the
  `categories` list has them. Lighter chapters come first. Categories with
  `"heavy": true` (injuries and deaths) go last, after a short note telling
  readers what's ahead. Keep new heavy categories at the end of the list.
- **By year**: the same stories in order, split into the `ERAS` at the top
  of `history.js`.

Every story and chapter has an anchor, so
`history.html#1967-ice-bowl` links straight to it.

Its data lives in `data/history.json`: a `categories` list (id, `label` as the
chapter title, `short` for the contents list, `blurb`, optional `heavy`) and an `events` list. Each event is:

```json
{
  "id": "2005-horse-collar-ban",
  "year": 2005,
  "date": null,
  "category": "outlawed_plays",
  "title": "The Roy Williams Rule",
  "summary": "...",
  "people": ["Roy Williams"],
  "teams": ["Dallas Cowboys"],
  "disputed": false,
  "note": "...",
  "sources": [{ "label": "Wikipedia", "url": "https://..." }]
}
```

`date` is `null` when only the year is known. `disputed` + `note` are for
facts that vary across sources (a death toll reported differently by
different outlets, a story that's popular legend more than documented
rule history, etc.) — mark it rather than silently picking one number.
Every entry needs at least one real source in `sources`.

Death entries additionally carry `"is_death": true` and a `"cause"` tag --
`"direct"` (on-field trauma), `"indirect"` (cardiac, heat stroke, other
medical), `"long_term"` (CTE/brain-trauma-linked, occurring years after
playing), or `"mixed"` (an aggregate entry spanning more than one cause).
The front end lists the cause with the story's sources. `cause` requires
`is_death: true` and vice versa -- the validator checks this pairing.

To add an entry: add it to `data/history.json` by hand, then run
`python3 scripts/validate_history.py` to check required fields, duplicate
ids, valid `cause` values, and that every entry (especially disputed ones)
is sourced. The current entries were researched via web search with
citations, not pulled from memory — do the same for new ones rather than
trusting recalled dates, especially death tolls and "first ever" claims,
which are exactly the kind of thing that turns out to be disputed across
sources. If a source can't be opened directly and has to be confirmed
secondhand (search results, mirrors, other sites citing it), say so in the
entry's `note`.

### The Flying Wedge opening

The wedge is the first thing on `history.html`. `flying-wedge.js` draws it on
the pinned scene's canvas: it plays once on arrival, then scrolling walks
through it (lineup, run-up, handoff, hit, the 1892 photo). With reduced motion
on it waits for the "Run the play" button.

Positions are in yards, times in seconds, and every one traces to a source
listed at the top of the file. The main one is the diagram Stagg and Williams
printed in 1893. If you change a position, check it against those sources and
keep the story's `note` in `data/history.json` in step, since that's where
visitors read what is known and what is our estimate.

It was a kickoff, not a play from scrimmage: in 1892 the kicking team could
touch the ball with a foot and keep it. An earlier version of this diagram got
that wrong.

`flying-wedge-1892.jpg` is a photo of the play itself, published in Parke
Davis's *Football* (1911). It's in the public domain in the United States.

### Banned plays inside their stories

`banned-plays.js` draws two more plays, each inside its own story: Guards Back
(1897, from above, sharing `field-view.js` with the wedge) and the flying
hurdle (1900, from the side). Each runs once when it scrolls into view and
stops at every step long enough to read the line under it. With reduced motion
on it shows a still per step and waits for the "Play it" button.

The sources for each are listed at the top of the file. To add one, write a
`draw(t, step, ctx, w, h)` and a list of steps, and add it to `plays` under its
story's id; `history.js` does the rest. In the browser console,
`BannedPlays.plays["1900-flying-hurdle"].show(2, 3.2)` jumps to a moment.

`guards-back-1897.jpg` and `flying-hurdle-1900.jpg` are also from Davis's 1911
book and in the public domain in the United States.

## Look and voice

Clean, flat and about football. Each section has its own style, and each
opens with one thing that happens as you scroll.

| Section | Look | Type | On scroll |
|---|---|---|---|
| NFL | white page, green field | Archivo, condensed | You move down a drawn field while the latest week's oddest plays run in front of you (`field.js`) |
| College | navy and gold | Graduate (varsity letters) | Every flag of the season, one square each, sorts by week, by type, then down to the rare ones (`flags.js`) |
| History | leather brown, white laces | Besley | The Flying Wedge plays, then you scroll through it (`flying-wedge.js`); two more banned plays run in their stories (`banned-plays.js`); a year counter rolls and each story ties a stitch (`history.js`) |

- **Colors** are CSS variables at the top of `styles.css`, one block per
  section, each with a light and a dark set. Penalty-flag yellow means
  "rare" everywhere; don't use it for decoration.
- **Type**: body text is Archivo everywhere. All fonts are served from
  `fonts/` (SIL Open Font License).
- **Scroll engine** (`scroll.js`): a pinned scene is a tall section with a
  sticky stage inside, so scrolling is never taken over. It also runs the
  yard strip under the header, and rolls the totals up on first view.
- **Reduced motion**: common on iPhones (Settings > Accessibility > Motion).
  Those visitors get a calm version: the scene still pins and steps as you
  scroll, but steps fade instead of flying. A "Play full animation" button in
  the opening switches to the full version and remembers it. Check both.
- **iPhone Safari**: the stage is `100lvh` tall so it runs behind the
  toolbar, and captions stay inside `100svh`. Safari tints the toolbar with
  the background color of whatever is pinned at the bottom edge, which is
  what `--stage-foot` is for.
- **NFL field**: `parsePlay()` in `field.js` reads yard lines out of the
  play-by-play text. The text doesn't say where a play was from side to
  side, so that part is made up (the footer says so). A play it can't place
  just shows the ball at the last yard line mentioned.
- **Play log**: the season view runs newest week first and loads 40 rows at
  a time as you scroll. After five loads a button takes over, so the footer
  stays reachable.
- **Voice**: plain, friendly, specific sentences. No em dashes, no "it's
  not X, it's Y", no hype. Light jokes are fine about plays and weather.
  Stories about injuries and deaths stay plain and respectful, use the
  person's name, and leave the jokes out.
- No slogans or mood-setting lines. Headings say what's there: the week, a
  count, the name of the play. Scene captions are written from the data in
  `startScene()` in `app.js`.

## Story pages and the college spotlight

Hand-written story pages for one-off oddities live in the site root as
plain HTML (no `app.js`), so search engines index the full text without
running JavaScript. The first is
`miami-ohio-video-board-goalposts-penalty.html`, about Miami (OH)'s video
board showing fake goalposts during an Ohio field goal try (Nov. 10, 2026),
which drew an unsportsmanlike conduct flag under NCAA Rule 9-2-1.

Each story page has:

- an entry in `PAGES` in `scripts/build_seo.py` (title, 140-160 char
  description, `og_type: "article"`), so it gets head tags and a sitemap
  entry like every other page;
- hand-written `NewsArticle`, `BreadcrumbList` and `FAQPage` JSON-LD
  after the `<!-- seo:end -->` marker (keep the FAQ JSON-LD in sync with
  the visible FAQ on the page);
- a link from the static `<aside class="spotlight">` banner near the top
  of `college.html`. The Miami (OH) story is billed as the oddest penalty of
  the year and stays up until the 2027 season starts, unless there's an
  actual one-point safety first. The story page itself stays up for good.

## Running locally

```bash
pip install -r scripts/requirements.txt
python3 scripts/build_data.py            # writes data/*.json for the current season
python3 -m http.server 8000              # serve the repo root
```

Then open `http://localhost:8000`. `--season YYYY` overrides season
detection (useful for testing against a past season); `--out DIR` changes
the output directory.

## When updates run

GitHub starts scheduled workflows late: 4 to 22 hours late for this repo in
fall 2026, whatever time was asked for, and a few never started. So the two
data workflows trigger every hour, and `scripts/update_due.py` decides
whether each run has anything to do. Most stop there after a few seconds.

- **NFL**: builds when nflverse has published new play-by-play (about 10:04
  UTC daily, plus several times on game days), or when the last build is over
  a day old.
- **College**: builds once for each due time: 12:00 UTC daily August through
  January, plus Sunday 04:30 and 08:30 UTC from September. Skipped runs make
  no API calls, so the budget is the same as with one trigger per update.

To change when college updates run, edit the times in `update_due.py`, not the
cron lines. If updates are still late, the next step is starting the workflows
from outside GitHub, since manually started runs begin within seconds.

## Triggering a manual refresh

Actions tab → **Update data** → **Run workflow**. Runs the same script
the cron job does and commits `data/*.json` only if something changed.
For college: **Update college data** → **Run workflow** (mode `daily`,
`weekend` or `refetch-all`), which commits `data/ncaa/`. Use `refetch-all`
after changing a college rule or the penalty names; it costs about 20 calls.

## Computing real rarity numbers

`rarity.json` isn't generated by the daily pipeline — `scripts/build_rarity.py`
is a separate, occasional script that scans the last ~10 completed seasons
of pbp data, counts each oddity's (and each penalty type's) occurrences
per season, and writes the average:

```bash
python3 scripts/build_rarity.py               # last 10 completed seasons
python3 scripts/build_rarity.py --seasons 5    # shorter window
```

`build_data.py` reads `data/rarity.json` if present and merges it into
`oddities.json`'s `rarity` field automatically on its next run — the
detail sheet's "how rare" line goes from "not yet calculated" to a real
number with no other changes needed. `.github/workflows/update-rarity.yml`
runs this once a year (plus manual dispatch) since historical rarity
barely moves mid-season.

Running this once against the real 2016–2025 seasons reshuffled a few tier
guesses that turned out wrong: "QB catches a pass" looked Wild by
intuition but actually happens ~12×/season league-wide, so it moved to
Uncommon; "walk-off score" and "fake punt/FG touchdown" turned out rarer
than several things tiered Rare, so they moved to Wild. Tiers in
`oddity_rules.py` now reflect the real 10-season averages, not guesses.

## Deploying: GitHub Pages + custom domain

Live at [one-pointsafety.com](https://one-pointsafety.com), served from
`main` via Settings → Pages. For reference, or if setting this up again
elsewhere:

1. **Settings → Pages → Build and deployment → Source: Deploy from a
   branch.** Branch: `main`, folder: `/ (root)`. No build step, nothing
   else to configure here.
2. **Custom domain.** Set it in the Pages settings UI (which writes the
   `CNAME` file for you), or edit `CNAME` directly and commit.
3. **DNS**, at your domain registrar:
   - **Apex domain** (`example.com`): four `A` records pointing at
     GitHub Pages' IPs — `185.199.108.153`, `185.199.109.153`,
     `185.199.110.153`, `185.199.111.153` — plus `AAAA` records for
     `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`,
     `2606:50c0:8003::153` if you want IPv6.
   - **Subdomain** (`www.example.com`): a `CNAME` record pointing at
     `<github-username>.github.io`.
   - DNS propagation can take up to 24 hours (usually much less).
4. Once GitHub shows the domain as verified (Settings → Pages), check
   **Enforce HTTPS**.

## Constraints this build follows

- No NFL or team logos, no "NFL" in the name — team abbreviations in data
  are fine. Footer disclaimer + nflverse credit are already in `index.html`.
- Free only — no paid APIs. nflverse data, CFBD's free tier, GitHub
  Actions, and GitHub Pages are all free for a public repo.
- No school or conference logos on the college page either (CFBD's team
  data includes logo URLs; the team cache deliberately drops them).

## What's left

The site is live on `main` at one-pointsafety.com and the daily NFL and
college jobs are running. Open items:

- **College rarity: format splits.** All 10 seasons are in and the tiers
  are set, but a few rules still read very differently before and after
  2021, which looks like CFBD text or play-type changes rather than real
  swings: onside recovered (~4 a season 2016-2020, ~20 after), blocked
  punt/FG TD (2-10 vs 14-23), and an offensive fumble-recovery TD spike
  in 2018 (21, vs 1-10 in other years). None of them would change tier,
  but they're worth a look with the ESPN-data check described in the
  name-parsing commit.
- **College injuries phase 2.** Pre-game availability reports are planned
  but not built (see "Injuries (phase 1)").
- **One-point safety, both leagues.** The detector has never matched a
  real play, so it's untested.

## SEO: head tags, sitemap.xml, robots.txt

**Cache-busting.** `build_seo.py` also appends `?v=<8-char content hash>`
to every local `.css`/`.js` link (e.g. `styles.css?v=ce150953`). Browsers
cache these files, so without the suffix visitors can see new HTML with an
old stylesheet. After editing `styles.css` or any `.js` file, run
`python3 scripts/build_seo.py` and commit; `--check` fails if a hash is stale.

`scripts/build_seo.py` is the single source of truth for each page's
`<title>`, meta description, canonical URL, Open Graph and Twitter tags
(the `PAGES` dict), and for `sitemap.xml`. The canonical domain comes from
`CNAME` (`https://one-pointsafety.com`, no www).

- After editing `PAGES` or adding a page: `python3 scripts/build_seo.py`,
  then `python3 scripts/build_seo.py --check`, and commit. Don't hand-edit
  between the `<!-- seo:start -->` / `<!-- seo:end -->` markers.
- Every root `*.html` is added to the sitemap automatically. A new page
  without a `PAGES` entry still gets listed, but `--check` fails until you
  give it a title and description.
- `<lastmod>` is per page. Each page lists the files its content comes from,
  and their hash is stored in `scripts/sitemap_state.json`. The daily
  `update-data.yml` run calls `build_seo.py --sitemap-only` and commits the
  sitemap with the data. `meta.json`'s `last_updated` timestamp is ignored.
- `og-image.png` (1200×630) is the social preview image, drawn to match the
  NFL page. Replace it with any 1200×630 PNG at the same path.
