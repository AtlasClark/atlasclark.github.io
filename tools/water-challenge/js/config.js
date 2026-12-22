/* Water Challenge (web) - constants: rules, tunables and the on-disk contract
   (FORMAT_REV, UTF-16 LE + BOM JSON, unknown fields kept). */

export const REV         = "rev 1.66.1";
export const APP_VERSION = "web 1.66.1";   /* stamped as writerVersion */
/* Every file is written at FORMAT_REV. A file stamped higher came from a newer
   build, and the page asks for a reload. */
export const FORMAT_REV    = 22;
/* Every field the page understands. Anything else in a file is kept as-is. */
export const KNOWN_FIELDS = ["name", "color", "goal", "dayGoals", "away", "created", "equippedPet",
  "petRollDay", "pets", "graves", "graveDay", "lastRoll", "prevRoll", "rollKind", "rollWasNew",
  "deadKind", "tokensSpent", "rerollDay", "rollLog", "graveLog", "spends", "msg",
  "writerRev", "writerVersion", "writerUser", "writtenAt", "entries"];

/* ---- the token shop ----
   One token is worth one daily roll, so a pet's price is 1 / (chance of rolling
   that exact species): Common 8 share 62.5%, Uncommon 7 share 20.8%, and so on. */
/* Shards: a repeat (a pet rolled or won on Plinko that is already alive) gives a shard
   of its rarity. SHARD_FUSE of one rarity combine into 1 of the next; SHARD_COST shards
   of its rarity bring in any pet that is not alive (a buried one comes back), by pen
   (rev 1.37.0: first pen 1, second 2, third 3). Shards replace buying pets with tokens.
   Rolls and Plinko pick from the whole rarity, owned or not. */
export const SHARD_FUSE   = 3;
export const SHARD_COST   = [null, 1, 2, 3];
export const SHARD_KINDS  = ["shard", "fuse"];
/* Passing the cap drowns a pet and pays this many tokens, for days from CAP_BONUS_SINCE.
   Computed from each day's total, like goal-day tokens, so an undo takes it back. */
export const CAP_BONUS       = 5;
/* Which pet the water takes (rev 1.33.0): any pen pet, not the one worn, so the cap
   bonus can't be farmed by wearing a cheap pet. Weight per rarity (Common .. ???). */
export const DROWN_WEIGHTS   = [1, 2, 3, 4, 5];
export const CAP_BONUS_SINCE = "2026-10-13";
export const REROLL_COST  = 1;          /* built-in; the price in force is prices.js live.reroll */
export const PLINKO_COST  = 1;
export const PLINKO_ROWS  = 10;
/* Slot -> PET_BINS index, left to right. Every peg is a fair 50/50 bounce, so the
   ball's path decides the slot (slot k of n has C(rows, k) / 2^rows): with 10 rows,
   Common 65.6%, Uncommon 23.4%, Rare 8.8%, Epic 1.95%, ??? 0.20%. */
export const CHEST = -1;                     /* a slot that is the Community Chest, not a rarity */
export const PLINKO_SLOTS = [4, 3, 2, 1, 0, CHEST, 0, 1, 2, 3, 4];
/* The centre cup: the drop's token goes into the chest, then (if the chest held
   anything before) this chance to win all of it. */
export const CHEST_CHANCE = 0.05;
/* A big chest gets easier to win (rev 1.62.0, user 2026-12-09): past `from` tokens, each token adds
   `per` to the chance, up to `max`. The chance is rolled when the drop is made and kept on it
   (chest.odds), so past drops keep theirs. pop: a chest win pops up on every page once (per
   browser) for `days` after it. */
export const CHEST_RAMP = { from: 20, per: 0.001, max: 0.25 };
export const CHEST_POP = { days: 2 };
/* Shell stakes (rev 1.66.0, user: players hold hundreds and thousands of shells): the quick stakes every game
   offers, and what each game takes in its "other" box (js/stakes.js). Plinko, slots and house races keep an
   edge at every stake. Blackjack pays back a little over 100% with good play, so its top stake is lower. */
export const STAKES = [5, 10, 25, 100];
export const STAKE = { min: 2, max: 250, step: 1 };
export const BJ_STAKE = { min: 2, max: 100, step: 1 };
export const SLOT_STAKE = { min: 5, max: 250, step: 5 };      /* a fifth on each line, in whole shells */
/* Shell Plinko (rev 1.45.0): the same board, dropped with shells. The cup multiplies the
   stake: SPLINKO_MULT by rarity (Common .. ???), SPLINKO_CENTRE for the middle cup; the
   payout is rounded to the nearest shell (rev 1.56.0; it was rounded up). A "splinko" spend keeps { bet, won } and costs 0
   (so a page from before this rev counts nothing for it). How much comes back and
   the most one drop can win (25 x the stake, 1 drop in 512) follow SPLINKO_MULT. */
export const SPLINKO_KIND   = "splinko";
export const SPLINKO_MULT   = [0.4, 1.2, 3, 6, 25];     /* rev 1.61.0 (user: house edge back, bigger cups past Common): about 87% / 92% / 92% back at
                                                          2 / 5 / 10. Was 0.6, 1.4, 2.5, 4, 10 / centre 0.4 (~99%) */
export const SPLINKO_CENTRE = 0.2;
export const splinkoMult = bin => bin === CHEST ? SPLINKO_CENTRE : (SPLINKO_MULT[bin] ?? 0);
export const PLINKO_ROW_SECS = 0.26;
/* Shell toss (rev 1.51.0; its card was taken off the Casino tab in 1.52.0, the rules stay so
   past tosses still count): call Shell up or Pearl up, stake any whole 1..max
   shells (never past the balance); the right call pays double. A true 50/50 with no house
   edge, so the cap and perDay keep it small (and the log: one record per toss, about
   120 characters). A "toss" spend keeps { bet, call, side, won } and costs 0. */
/* Player banks (rev 1.58.0): an admin gives or takes tokens and shells, and shards by rarity from rev 1.65.0
   (Admin view, js/adminui.js). Each change is a "bank" spend in the player's own file { tokens, shells, shards?,
   note } (cost 0; by = the admin). max: the most one change may move; note: its longest note. */
export const BANK = { kind: "bank", max: 9999, note: 80 };
/* Admin adjustments (rev 1.65.0, user: one panel for every player value now that the data is in the cloud).
   "adj" spends in the player's own file (cost 0, by = the admin), rules in js/adjust.js:
   role stat {pet, d: [5 stat points]}, reset {pet} (training and race points before it stop counting),
   mood {pet, m -2..2}, undo {of: id of an adj or bank record}, log {what} (a direct edit:
   pours, pets, goals, away days, colour, message). maxStat: the most one stat change may move. */
