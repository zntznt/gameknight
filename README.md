# Gameknight ♞

Gameknight picks a board game for tonight from your BoardGameGeek collection, or
from several people's collections combined.

You answer some questions about what you want to play (cooperative or
competitive, mood, theme, mechanics) and set some limits (number of players,
complexity, time, youngest player). It sorts your games by how well they match
and suggests one.

Live: [zntznt.com/gameknight](https://zntznt.com/gameknight)

It is a static site hosted on GitHub Pages. There is no server, no build step
and no tracking, and your browser never calls the BGG API.

---

## How it picks a game

The questions come in two kinds. In the code they are called **wants** and
**limits**.

* **Wants only affect the order.** These are the first numbered sections. A game
  gets one point for each answered question it matches, and games with more
  points come first. If you ask for a cooperative fantasy engine builder, games
  that match everything are at the top and games that match nothing are at the
  bottom, but they are still listed.
* **Limits remove games.** These are the later sections. If four people are
  playing, a game for up to three is removed.
* **Complexity and time are maximums.** Choosing Medium keeps lighter games, and
  "≤ 120m" keeps shorter ones. Games closest to what you chose are listed first,
  so asking for a medium two hour game puts those above the short, light ones.
* **The last section chooses the score used for sorting:** BGG rating, BGG rank,
  or plays logged on BGG this month.

Games are sorted by the number of wants they match, then by how close they are
to the complexity and time you chose, then by that score.

Your answers are saved in the page's address. They survive a reload, and anyone
you send the link to sees the same answers.

The counts update as you go. The header shows how many games fit your limits.
Each want shows how many of those games match it, and each limit shows how many
games would be left if you chose it. A choice that would leave no games is
dimmed with its count in red, but you can still click it.

### Missing data

BGG does not have every detail for every game. A game with no complexity rating
passes any complexity limit, a game with no play time passes any time limit, and
a game with no player poll uses the player range on the box. Once you set a
complexity or time limit, games missing that information are listed after
otherwise equal games that have it.

Age works differently. If BGG has no minimum age for a game, the game is removed
as soon as you choose an age, because we can't tell whether it suits the child
who is playing. The lowest ages may show no games at all if nobody owns any
young children's games.

---

## Deploy your own copy

You need a GitHub account and a BoardGameGeek account. Allow a few days, because
BGG has to approve your API application in step 2.

### 1. Fork the repo

Fork it, or use it as a template. Two things to know first:

* **`data/games.json` contains a real collection.** Your fork shows those games
  until you fetch your own in step 5.
* **GitHub Pages on a private repo needs a paid plan.** On a free account, keep
  the fork public. Your BGG token stays private either way. See
  [Keeping your token safe](#keeping-your-token-safe).

### 2. Apply for a BGG API token

Since late 2025 the BGG XML API rejects requests without a token (`401`). Apply
at
[boardgamegeek.com/using_the_xml_api](https://boardgamegeek.com/using_the_xml_api).

You describe what you are building and wait for approval. It is free for non
commercial projects. Do this first, since it is the slowest step.

BGG asks for two things in return:

* **Keep the "Powered by BGG" logo.** Public applications have to show it. It is
  already in the header in `index.html`.
* **Identify your copy.** BGG matches requests to your application by their
  User-Agent, so yours must not use my address. You set this in step 4.

### 3. Add the token as a repo secret

**Settings → Secrets and variables → Actions → New repository secret**

| | |
| --- | --- |
| Name | `BGG_TOKEN` |
| Value | the token BGG gave you |

The name must match exactly. Without it, the fetch fails with a `401` and a
message about the token.

### 4. List your collections

Edit [`data/collections.config.json`](data/collections.config.json):

```json
{
  "site": {
    "repoUrl": "https://github.com/you/your-fork",
    "appUrl": "https://you.github.io/your-fork"
  },
  "collections": [
    { "id": "alex", "label": "Alex", "bggUser": "alex_bgg_name" },
    { "id": "sam",  "label": "Sam",  "bggUser": "sam_bgg_name" }
  ],
  "options": { "own": true, "wishlist": false, "preordered": false }
}
```

This is the only file you have to edit.

* `repoUrl` is where the GitHub icon in the header links to. Until your first
  fetch, the icon uses the link in `index.html`.
* `appUrl` goes into the User-Agent sent to BGG. If you leave mine there, your
  requests are counted as mine.
* `bggUser` is the BoardGameGeek username, spelled exactly as on BGG.
* `label` is the name shown in the app. Short names fit best.
* `id` is used internally and **must be unique**. Two collections with the same
  `id` are merged and can't be selected separately.
* `options` sets which BGG statuses to include. With only `own` on, you get the
  games people own. If you turn on `wishlist` or `preordered`, those games are
  mixed in and the app can't tell them apart.

### 5. Fetch your data

**Actions → Fetch BGG collections → Run workflow**

This downloads each collection and the details of every game, then commits a new
`data/games.json`. It also runs every week. A large collection takes a few
minutes, because BGG queues the requests and the script waits between them.

> If `main` is protected in your fork, this step fails, because the workflow
> commits straight to it. Allow the `github-actions` bot to push, or remove the
> protection.

### 6. Turn on Pages

**Settings → Pages → Build and deployment → Source = Deploy from a branch**,
branch `main`, folder `/ (root)`, Save.

Your site appears at `https://<you>.github.io/<repo>/` after a minute or so.
Every push to `main` publishes it again, including the weekly data update.

---

## Installing it as an app

Gameknight can be installed on a phone or computer, where it opens in its own
window. This works in forks too, with no extra setup.

* **Android, and Chrome or Edge on a computer:** use the install button in the
  address bar or the browser menu.
* **Safari on iOS:** tap Share, then Add to Home Screen.

It also opens offline, with the data from your last visit. The caching rules are
in [`sw.js`](sw.js):

* Pages and `games.json` are loaded from the network. The cache is only used
  when that fails or takes more than three seconds.
* Other files from the site are loaded from the cache and updated in the
  background, so a change can take one extra reload to appear.
* Box art comes from BGG's servers and is not cached by the app. Offline, games
  may show their initials instead.

To use your own name, colours and icons, edit
[`manifest.webmanifest`](manifest.webmanifest) and replace the PNGs in `icons/`,
keeping the same filenames and sizes.

---

## Keeping your token safe

* The token is stored as an encrypted Actions secret and is only used by the
  fetch workflow. It is never committed or sent to the browser.
* Forks do not copy your secrets. Anyone who forks your repo needs their own
  token.
* The fetch workflow runs on a schedule or when started by hand. Pull requests
  can't start it.
* Anyone with write access to your repo could change a workflow and read the
  token, so only add people you trust with it.
* `.env` is in `.gitignore`, so a local token file won't be committed by
  accident.

---

## Local development

There is nothing to build, but the page has to be served over HTTP:

```bash
npm run serve      # http://localhost:8080
```

To fetch the data on your own computer:

```bash
npm install
BGG_TOKEN=your_token_here npm run fetch
```

### Tests

```bash
npm test           # unit tests, after npm install
npm run audit      # how many of your games match each want
npm run smoke      # opens the page in Chrome and clicks through it
```

`npm test` covers the sorting and filtering rules, the BGG parser, the links
that store answers, and the format of `games.json`. The tests do not depend on
which games you own, so they should pass in any fork.

`npm run audit` lists how many of your games match each option. It points out
options that match almost nothing, which usually means the search text does not
match BGG's wording, and options that match more than half your games, which
hardly change the order. It never fails.

`npm run smoke` needs Chrome and `npm install --no-save playwright-core`. It does
not run in CI, so run it yourself after changing `js/app.js` or `sw.js`.

### Linting

```bash
npm run lint       # check JS, CSS and HTML
npm run lint:fix   # fix what can be fixed automatically in JS and CSS
```

This uses ESLint, Stylelint and html-validate. The tests and the linters run on
every pull request and every push to `main`.

---

## How the code is organised

```
BGG XML API  ->  GitHub Action (weekly)  ->  data/games.json  ->  static page
```

| File | What it does |
| --- | --- |
| `index.html` | The page header and the empty elements the app fills in. |
| `js/app.js` | The interface: state, sections, results and the game details panel. |
| `js/questions.js` | The wants, the rule behind each answer, and the complexity levels. |
| `js/ranking.js` | The limits and the sorting rules. |
| `js/data.js` | Loads `games.json` and combines the selected collections. |
| `js/link.js` | Saves the answers in the URL and reads them back. |
| `css/styles.css` | All the styles. |
| `sw.js` | The service worker, for installing and offline use. |
| `manifest.webmanifest` | Name, colours and icons of the installed app. |
| `icons/` | The app icons. |
| `scripts/fetch-bgg.mjs` | Downloads the collections and game details from BGG. |
| `scripts/parse-bgg.mjs` | Turns BGG's XML into the format used in `games.json`. |
| `scripts/audit-questions.mjs` | The `npm run audit` report. |
| `scripts/smoke.mjs` | The `npm run smoke` browser check. |
| `test/` | Unit tests. |
| `data/collections.config.json` | Which BGG users to fetch, and the site's addresses. |
| `data/games.json` | The game data. Generated, do not edit by hand. |
| `.github/workflows/fetch-collections.yml` | Fetches and commits the data. |
| `.github/workflows/lint.yml` | Runs the tests and the linters. |

### Changing the questions

The wants are in [`js/questions.js`](js/questions.js). Each answer has a
`match(game)` function that returns true or false. You can add, remove or reword
them, then reload the page.

Most answers look for text in BGG's categories and mechanics, ignoring case.
`Draft` finds "Card Drafting", "Open Drafting" and "Action Drafting". If an
option shows `0` and you know you own games like that, check how BGG spells it.

A game can match several answers to the same question.

---

## Notes

* The data is updated once a week.
* "Plays this month" counts plays logged by everyone on BGG, not just by you.
* Best and Recommended player counts come from BGG's player poll. Playable uses
  the range on the box, and so does any game without poll votes.
* Expansions are left out, because you can't play them on their own.
* Game data is © BoardGameGeek, fetched through their XML API under a non
  commercial registration.

## License

GNU Affero General Public License v3.0. See [LICENSE](LICENSE).
