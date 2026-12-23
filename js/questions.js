// questions.js. The wants: the numbered sections after the shelves.
// =============================================================================
// How they work (see js/ranking.js and js/data.js):
//   • Wants affect the order and never remove a game. Only the limits do that.
//   • A question with nothing selected is skipped.
//   • In a multi-select question, a game matches if any chosen option does.
//   • Each answered question is worth one point, however many options are chosen.
//   • Categories and mechanics are matched by substring, ignoring case, so
//     "Draft" matches "Card Drafting", "Open Drafting", etc.
//   • `g.cooperative` is set by the fetcher from the "Cooperative Game" mechanic.
// =============================================================================

// --- matching helpers -------------------------------------------------------
const norm = (s) => (s || '').toLowerCase();
const anyIncludes = (arr, needles) => {
  if (!Array.isArray(arr)) return false;
  const all = arr.map(norm).join('\n');
  return needles.some((n) => all.includes(norm(n)));
};
const cat = (g, ...needles) => anyIncludes(g.categories, needles);
const mech = (g, ...needles) => anyIncludes(g.mechanics, needles);

// Predicates shared by several questions.
//
// A game can match more than one. Pax Pamir is both thinky and confrontational.
const isTeam = (g) => mech(g, 'Team-Based');
const isTraitor = (g) => mech(g, 'Hidden Roles', 'Traitor', 'Semi-Cooperative');

// Players against each other. "Free-for-all" and "Head to head" also check the
// player count, which leaves out solo-only games.
const isVersus = (g) => !g.cooperative && !isTeam(g) && !isTraitor(g);

// playsSolo: can this be played alone tonight? That is what "Just me" asks. It
// accepts either sign, because each misses some games. The range on the box
// finds Twilight Inscription and Libertalia. BGG's solo tag finds Pandemic and
// Forbidden Island, which say "2 players minimum" on the box.
const playsSolo = (g) => g.minPlayers === 1 || mech(g, 'Solo / Solitaire');

// Does each player get their own faction, character or powers, or does everyone
// have the same ones?
const isAsymmetric = (g) =>
  mech(g, 'Variable Player Powers', 'Roles with Asymmetric Information', 'Different Worker Types');

// Based on the type of game, not the player count. Counting any game for 6+ as
// a party game also matched heavy ones like Hadrian's Wall and Twilight
// Inscription.
const isParty = (g) =>
  cat(g, 'Party Game', 'Word Game', 'Humor', 'Trivia', 'Music') ||
  mech(g, 'Acting', 'Singing', 'Storytelling', 'Player Judge');

// Conflict aimed at other players.
//   • "Area Movement" and "Area Majority" are not used, because many peaceful
//     games have them.
//   • Full co-ops are excluded, because the players fight the game. Without this,
//     Spirit Island matches through its "Fighting" category.
//   • Skirmish games are often listed under Miniatures with no Wargame or Fighting
//     category. 'Line of Sight' and 'Measurement Movement' find those.
//
// Tried and left out: 'Secret Unit Deployment' found nothing new, 'Critical
// Hits' only matched co-ops, and 'Zone of Control' matched The Quest for El
// Dorado, which uses it to block a race track.
const hasFightingSubject = (g) =>
  cat(g, 'Wargame', 'Fighting', 'Modern Warfare', 'World War', 'Civil War', 'Vietnam War', 'Napoleonic', 'Pike and Shot') ||
  mech(g, 'Player Elimination', 'Take That', 'Battle', 'Combat', 'King of the Hill', 'Line of Sight', 'Measurement Movement');
const isConfrontational = (g) => hasFightingSubject(g) && (!g.cooperative || isTraitor(g));

// Has its own list of tags. It used to be whatever was left after party and
// confrontational, so a mistake in either of those removed games from here.
const isThinky = (g) =>
  mech(
    g, 'Engine Building', 'Worker Placement', 'Tile Placement', 'Set Collection',
    'Drafting', 'Hand Management', 'Pattern Building', 'Income', 'Tableau',
    'Network and Route', 'Deck Construction', 'Deck, Bag', 'Grid Coverage',
    'Action Points', 'Variable Player Powers'
  ) ||
  cat(
    g, 'Abstract Strategy', 'Economic', 'City Building', 'Industry / Manufacturing',
    'Territory Building', 'Farming', 'Puzzle', 'Environmental'
  );