export const ADMIN = { kind: "adj", note: 80, maxStat: 99 };
export const TOSS = { kind: "toss", max: 25, perDay: 20, sides: ["shell", "pearl"], secs: 1.7 };
/* Blackjack (rev 1.52.0; rules js/blackjack.js, table js/bjui.js): shells (BJ_STAKE), an endless deck, the dealer
   stands on all 17s, blackjack pays 2 to 1 (rev 1.58.0; was 3 to 2 rounded down), five cards without a bust win
   (rev 1.58.0), double on the first two cards, no split or insurance. About 102% back with good play.
   "bj" spends cost 0: { role: "deal", bet } at the deal (the stake goes at once), then { role: "end", hand (the deal's
   id), bet (a double's extra stake, else 0), won, res, pc, dc } when it ends. A hand left unfinished loses its stake.
   perDay hands a day; step = seconds between the dealer's cards. */
export const BJ = { kind: "bj", perDay: 20, step: 0.6 };
/* Pet slots (rev 1.66.0; rules js/slots.js, machine js/slotsui.js): three reels, three rows, five lines (each row and both
   diagonals). A stake covers all five, a fifth of it on each. reel: each picture's pet (null = the wild, drawn as a
   pearl), its stops out of 22 on every reel, and what three on a line pay (x that line's share). lines: the row (0 top)
   on each reel. Comes to 92.6% back. A "slot" spend keeps { bet, won, r: [each reel's stop] } and costs 0.
   perDay spins a day; secs = when each reel stops. */
export const SLOT = { kind: "slot", perDay: 50, secs: [0.9, 1.35, 1.9],
                      lines: [[1, 1, 1], [0, 0, 0], [2, 2, 2], [0, 1, 2], [2, 1, 0]],
                      reel: [{ pet: 0, stops: 6, pay: 4 }, { pet: 7, stops: 5, pay: 6 }, { pet: 15, stops: 4, pay: 10 },
                             { pet: 16, stops: 3, pay: 15 }, { pet: 21, stops: 2, pay: 25 }, { pet: null, stops: 2, pay: 75 }] };
/* Old game records (rev 1.66.0, js/compact.js): plays more than `keep` days back become one total per game and
   day; months that ended more than `month` days ago, one per game and month. */
export const LOG = { keep: 2, month: 35 };
/* Pet races (rev 1.46.0, js/race.js): your pet against five others; a stake on any racer,
   to win or to finish in the first three. A "race" spend keeps { pet, cur, bet, on, type,
   won, place, xp, d } (cost = the stake for tokens, 0 for shells, as shell Plinko).
   base: average stat by rarity (Common .. ???, pen reward, dragon). edge: the share of a
   fair payout paid. maxMult / tokenMax cap one win (120 shells, 8 tokens). */
/* Personal hats (rev 1.49.2): a hat an admin gives to one person in Settings
   (_settings.json "hats": { name: key }). That person's pet wears it whenever it has no
   other hat on (the leader's crown or jester hat and holiday hats come first). Drawings
   in propart.js (PERSONAL_ART), editable in the Pet Studio. */
export const PERSONAL_HATS = [{ key: "fedora", name: "Safari fedora" }, { key: "dunce", name: "Dunce cap" }, { key: "byeatlas", name: "Trucker Hat" }, { key: "plunger", name: "Plunger" }, { key: "salmon", name: "Salmon" }, { key: "cowgirl", name: "Tie-dye cowgirl hat" }];
export const RACE_KIND  = "race";
export const RACE_HOUSE = -1;                /* "pet" of a house race: six strangers, none of them yours (rev 1.47.0) */
export const RACE_STATS = ["Start", "Speed", "Stamina", "Burst", "Focus"];
/* What each stat does in a race (rev 1.59.0 tips; race.js runRace): reaction + acceleration, top speed,
   how late and how much it fades, burst chance + strength, stumble chance + length. */
export const STAT_TEXT = [
  "Leaves the block sooner and gets up to speed faster.",
  "Top speed. Counts in every race.",
  "Keeps its speed late in the race. Counts most in a Long race, not at all in a Sprint.",
  "More and stronger bursts of speed.",
  "Fewer and shorter stumbles."];
export const RACE = { lanes: 6, tokenBet: 1, track: 100,
                      base: [40, 44, 48, 53, 58, 58, 62], spread: 26, house: [230, 290], perPlayer: 6, drop: 5, statMax: 99, moodSpeed: 0.006,
                      xp: [30, 20, 14, 10, 8, 6], levelXp: 50, maxLevel: 50,
                      edge: 0.88, tokenEdge: 0.92, maxMult: 12, tokenMax: 8, oddsRuns: 400, fair: 0,
                      /* rev 1.61.0 (user): back to the house edge, about 84% (shells) and 77% (tokens) back.
                         fair: a bet the payout cap pushes under this share of a fair payout is not offered (0 = off) */
                      countSecs: 3, endSecs: 2.5, rate: 1.35, laughSecs: 2.8,
                      form: 0.04, speedK: 0.009, react: [0.15, 0.25], ghosts: 3 };   /* rev 1.58.0: less luck, stats count more (was 0.1 / 0.006 / 0.1, 0.5) */     /* rate: the track plays this much faster than the race's clock */
/* Training (rev 1.57.0): pets grow by training, not by racing. Races pay purses only.
   since: from this day race and 1v1 records give no stat points (older ones keep theirs).
   drownSince (rev 1.57.3): a drowning from this day on puts the pet's stats back to its species' values.
   Energy comes from today's water: energyMax at 100% of the day's goal, none past it.
   A session at a facility costs energy and raises its stat (main) and a linked one (link).
   Below `safe` energy a session can fail (failStep % per point under it): no gain, mood drops,
   and the stat loses what one level-1 session (main[0]) would add there, at most failLose
   (rev 1.64.2, user: a flat 2 wiped out many sessions at high stats; older fails re-counted).
   Facilities level up every facEvery sessions (1-5).
   Crew (rev 1.64.2, user: trained pets should help, not random turn-ups): every crew pet (up to
   crewMax) helps every session at any facility: crewBase + crewStat x its own stat there from
   liftFrom (0) to liftFrom + liftSpan (full); a friend's help x crewFriend; side + crewSide each.
   Bond: bondDay for each day it trained with the pet; a friend at friendAt. friend: race help only.
   Mood (-2 Awful .. 2 Great) multiplies gains; a lucky session (hit) is x hitMult and
   lifts mood; a treat lifts it for treatCost shells, one a pet a day. */
/* rev 1.63.0 (user 2026-12-10: any mix of sessions must be able to spend all the energy): costs are 20s and a 10,
   and energy comes in steps of energyStep, so whatever is left is always a multiple of 10 the Float Tank can use
   (was 18 / 20 / 18 / 20 / 12 on any whole number: five 18s left 10, under the Float Tank's 12). */
export const TRAIN = { kind: "train", since: "2026-12-03", drownSince: "2026-12-04", energyMax: 100, energyStep: 10,
                       cost: [20, 20, 20, 20, 10], link: [1, 3, 4, 0, -1], main: [3, 3.5, 4, 4.5, 5], focusMain: 0.8,
                       side: 1.1, safe: 40, failStep: 1, focusFail: 0.5, failLose: 2,
                       facEvery: 12, facMax: 5, crewMax: 5,
                       crewBase: 0.06, crewStat: 0.12, liftFrom: 40, liftSpan: 50, crewFriend: 1.5, crewSide: 0.03, specialAt: 60,
                       bondDay: 10, friendAt: 80, friend: 1.25,
                       mood: [0.75, 0.88, 1, 1.1, 1.2], hit: 0.08, hitMult: 1.5,
                       treatKind: "treat", treatCost: 4, crewKind: "crew" };
export const FACILITIES = ["Dive Block", "Lap Lane", "Deep End", "Wave Pool", "Float Tank"];
/* Growth (rev 1.62.0, user 2026-12-09: pets reached Legend in 3-5 days; S in about 3 weeks of daily
   training, and every species able to reach 99 in every stat: rarer pets just start higher).
   bands: [stat value, share of each training point it gets from there up] (full below the first);
   counted again from every stored session, so older training is re-scored too. focusOnly: the
   Float Tank (cost 10 since rev 1.63.0; 12, was 6) trains Focus alone (its side gain went to Speed). */
export const GROWTH = { bands: [[57, 0.5], [64, 0.28], [71, 0.14], [78, 0.07], [86, 0.035], [92, 0.018]], focusOnly: 4,
                        tier: [0.5, 0.6, 0.72, 0.86, 1, 1, 1] };
/* tier: share of each training point by rarity (Common, Uncommon, Rare, Epic, ???, pen reward, dragon).
   Measured (scratchpad season.mjs, goal met on weekdays, half on weekends, 6 races a day): S in about
   41 / 35 / 29 / 23 / 17 days, SS in about 76 / 64 / 56 / 44 / 38; a rating near 87-93 after 120 days. */
/* The crew in races (rev 1.62.0, user: crew should help races too, so levelling more pets pays):
   each crew pet adds (its rating - from) / per to every stat of the pet racing, x TRAIN.friend for a
   friend. Five crew rated 90 = +4 each (the dragon's aura is +5). Purse races, 1v1, and other
   players' pets racing as rivals; not house races. */
export const CREW_RACE = { from: 50, per: 50 };
export const MOODS = ["Awful", "Bad", "Normal", "Good", "Great"];
/* Ranks by rating (the average of the five stats): the letter for every racer. */
export const RANKS = [["G", 0], ["F", 36], ["E", 43], ["D", 50], ["C", 57], ["B", 64], ["A", 71], ["S", 78], ["SS", 86]];
/* Race classes (rev 1.57.0): the five others are drawn with ratings lo..hi, so training
   decides the race. purse: shells for 1st, 2nd, 3rd; tricks: the chance a stranger knows one.
   Rev 1.58.0 (user): free to enter and open to every pet (there was an entry fee, and a pet
   rated over a class's cap was locked out of it). Purses about half the old ones (rev 1.58.1,
   user: free entry, so smaller purses), Ocean and Legend a little richer so a top pet earns
   most in a hard class. A pet's suggested class: the highest with lo <= rating - SUGGEST.
   Rivals (rev 1.58.1, user): up to RACE.ghosts of the five are other players' pets rated
   lo..hi, racing as they are today (stats, tricks, mood, dragon aura); the rest are strangers.
   Rev 1.62.0 (user 2026-12-09: ~100 a day at rating 85, ~200 at 95, pet with 2 tricks, 6 races in
   its best class): Ocean 30/16/8 (was 42/22/11), Legend 90/23/5 (was 90/46/23): 1st keeps its pay,
   so only a pet that wins often earns well. Measured 75 / 85 / 95 = 75 / 102 / 189 a day. */
export const RACE_CLASSES = [
  { key: "puddle", name: "Puddle Cup",  lo: 40, hi: 49, fee: 2,  purse: [7, 3, 1],    tricks: 0 },
  { key: "pond",   name: "Pond Stakes", lo: 47, hi: 56, fee: 4,  purse: [12, 7, 3],   tricks: 0 },
  { key: "lake",   name: "Lake Derby",  lo: 54, hi: 63, fee: 6,  purse: [19, 11, 5],  tricks: 0.2 },
  { key: "sea",    name: "Sea Cup",     lo: 61, hi: 70, fee: 8,  purse: [27, 14, 7],  tricks: 0.4 },
  { key: "ocean",  name: "Ocean Crown", lo: 68, hi: 77, fee: 10, purse: [38, 21, 8],  tricks: 0.6 },
  { key: "legend", name: "Legend Run",  lo: 74, hi: 86, fee: 12, purse: [90, 23, 5],  tricks: 0.85, both: true }];
/* Purse cut (rev 1.65.1, user 2026-12-20: a strong pet parked in Sea Cup out-earned Ocean Crown, so
   nobody climbed): a pet rated more than `over` points above a class's top (hi) takes `per` less of
   the purse for each point past that, down to `floor`. The top class is never cut. With Ocean
   38/21/8 (was 30/16/8) each class pays best in its own band; measured with 2 tricks, a day's
   6 races at its best class: rating 76 / 85 / 94 = 69 / 118 / 200 (about the same as before). */
export const RACE_CUT = { over: 3, per: 0.08, floor: 0.25 };
/* Legend runs (rev 1.60.0): every rival knows two tricks (`both`). A run could also make the pet
   forget a trick (records keep forgot = the slot); removed in rev 1.62.0 (user), old records still count. */
/* "Suggested" (rev 1.58.4): the class that pays the pet the most on average, from `runs` test races
   per class on fixed seeds; only classes it can reach are tried (lo <= rating + above, hi >= rating - below). */