// =============================================================================
export const QUESTIONS = [
  // --- 01 · sides -----------------------------------------------------------
  {
    id: 'sides',
    kicker: 'sides',
    title: 'Together or against each other?',
    type: 'single',
    options: [
      // `=== true` because a game with no cooperative flag would otherwise
      // return undefined, and every predicate has to return a boolean.
      { id: 'coop', label: 'All cooperative', match: (g) => g.cooperative === true && !isTraitor(g) },
      // Three or more players, everyone for themselves. Games for exactly two
      // have their own answer below, and the player count leaves out solo-only
      // games. A 1 to 4 player game like Ark Nova matches both this and "Just
      // me".
      { id: 'ffa', label: 'Free-for-all', match: (g) => isVersus(g) && g.maxPlayers >= 3 },
      // Games made for exactly two. Setting the players limit to 2 also keeps
      // every 2 to 5 player game, so this puts the real two player games first.
      // It uses the player count because BGG's tags are inconsistent here:
      // Netrunner and Sakura Arms share almost no mechanics with the two player
      // wargames.
      { id: 'duel', label: 'Head to head', match: (g) => isVersus(g) && g.maxPlayers === 2 },
      { id: 'teams', label: 'Teams', match: (g) => isTeam(g) },
      { id: 'traitor', label: 'Hidden traitor', match: (g) => isTraitor(g) },
      { id: 'solo', label: 'Just me', match: playsSolo },
    ],
  },

  // --- 02 · mood ------------------------------------------------------------
  // Some games match no mood, and that is fine. They get no point here and are
  // never removed.
  //
  // Three games match nothing on the shelf this was written for. One is a solo
  // push-your-luck game; a "suspense" mood would cover it, but 20 of the 21
  // games it matched already had a mood. One is a light deduction game, which
  // would need "thinky" to be made too broad. One has no BGG categories at all.
  // If a count in `npm run audit` looks wrong, check the search text; coverage
  // does not need to reach 100%.
  {
    id: 'tone',
    kicker: 'mood',
    title: 'What mood are we in?',
    type: 'single',
    options: [
      { id: 'thinky', label: 'Thinky & calm', match: (g) => isThinky(g) && !isConfrontational(g) },
      { id: 'party', label: 'Loud & social', match: isParty },
      { id: 'cutthroat', label: 'Confrontational', match: isConfrontational },
    ],
  },

  // --- 03 · world -----------------------------------------------------------
  {
    id: 'theme',
    kicker: 'flavour',
    title: 'Any particular theme?',
    type: 'multi',
    options: [
      // 'Travel' is here for journey games like Tokaido.
      { id: 'fantasy', label: 'Fantasy & adventure',
        match: (g) => cat(g, 'Fantasy', 'Adventure', 'Mythology', 'Exploration', 'Fairy Tale', 'Travel') },
      { id: 'scifi', label: 'Sci-fi & space',
        match: (g) => cat(g, 'Science Fiction', 'Space Exploration') },
      { id: 'history', label: 'History & civ',
        match: (g) => cat(g, 'Ancient', 'Medieval', 'Renaissance', 'Civilization', 'Prehistoric', 'Age of Reason', 'American West', 'Arabian', 'Post-Napoleonic', 'Political', 'Religious') },
      { id: 'war', label: 'War & conflict',
        match: (g) => cat(g, 'Wargame', 'World War', 'Modern Warfare', 'Civil War', 'Vietnam War', 'Napoleonic', 'Fighting', 'Pirates') },
      { id: 'economic', label: 'Economy & industry',
        match: (g) => cat(g, 'Economic', 'Industry / Manufacturing', 'City Building', 'Territory Building', 'Trains', 'Transportation', 'Farming') },
      { id: 'nature', label: 'Nature & animals',
        match: (g) => cat(g, 'Animals', 'Environmental', 'Farming', 'Nautical') },
      { id: 'mystery', label: 'Horror & mystery',
        match: (g) => cat(g, 'Horror', 'Zombies', 'Murder', 'Mystery', 'Spies', 'Mafia', 'Deduction', 'Medical') },
      // 'Card Game' is left out because it is not a theme, and the mechanics
      // question already covers most of those games. It matched 46 games, 34%
      // of the shelf. Without it Fort and Sakura Arms have no theme, because
      // BGG lists them only as card games.
      { id: 'abstract', label: 'Abstract & puzzle',
        match: (g) => cat(g, 'Abstract Strategy', 'Number', 'Puzzle', 'Maze', 'Math', 'Educational') },
      // Separate from "Films, games & books" below. As one option, 30 licensed
      // games hid the 10 party and humour ones.
      { id: 'party', label: 'Party & humour',
        match: (g) => cat(g, 'Party Game', 'Humor', 'Word Game', 'Trivia', 'Music') },
      // There is no sports and racing option, because this shelf has no Sports
      // games and only one Racing game. Add one if yours does.
      { id: 'licensed', label: 'Films, games & books',
        match: (g) => cat(g, 'Movies / TV / Radio theme', 'Video Game Theme', 'Comic Book', 'Novel-based', 'Book') },
    ],
  },

  // --- 04 · mechanics -------------------------------------------------------
  {
    id: 'mechanism',
    kicker: 'mechanism',
    title: 'Any mechanics we want?',
    type: 'multi',
    options: [
      { id: 'engine', label: 'Engine building',
        match: (g) => mech(g, 'Engine Building', 'Income', 'Tableau', 'Automatic Resource Growth') },
      // Deck building, drafting and card play are separate options. As one
      // option they matched 60% of the shelf, so choosing it hardly changed the
      // order.
      //
      // Hand Management alone is too common to use: 46% of the shelf has it,
      // including Ark Nova and A Feast for Odin. It only counts when BGG also
      // lists the game as a card game, which finds ones like Sentinels of the
      // Multiverse and Boss Monster.
      { id: 'deckbuild', label: 'Deck & bag building',
        match: (g) => mech(g, 'Deck Construction', 'Deck, Bag') },
      { id: 'draft', label: 'Drafting',
        match: (g) => mech(g, 'Drafting') },
      { id: 'cardplay', label: 'Card play',
        match: (g) =>
          mech(g, 'Multi-Use Cards', 'Card Play', 'Command Cards', 'Campaign / Battle Card', 'Move Through Deck') ||
          (mech(g, 'Hand Management') && cat(g, 'Card Game')) },
      { id: 'worker', label: 'Worker placement',
        match: (g) => mech(g, 'Worker Placement', 'Action Points', 'Action Retrieval', 'Action Drafting') },
      { id: 'area', label: 'Area control & routes',
        match: (g) => mech(g, 'Area Majority', 'Area Movement', 'Enclosure', 'Network and Route', 'Area-Impulse') },
      { id: 'tile', label: 'Tile-laying & spatial',
        match: (g) => mech(g, 'Tile Placement', 'Pattern Building', 'Modular Board', 'Grid Coverage', 'Hexagon Grid') },
      { id: 'dice', label: 'Dice & push-your-luck',
        match: (g) => mech(g, 'Dice Rolling', 'Push Your Luck', 'Die Icon', 'Different Dice', 'Re-rolling') },
      { id: 'write', label: 'Roll / flip & write',
        match: (g) => mech(g, 'Paper-and-Pencil', 'Flip and Write') },
      { id: 'deduce', label: 'Deduction & bluffing',
        match: (g) => mech(g, 'Deduction', 'Betting and Bluffing', 'Hidden Movement', 'Voting', 'Player Judge') || cat(g, 'Bluffing', 'Deduction') },
      { id: 'trade', label: 'Negotiation & trading',
        match: (g) => mech(g, 'Negotiation', 'Trading', 'Auction', 'Bidding', 'Market', 'Stock', 'Commodity', 'Loans') || cat(g, 'Negotiation') },
      { id: 'campaign', label: 'Campaign / legacy / story',
        match: (g) => mech(g, 'Legacy', 'Campaign', 'Scenario', 'Mission', 'Narrative', 'Storytelling', 'Role Playing', 'Paragraph') },
      // There are no trick-taking or dexterity options, because this shelf has
      // almost no games for them. If you add trick-taking, don't search for
      // 'Melding': it matches Expeditions through "Melding and Splaying".
      { id: 'sets', label: 'Set collection',
        match: (g) => mech(g, 'Set Collection', 'Contracts', 'Collection') },
      // 'Deck, Bag' is not here because "Deck & bag building" covers it. This
      // option is for games where the setup or the board changes.
      { id: 'variable', label: 'Different every time',
        match: (g) => mech(g, 'Variable Set-up', 'Modular Board') },
    ],
  },

  // --- 05 · roles ------------------------------------------------------------
  // Splits the shelf roughly 45/55, so it has a clear effect on the order.
  {
    id: 'asymmetry',
    kicker: 'roles',
    title: 'Does everyone play by the same rules?',
    type: 'single',
    options: [
      { id: 'same', label: 'Same for everyone', match: (g) => !isAsymmetric(g) },
      { id: 'asym', label: 'Different roles or factions', match: isAsymmetric },
    ],
  },
];

// Complexity levels for the weight limit, in ascending order. Each covers [lo,
// hi), so none overlap. A game with no rating (0) passes all of them.
//
// The limit uses `hi` as a maximum, so "Medium" keeps lighter games too. `lo`
// is used to find a game's own level, so games at the level you chose are
// listed before lighter ones. See weightFit in ranking.js.
export const WEIGHT_BUCKETS = [
  { key: 'any', label: 'Any', sub: '', lo: 0, hi: 99 },
  { key: 'light', label: 'Light', sub: 'gateway', lo: 0, hi: 2.0 },
  { key: 'medlight', label: 'Medium-light', sub: '2.0–2.5', lo: 2.0, hi: 2.5 },
  { key: 'med', label: 'Medium', sub: '2.5–3.0', lo: 2.5, hi: 3.0 },
  { key: 'heavy', label: 'Heavy', sub: '3.0–4.0', lo: 3.0, hi: 4.0 },
  { key: 'melt', label: 'Brain-melter', sub: '4.0+', lo: 4.0, hi: 99 },
];