export const RACE_SUGGEST = { runs: 80, above: 3, below: 18 };
/* Distances: the track's length in the race's units (100 = the house race). */
export const DISTANCES = [{ key: "sprint", name: "Sprint", len: 60 }, { key: "mile", name: "Mile", len: 100 }, { key: "long", name: "Long", len: 160 }];
/* Tricks (rev 1.57.0): learned for shells, two per pet (slot 2 from rank B). */
export const TRICK_KIND = "trick";
export const TRICKS = [
  { key: "quick", name: "Quick Start",  stat: 0, cost: 30, text: "Leaves the block sooner and gets up to speed faster." },
  { key: "draft", name: "Slipstream",   stat: 1, cost: 30, text: "Faster while chasing, from a third of the way to four fifths." },
  { key: "wind",  name: "Second Wind",  stat: 2, cost: 30, text: "Tires a lot less from two thirds of the way." },
  { key: "kick",  name: "Last Splash",  stat: 3, cost: 30, text: "A sure burst near the finish." },
  { key: "calm",  name: "Cool Head",    stat: 4, cost: 30, text: "Stumbles far less, never in the last third." },
  { key: "lead",  name: "Front Runner", stat: 1, cost: 30, text: "Faster while in front, for the first three fifths." }];
export const TRICK_SLOT2 = 64;           /* rating for the second slot (rank B) */
/* Live 1v1 races (rev 1.49.0): one player's pet against another's, nothing staked, no
   experience, no daily limit. All of it is "duel" spends of cost 0, each in its writer's
   own file: role "ask" { to, pet } (open until answered, taken back or the day ends),
   "drop" { ask } (taken back), "pass" { ask, from } (declined), "take" { ask, from, pet,
   vs, st, vst, hue, vhue, seed, win, secs, t } (accepted: the race, replayed from its seed
   by every open page). lead: seconds from the accept to the start, so every page has the
   record by then; endSecs: how long the result stays up. */
export const DUEL = { kind: "duel", lead: 7, endSecs: 6, perDay: 3,
                      /* rev 1.60.0: a betting window. A race accepted now starts betLead s after it is taken (it keeps
                         `lead` in its record; older ones start after `lead`); bets close betClose s before the start.
                         Anyone may back either pet at the booker's odds, 1..betMax shells (kind betKind). */
                      betLead: 67, betClose: 7, betMax: 100, betKind: "duelbet",
                      /* rev 1.64.0: race chat (js/duelchat.js), live only; the cloud Worker also caps a line at 80 */
                      chatMax: 80, chatGap: 1500 };
/* Shells for a token (rev 1.60.0): a "swap" spend { shells, tokens: 1 } in the player's own file. */
export const SWAP = { kind: "swap", shells: 1000 };
/* Trades between players (rev 1.64.0, js/trade.js): gifts and offers, a cap per side of one trade and
   a number sent a day (my picks, told the user; change them here). */
export const TRADE = { kind: "trade", maxShells: 250, maxTokens: 25, perDay: 10 };
/* The complaints box (rev 1.62.0, user 2026-12-09: a gag): a complaint is shredded on screen and never kept. Only
   who and when is saved (a "gripe" spend, cost 0), for the Whiners block in the recaps. perDay: past it the
   shredder still runs but nothing more is counted. */
export const GRIPE = { kind: "gripe", perDay: 25 };
/* Luck (rev 1.61.0) was removed in rev 1.65.3 (user 2026-12-21: players held it near full and won hundreds of shells).
   Past payouts keep the `won` they stored; old "luck" fields on spends and adj records are ignored. */
export const LIVE_SUBDIR  = "_live";       /* drops shared with every open shop */
export const LIVE_POLL_MS = 1000;
export const LIVE_KEEP_MS = 120000;        /* drop files older than this are cleared */
export const LIVE_SHOW_MS = 9000;          /* a drop seen later than this shows as a result only */

/* ---- files ---- */
export const SETTINGS_FILE  = "_settings.json";
export const REMOVED_SUBDIR = "_removed";
/* Old HTA writers: a copy of the retired HTA left open still rewrites participant files
   (at format 21, dropping every web-only field: spends, day logs, looks). Each sighting
   is logged in ALERTS_SUBDIR/HTA_LOG (a sub-folder, which the HTA never reads) and listed
   in Diagnostics; the banner shows only while a file is still HTA-written. */
export const ALERTS_SUBDIR  = "_alerts";
export const HTA_LOG        = "hta.json";
/* Pet art for this folder only, saved there by the Pet Studio for testing. While it
   is there it replaces the site's pets/pets.json; delete it to go back. */
export const FOLDER_PETS_FILE = "_pets.json";
/* The first page to connect each day copies every .json into _backup/YYYY-MM-DD/,
   before anything is written that day. Older days are cleared after this many. */
export const BACKUP_SUBDIR    = "_backup";
export const BACKUP_KEEP_DAYS = 14;
/* The daily backup is taken in the evening (rev 1.37.1, user choice): by the first page open
   at or after BACKUP_HOUR, or, when none was open then, by the first page the next morning
   (filed under the evening it belongs to, before anything is written that day). */
export const BACKUP_HOUR      = 18;

/* ---- cloud (rev 1.38.0) ----
   The challenge held online by the Worker in cloud/ (one Durable Object), reached with
   an access code instead of a folder (js/cloud.js). CLOUD_URL is the Worker's address;
   while it is blank the gate asks for one. Deployed 2026-10-30 (rev 1.38.1). */
export const CLOUD_URL        = "https://water-cloud.ryan-clark-54d.workers.dev";
export const CLOUD_TIMEOUT_MS = 20000;
export const CLOUD_TRIES      = 6;          /* merge-and-send rounds before a save gives up */
export const CLOUD_PING_MS    = 25000;      /* keeps the socket open through proxies */
export const CLOUD_RETRY_MS   = [1000, 2000, 5000, 10000, 30000];
export const CLOUD_LIVE_FALLBACK_MS = 10000; /* live events are asked for this often while the socket is down */
export const CLOUD_POLL_FAILS = 3;          /* polls that may fail in a row before the page shows the gate */
export const IMPORT_CHUNK     = 40;
export const BUNDLE_FORMAT    = "awc-cloud-backup";
/* Written into a data folder once it has been imported to the cloud: folder pages stop
   writing to it and ask for an access code. */
export const MOVED_FILE       = "_moved.json";

/* ---- updates ----
   Every file the page is made of. When a new version is out, these are re-fetched
   past the browser cache before reloading, so old and new modules never mix. */
export const SITE_FILES = ["./", "app.css",
  "js/app.js", "js/art.js", "js/bottle.js", "js/cloud.js", "js/cloudui.js", "js/config.js", "js/glass.js", "js/guard.js", "js/hatui.js", "js/prices.js", "js/live.js", "js/model.js", "js/msg.js", "js/hydration.js", "js/hydfx.js", "js/themefx.js", "js/monster.js", "js/monsterfx.js", "js/cosmetics.js", "js/styleart.js", "js/styleui.js", "js/pen1art.js", "js/pen2art.js", "js/pen3art.js", "js/propart.js", "js/petdefs.js",
  "js/pets.js", "js/plinko.js", "js/race.js", "js/raceui.js", "js/train.js", "js/trainui.js", "js/tour.js", "js/adjust.js", "js/admin.js", "js/adminui.js", "js/radial.js", "js/reveal.js", "js/shop.js", "js/shopui.js", "js/store.js", "js/blackjack.js", "js/bjui.js", "js/slots.js", "js/slotsui.js", "js/stakes.js", "js/compact.js", "js/dragon.js", "js/dither.js", "js/pile.js", "js/market.js", "js/marketui.js", "js/housepot.js", "js/chestpop.js", "js/gripeui.js", "js/pingui.js", "js/duelchat.js", "js/trade.js", "js/tradeui.js", "js/ui.js", "js/util.js", "pets/pets.json", "changes.json"];
export const VERSION_CHECK_MS = 300000;

/* ---- goals (fallbacks; live values come from _settings.json) ---- */
export const GOAL_OZ           = 128;
/* The heading and the line above it, until a folder sets its own (_settings.json
   "title" / "tagline", written only when set). */
/* Holiday hats: from HOLIDAY_SPAN days before to HOLIDAY_SPAN days after each date,
   these replace the crown (goal met) and the jester hat (led, under goal) on pets and
   in every hat icon; every pet not leading wears the holiday's jester hat (rev 1.37.9).
   Drawings in propart.js (HOLIDAY_ART). An entry with a "theme" also gives the page that
   holiday's colours, background and goal effect (themefx.js), and its days can be set
   per folder in Settings > Events (art.js eventRange). */
export const HOLIDAY_HATS = [
  { name: "Halloween", m: 10, d: 31, crown: "witch",     jester: "pumpkin", theme: "halloween" },
  { name: "Christmas", m: 12, d: 25, crown: "santa",     jester: "elf", theme: "christmas" },
  { name: "New Year",  m: 1,  d: 1,  crown: "partyGold", jester: "partyStripe", theme: "newyear" },
  { name: "National Hydration Day", m: 6, d: 23, span: 0, crown: "dropCrown", jester: "splashHat" }
];
/* National Hydration Day: a banner, a water background, a goal wave, and rewards from
   that day's pours (hydration.js): a shell per ozPerShell and a token per ozPerToken,
   counted up to each person's cap; goalShells for reaching the goal; teamShells for
   everyone who poured when the team splash (all pours vs all goals) is met. */
/* A goal glass on an event day (rev 1.37.11): its water colour and what moves in it
   (glass.js drawGoalFx), by the holiday's theme ("hydration" for Hydration Day). */
export const GOAL_FX = {
  halloween: { color: "#68d35a", fx: "potion" },    /* a bubbling potion */
  christmas: { color: "#d8323f", fx: "globe" },     /* candy-cane stripes (glass.js drawCane) + snow-globe flakes */
  newyear:   { color: "#f2cf6e", fx: "fizz" },      /* champagne */
  hydration: { color: "#2ec5f2", fx: "shimmer" }    /* sunlit water */
};
export const HYD_DAY = { name: "National Hydration Day", m: 6, d: 23, ozPerShell: 5, ozPerToken: 10, goalShells: 10, teamShells: 5 };
export const HOLIDAY_SPAN = 1;
/* Shells: the Style shop's own currency, apart from goal tokens. Each day a person
   logs any water earns shells: 1 the first day, one more for each day in a row, up to
   SHELL_MAX a day; a weekday without a pour starts again at 1. A SHELL_FREE_DAYS day
   (the weekend) without a pour pays nothing but does not break the run; a pour on one
   still counts as a day in the run. Counted from the entries
   themselves, from SHELLS_SINCE on (no backlog). Spends of SHELL_KINDS are paid in
   shells, never tokens. */
export const SHELL_MAX         = 5;
export const SHELL_FREE_DAYS   = [0, 6];        /* getDay(): Sunday, Saturday */
export const SHELLS_SINCE      = "2026-10-21";
export const SHELL_KINDS       = ["cosmetic", "paint"];
/* Day wins: the top score of a finished day, with the goal met, pays WIN_SHELLS, split
   between everyone tied on it (rounded up), from SHELLS_SINCE. The
   winners' pets wear a medal the next day. */
export const WIN_SHELLS        = 10;
export const DEFAULT_TITLE     = "Water Challenge";
export const DEFAULT_TAGLINE   = "Drink responsibly. Brag irresponsibly.";
export const TITLE_MAX         = 40;
export const TAGLINE_MAX       = 80;
export const ANNUAL_GOAL_OZ    = 20800;
export const YEAR_DAYS         = 365;
export const LEGACY_FLAT_UNTIL = "2026-09-14";
export const GOAL_EPSILON      = 0.0001;
export const SCORE_TOP         = 2;
export const RATIO_EPSILON     = 0.0005;
export const TIE_EPSILON       = 0.05;

export const QUICK_SIZES    = [8, 12, 16.9, 20, 24, 32, 40, 64];
export const DEFAULT_AMOUNT = 8;
export const MSG_MAX        = 140;   /* characters in a glass message (msg.js); the cloud Worker checks it too */
export const MSG_PING_DAYS  = 2;     /* an @ mention pops up for a message up to this many days old (rev 1.63.0) */
export const LONG_PRESS_MS  = 450;   /* touch: hold a glass this long for the pour menu */
export const PRESS_SLOP     = 10;    /* px a finger may move before the press counts as a scroll */
/* "by" values that are not people, so never offered as a username */
export const NOT_USERS = ["", "?", "unknown", "hidrate", "test"];

export const POLL_MS        = 6000;
export const POLL_HIDDEN_MS = 30000;
export const ACTIVITY_LIMIT = 80;
export const CHART_DAYS     = 28;

/* ---- streaks ---- */
export const STREAK_MODE           = "both";  /* "both" | "wins" | "goal" | "best" */
export const STREAK_TIE_RULE       = "win";   /* "win" | "hold" | "loss" */
export const STREAK_SKIP_IDLE_DAYS = true;
export const STREAK_MAX_IDLE_RUN   = 4;
export const STREAK_MAX_LOOKBACK   = 180;

export const CARD_ORDER   = "rank";

/* ---- pets ---- */
export const EGG_ENABLED = true;
/* The second pen (format 22 only): kinds PEN2_FIRST .. PEN2_FIRST + 24, opened for
   good the first time all 25 first-pen pets are alive at once. Kind PEN2_FIRST + i
   has first-pen kind i's rarity; drawings in js/pen2art.js. */
export const PEN2_FIRST = 27;
export const PEN2_NAMES = [
  "Tadpole","Starfish","Clam","Dolphin","Manta Ray","Old Boot",
  "Shrimp","Guppy","Sea Urchin","Hermit Crab","Koi",
  "Seahorse","Lobster","Squid","Puffin","Walrus",
  "Orca","Hammerhead","Anglerfish","Manatee","Polar Bear",
  "Kraken","Leafy Sea Dragon","Coelacanth","Kelpie"
];
/* The third pen: kinds PEN3_FIRST .. PEN3_FIRST + 24, first opened when all 50 pets
   of the first two pens are alive at once, and open only while they are (pets.js pen3Open). Mythical, from all over. Kind
   PEN3_FIRST + i has first-pen kind i's rarity; drawings in js/pen3art.js. */
export const PEN3_FIRST = 52;
export const PEN3_NAMES = [
  "Kappa","Selkie","Nixie","Mermaid","Hippocampus","Mimic",
  "Jackalope","Will-o'-Wisp","Tiddalik","Bunyip","Pixie",
  "Sea-Goat","Cockatrice","Wyvern","Yeti","Umibozu",
  "Griffin","Pegasus","Unicorn","Kitsune","Sphinx",
  "Phoenix","Hydra","Leviathan","Cerberus"
];
export const PET_NAMES = [
  "Duck","Frog","Turtle","Whale","Octopus","???",
  "Goldfish","Crab","Snail","Penguin","Seal",
  "Swan","Jellyfish","Beaver","Hippo","Pufferfish",
  "Shark","Alligator","Flamingo","Platypus","Otter",
  "Narwhal","Axolotl","Nessie","Cat in a Ring",
  "Homunculus","Dragon",
  ...PEN2_NAMES,
  ...PEN3_NAMES,
  "Automaton"
];
/* PET_NAMES can be renamed by pets/pets.json; these never change (icon hues use them). */
export const PET_BASE_NAMES = PET_NAMES.slice();
export const PET_BINS = [
  { name: "Common",   weight: 60, kinds: [0, 1, 2, 6, 7, 8, 9, 10] },
  { name: "Uncommon", weight: 20, kinds: [3, 4, 11, 12, 13, 14, 15] },
  { name: "Rare",     weight: 10, kinds: [16, 17, 18, 19, 20] },
  { name: "Epic",     weight: 5,  kinds: [21, 22, 23, 24] },
  { name: "???",      weight: 1,  kinds: [5] }
];
export const PEN2_BINS = PET_BINS.map(b => ({ name: b.name, weight: b.weight, kinds: b.kinds.map(k => k + PEN2_FIRST) }));
export const PEN3_BINS = PET_BINS.map(b => ({ name: b.name, weight: b.weight, kinds: b.kinds.map(k => k + PEN3_FIRST) }));
/* Where each pen's kinds start (index = pen number), and what they are called. */
export const PEN_STARTS = [null, 0, PEN2_FIRST, PEN3_FIRST];
export const PEN_LABELS = [null, "First pen", "Second pen", "Third pen"];
export const PET_COUNT        = 25;                /* per pen */
export const HOMUNCULUS_KIND  = 25;
export const MYSTERY_KIND     = 26;
export const MYSTERY_CHANCE   = 0.006;
/* The dragon (rev 1.53.0, js/dragon.js): stays the `stay` weekdays after the day it came (rev 1.53.1), then may leave on each later
   weekday (chance `leave`); can't drown; no new pets are rolled while it stays (goal tokens still count);
   its owner may send it away. Comes at a level from `lv` with `perLevel` stat points per level above 1, and
   brings a hoard of `tokens` and `shells` (whole numbers in each range). Rolls before `since` bring no hoard. */
export const DRAGON = { since: "2026-11-24", stay: 2, leave: 1 / 3, lv: [3, 8], perLevel: 3, tokens: [1, 10], shells: [10, 100],
                         aura: 5 };    /* rev 1.54.0: while it stays, every one of the owner's pets races with +aura on each stat */
export const AUTOMATON_KIND   = PEN3_FIRST + 25;   /* 77, the second pen's reward */
export const PET_MAX          = AUTOMATON_KIND + 1; /* every kind: three pens, both rewards, the dragon */
/* Full-pen rewards (index = pen): all 25 of that pen alive at once brings it; lose one
   and it goes until they are whole again. */
export const PEN_REWARDS = [null, { kind: HOMUNCULUS_KIND, hue: 210, verb: "made" }, { kind: AUTOMATON_KIND, hue: 195, verb: "built" }];
export const PET_NO_PET       = -1;

/* ---- monster week (js/monster.js rules, js/monsterfx.js looks; rev 1.42.0) ----
   From the first Monday of each month to that Sunday. since: the first week that counts.
   hpShare: health = everyone's Monday-Friday goals x this. Beaten: shells + tokens for
   everyone who hit it. regrow: the kraken's overnight heal (share of its health); feed:
   the heal a drowned pet gives it; soak: what a drowner's pours do after that.
   days: how long a fight runs from its Monday. next (rev 1.62.0, user 2026-12-09: the first monster
   fell in 3 days): fights from `from` on run Monday to Friday with more health and pay 50 shells
   (user 2026-12-09). Earlier fights keep
   their rules, so a fight already won stays won. */
export const MONSTER = { since: "2026-12-01", hpShare: 0.75, days: 7, shells: 20, tokens: 5, regrow: 0.1, feed: 0.1, soak: 0.5,
                         next: { from: "2027-01-01", days: 5, hpShare: 0.9, shells: 50 } };
/* ---- the Wet Street Exchange: a stock market of the players' pets (js/market.js rules,
   js/marketui.js page; rev 1.56.0) ----
   An owner lists a pet; anyone else invests shells in it. A pet's price comes from its own
   races: form = its places over the last `form` races (1st = 1 .. 6th = 0), blended with an
   average pet's `prior` worth `priorWeight` races, so a new pet starts in the middle and its
   record counts more with every race; price = (base + span x form) x activity, where
   activity runs from idleFloor (no races in `week` days) up to 1 at `busy` races that week.
   A buy pays `fee` of its amount into the pet's kickback pot; each race the pet runs pays the
   owner `payout` of the pot. A sale pays the shares' worth rounded to the nearest shell. An
   owner lists up to `maxListed` pets; a pet taken off keeps the price it had at that moment. */
/* Prices (rev 1.59.0; was form by place only, any class alike): value = rankW x rank (the pet's rating
   then) + the rest x perf. perf starts at the rating and moves like a chess rating: a race's result
   (1st = 1 .. 6th = 0) against what perf expects in that class (1 / (1 + e^((classMid - perf) / spread));
   a race before the classes: even), times k. A Legend win moves it most, a Puddle loss drops it most.
   price = mid x grow ^ ((value - at) / 10) x activity: a typical pet (value 55) ~25. */
export const MARKET = {
  kind: "stock", maxTrade: 999, maxListed: 3, fee: 0.05, payout: 0.25,
  mid: 25, at: 55, grow: 1.6, rankW: 0.5, k: 6, spread: 10, avgOf: 20, week: 7, busy: 10, idleFloor: 0.8
};
export const JOKE_KIND        = 5;
export const GRAVE_LINES = [
  "You did this to me.",
  "I trusted you.",
  "I hope you're hydrated now.",
  "Was the extra glass worth it?",
  "I hate you.",
  "Tell my family I went quickly.",
  "This is on you, and you know it.",
  "I would not have done this to you."
];

/* ---- bottle sync (js/bottle.js) ---- */
export const HIDRATE_TAG       = "hidrate";     /* "by" on bottle entries */
export const HIDRATE_LABEL     = "bottle";      /* how the activity list shows it */
export const BOTTLE_USER       = "rclark";      /* the one username that sees and runs the sync */
export const BOTTLE_BUCKET_MIN = 5;             /* sips grouped into 5-minute entries */
export const BOTTLE_SIP_LIMIT  = 500;
export const BOTTLE_TIMEOUT_MS = 20000;

/* ---- locks (sidecar .lock files shared by every page on the folder) ---- */
export const LOCK_RETRIES  = 24;
export const LOCK_WAIT_MS  = 70;
export const LOCK_STALE_MS = 15000;

/* ---- colours ---- */
export const PARTICIPANT_COLORS = [
  "#60a5fa","#38bdf8","#22d3ee","#2dd4bf",
  "#14b8a6","#34d399","#4ade80","#a3e635",
  "#f472b6","#e879f9","#c084fc","#a78bfa",
  "#818cf8","#fb923c","#f87171","#fb7185"
];
export const OVERFILL_COLOR = "#facc15";
export const DANGER_COLOR   = "#8e1420";

/* ---- masking past the cap ---- */
export const MASK_STYLE = "symbols";   /* "letters" | "symbols" */
export const MASK_MS    = 380;
export const MASK_CHURN = 0.45;
export const MASK_POOL  = "abcdefghijkmnopqrstuvwxyz";

/* ---- water animation ---- */
export const ANIM_FPS       = 60;
export const IDLE_FPS       = 30;
export const DUCK_SINK_SECS = 2.2;
export const WAVE_STEP_BIG  = 4;
export const WAVE_STEP_SMALL = 6;
export const GHOST_MIN_W    = 100;
export const LEVEL_EASE     = 0.10;
export const AMBIENT_AMP    = 1.5;
export const FILL_AMP       = 9;
export const SPLASH_AMP     = 15;
export const AMP_DECAY      = 0.945;
export const WAVE_SPEED     = 0.06;
export const WAVE_K1        = 0.055;
export const WAVE_K2        = 0.031;
export const SURFACE_BAND   = 3;
export const BUBBLES_PER_GLASS = 7;
export const BUBBLE_MIN_R   = 1.6;
export const BUBBLE_MAX_R   = 4.0;
export const BUBBLE_SPEED_MIN = 0.30;
export const BUBBLE_SPEED_MAX = 0.85;
export const BUBBLE_WOBBLE  = 2.4;
/* Pet motion. Applied around the drawing (position, facing, tilt, tint), never
   inside the shapes, so it survives new pet graphics. Times in seconds. */
export const PET_MOTION     = true;
/* Pet size and swim range. r = min(glass width x PET_R_SHARE, PET_R_MAX), so a glass
   is 3.9 to 4.1 r wide. A pet swims SWIM_RANGE of the width either side of the middle,
   less when its drawing reaches further than that leaves room for, and always keeps
   WALL_GAP_R from the walls, facing either way. The Pet Studio draws these limits. */
export const PET_R_SHARE    = 0.26;
export const PET_R_MAX      = 30;
export const SWIM_RANGE     = 0.21;
export const WALL_GAP_R     = 0.06;
/* A drawn pet can also set its own swim range ("range" in pets.json, 0 to 1 of
   SWIM_RANGE) so a big creature wanders less; the reach limit still applies. */

/* The narrowest glass in pet radii: half its width, how far a drawing can reach and
   still swim a given share of the range, and how deep it is full (surface to floor),
   which is the Pet Studio's floor line. The Studio draws these. */
/* The glass floor sits this far above the inside bottom (px): pets stand and rest on it. */
export const FLOOR_GAP = 2;
/* The bank pile (rev 1.55.0, pile.js): tokens in the left bottom corner, shells in the right.
   Each balance shows the stage of the last `at[t / s]` value it reaches (pile.js STAGES); a stage is
   at most `height` of the glass tall; a coin is `item` px across (by glass width). Off when
   p.pile is false. */
export const PILE = { at: { t: [1, 2, 3, 4, 5, 10, 20, 35, 60, 100], s: [1, 2, 3, 5, 10, 25, 50, 100, 250, 500, 1000, 5000, 10000] },
                      height: 0.22, item: [9, 15] };
export function narrowCup() {
  const W = Math.round(CARD_MIN * GLASS_W_RATIO) - 8, r = Math.min(W * PET_R_SHARE, PET_R_MAX), wr = W / r;
  const H = Math.round(CARD_MIN * GLASS_H_RATIO) - 7;
  return { half: wr / 2, swim: SWIM_RANGE * wr, reachFor: range => wr / 2 - range * SWIM_RANGE * wr - WALL_GAP_R,
           floor: (H - FLOOR_GAP - SURFACE_BAND) / r };
}
export const DIVE_EVERY     = [25, 60];   /* random gap between dives */
export const HOP_EVERY      = [9, 24];    /* random gap between small hops */
/* Visits: now and then a pet beams over to another glass on the page, plays there, then
   beams home. Nothing is saved: one timetable worked out from the clock, so every
   screen shows the same visit (glass.js planFor). */
export const VISIT_SLOT_SECS = 75;        /* one shared timetable: at most one visit per slot (rev 1.38.8) */
export const VISIT_SLOT_CHANCE = 0.4;     /* the chance a slot has one: about one visit every 3 minutes */
export const VISIT_START_SPREAD = 10;     /* seconds into its slot a visit may start */
export const VISIT_STAY      = [20, 45];  /* seconds it stays */
export const VISIT_BEAM_SECS = 1.7;       /* beaming out, and beaming in (rev 1.38.8) */
export const VISIT_BEAM_GAP  = 0.25;      /* nowhere, between the two */
export const VISIT_PLAY      = 0.3;       /* dive and hop gaps scale by this for guest and host */
export const VISIT_MIN_LEVEL = 0.15;      /* both glasses need this much water */
/* A dive is one continuous path: down and forward, back up, out of the water on a
   gravity arc at the speed it rose, and a splash on landing. */
export const DIVE_UNDER_SECS = 2.3;       /* time under the surface */
export const DIVE_DEPTH_R   = 3.2;        /* deepest a dive goes, in pet radii (and 60% of the water) */
export const DIVE_FORWARD_R = 1.6;        /* how far it swims forward over a dive, in pet radii */
export const GRAVITY_R      = 14;         /* pet radii per second squared, for jumps */
export const BREACH_R       = 1.15;       /* highest a jump out of the water goes, in pet radii */
export const BREACH_MIN_R   = 0.5;        /* a shallow dive still kicks out at least this high */
export const HOP_R          = 0.55;       /* small hop height, in pet radii */
export const TALLEST_PET_R  = 2.1;        /* highest point of any pet above its waterline (dragon horns) */
export const HOP_SECS       = 0.7;
/* A dive needs this much water under the surface, in pet radii, both now and where
   the level is heading. Below SURFACE_DEPTH_R mid-dive, the pet turns back up. */
export const DIVE_MIN_DEPTH_R = 2.4;
export const SURFACE_DEPTH_R  = 1.2;
/* Middle and bottom pets (zone, petdefs.js): a bottom pet walks the floor, level, with a
   bob in step (no hops); a middle pet bobs slowly and now and then shoots up through
   the surface like a dolphin, then glides back down to its depth. */
export const WALK_STEP_HZ   = 1.6;        /* steps a second at full drift speed */
export const WALK_BOB_R     = 0.06;       /* bob of each step, in pet radii */
export const MID_BOB_R      = 0.12;       /* a middle pet's slow bob */
export const LEAP_EVERY     = [18, 45];   /* random gap between a middle pet's leaps */
export const LEAP_UP_SECS   = 0.9;        /* up from its depth to the surface */
export const LEAP_DOWN_SECS = 1.6;        /* down from the surface to its depth */
export const LEAP_MIN_DEPTH_R = 1.0;      /* water above it a leap needs, in pet radii */
/* Flying pets (zone "air"): a hover bob, a slow sway, and now and then a skim down to
   touch the water (a ring where it touches) and back up. */
export const AIR_BOB_R      = 0.07;       /* hover bob, in pet radii */
export const AIR_BOB_HZ     = 0.32;       /* hover bobs a second */
export const AIR_SWAY       = 0.07;       /* sway, radians either way */
export const SKIM_EVERY     = [10, 26];   /* random gap between skims */
export const SKIM_SECS      = 1.5;        /* down and back up */
export const TURN_EASE      = 0.16;       /* how fast a pet turns to face its drift */
export const TURN_SKIP_CHANCE = 0.10;     /* at a side, the chance it keeps facing the way it was */
export const UNDERWATER_TINT = 0.42;      /* water colour over anything below the surface */

/* Pour: a stream falls into the glass when someone logs water. The level waits for
   the stream to land, then rises at POUR_EASE while it flows. */
export const POUR_SECS_MIN  = 0.8;
export const POUR_SECS_MAX  = 1.7;        /* reached at POUR_OZ_FULL or more */
export const POUR_OZ_FULL   = 48;
export const POUR_LAND      = 0.15;       /* share of the pour before the stream reaches the water */
export const POUR_TAIL      = 0.80;       /* share after which the stream's tail falls */
export const POUR_EASE      = 0.05;

/* Unlock: a reveal card on the machine that made the roll, then the pet drops in. */
export const DROP_SECS      = 0.9;
export const REVEAL_SPIN    = [70, 70, 80, 90, 110, 140, 180, 240, 330];   /* ms between rarity flashes */
export const REVEAL_HOLD_MS = 3200;       /* how long the revealed card stays */
/* Ripples (rev 1.44.0): a splash sends wavelets out along the water surface, both ways,
   with an echo off each wall (glass.js rippleAt). Lengths are for a 124 px glass. */
export const SPLASH_RINGS   = 3;          /* ripples a splash() sends, one after the other */
export const RIPPLE_SPEED   = 62;         /* px per second along the surface */
export const RIPPLE_LEN     = 24;         /* wavelength, px */
export const RIPPLE_WIDTH   = 16;         /* half-width of the moving wave packet, px */
export const RIPPLE_LIFE    = 1.5;        /* seconds until it has died away */
export const RIPPLE_AMP     = [2.4, 4.2]; /* height in px: a small splash, a big one */
export const RIPPLE_ECHO    = 0.55;       /* how much comes back off a wall */

/* Card layout. Each row holds as many cards as stay at least CARD_COMFORT wide (up to
   MAX_COLS); the rest wrap to the next row, centred. Widening the screen adds one
   column at a time (8 people: 4 + 4, 5 + 3, 6 + 2, 7 + 1, 8). The glass scales with the card.
   The glasses may use the screen's full width, up to WRAP_MAX, past the page's own
   1400 px column, so a big screen fits one row of up to MAX_COLS. */
export const CARD_MAX      = 212;
export const CARD_COMFORT  = 144;
export const CARD_MIN      = 100;
export const CARD_STEP     = 4;         /* sizes snap to this, so a resize rebuilds less often */
export const GLASS_W_RATIO = 132 / 188;
export const GLASS_H_RATIO = 246 / 188;
export const CARD_GAP      = 10;
export const MAX_COLS      = 8;
export const COMPACT_UNDER = 140;
export const WRAP_MAX      = 1880;
export const SHELL_PAD     = 18;
