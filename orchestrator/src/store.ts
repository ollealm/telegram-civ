// Orchestrator state, persisted as one JSON file next to the game save

import type { Pace } from "./pace.ts";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Refusal } from "./refusals.ts";

const FILE = resolve(process.env.RULER_STATE_FILE ?? "../data/game/orchestrator.json");
/** Where a held age's pictures wait for their hour, beside the state */
export const HELD_DIR = resolve(dirname(FILE), "held");
/** The rolls as they stood when a court rose (Olle, 2026-11-29): while the years pass, and while an age is held for its hour, the realm has moved on
 *  but the ruler has not been told. The clerk at the door, /status and /map answer from these, so nothing of the coming letters is told early (the
 *  clerk read the realm at AD 320 and the held letter itself, ten hours before the letters) */
export type Rolls = { year: string; briefing?: unknown; will?: string; plan?: string; dispatch?: string };
const ROLLS = resolve(dirname(FILE), "rolls.json");
export const rollsKept = (): Record<string, Rolls> => { try { return JSON.parse(readFileSync(ROLLS, "utf8")); } catch { return {}; } };
export const keepRolls = (rolls: Record<string, Rolls>) => { mkdirSync(dirname(ROLLS), { recursive: true }); writeFileSync(ROLLS, JSON.stringify(rolls)); };
export const rollsOf = (civ: string): Rolls | undefined => rollsKept()[civ];

export type ChatMessage = { from: "ruler" | "advisor"; text: string; /** an advisor's closing: its question marks are the loose ends' invitations, not a question left open */ closing?: boolean; /** the dispatch that opens an audience */ letter?: boolean };

/** Who the advisor is this game - made from the ruler's answers in the setup round, stable until /newgame */
export type Character = {
  name: string;
  /** Their station, as it follows the name ("the Lawspeaker") */
  title?: string;
  /** she | he - fixed at creation so every portrait, letter and saga agrees */
  pronouns?: string;
  /** Who they are and how they speak. Voice and background only: nothing in it bends their judgement. */
  sheet: string;
  /** The card they were chosen by - their pitch, walk of life and manner - kept from the choosing; for an advisor chosen before 2026-11-07, the sheet shortened once by /advisors */
  pitch?: string;
  walk?: string;
  manner?: string;
  /** The era their latest portrait shows them in: a new era of their people brings a new one, the same face in the new dress */
  portrait?: string;
};

/** One age of a reign as it was lived: the advisor's telling, the fork put to the ruler, what the ruler said and what was settled. The saga is written from these. */
export type Annal = { years: string; heading?: string; story: string; course?: string; /** an emergency council's question */ question?: string;
  /** The letter's last line */ door?: string; /** What the advisor meant to bring to the audience, written with the letter (course holds its road) */ agenda?: string[]; rulerSaid?: string[]; settled?: string; urgent?: boolean;
  /** Written but not yet sent: a restart in between sends it at startup rather than let the advisor believe the ruler read it */
  undelivered?: boolean; /** In the held age's package (pacing): sent at its time with its pictures, not resent alone at startup */ held?: boolean };

/** A finished age held until its letters are due (pacing, 2026-11-27): the chapter and its pictures, then every ruler's letter with its own - in the
 *  order they go out, the pictures as files beside the state, so a restart sends it at its time, or at once when that has passed */
export type HeldAge = {
  at: number;
  turn: number;
  year: string;
  chapters: { chapter?: number; text: string; pictures: { file: string; caption: string }[]; sent?: boolean }[];
  letters: { civ: string; annal?: number; letter: string; caption?: string; scene?: string; marches?: string; painted?: string; portrait?: string; portraitWords?: string; sent?: boolean }[];
};

/** One who offers themselves as chief advisor: at setup, or on /advisors */
export type Candidate = { name: string; title: string; pitch: string; sheet: string; pronouns?: string; walk?: string; manner?: string };

export type Seat = {
  civ: string;
  /** The letters' due time this seat's reminder was sent for (pacing): once per seat per age */
  remindedFor?: number;
  /** Which advisor bot speaks for this seat (its place in ADVISOR_n_BOT_TOKEN order); a sovereign's realm has none */
  bot?: number;
  /** Advisors who served before the present one, for the saga */
  formerAdvisors?: { name: string; title?: string; pronouns?: string; until: string }[];
  /** The keeper of the rolls: answers questions of fact while time passes (and on /clerk). One per realm per game. */
  clerk?: { name: string; title: string; sheet: string; pronouns?: string };
  /** What the advisor means to bring to this audience, written with the letter and kept back until the ruler's first word: pending until the advisor's first reply */
  agenda?: string[];
  /** The advisor's road, opening those matters: pending with them */
  road?: string;
  /** The loose ends the advisor would settle alone once the court rises, offered at the closing for the ruler to take up or leave (the field keeps its old name, so a state written before the rename still reads) */
  matters?: { item: string; lean: string; opening?: string }[];
  /** Set by the loose_ends tool while the reply is being written; remember() turns it into closedAt once that reply is stored */
  closing?: boolean;
  /** Who has the floor in the audience: the clerk, once called with /clerk or by name, until the advisor is called back with /advisor or by name; unset = the advisor */
  floor?: "clerk";
  /** The last few exchanges with the clerk */
  /** year: the realm's year when it was said - an old line read without it was taken for a wrong one and "corrected" (2026-11-28) */
  clerkChat?: { from: "ruler" | "clerk"; text: string; year?: string }[];
  /** The workshop's asides between audiences (2026-11-08): the ruler and the model behind the advisor, the last twelve exchanges - never the court's record */
  workshopChat?: { from: "ruler" | "advisor"; text: string }[];
  /** Things said to the clerk that sounded like orders: handed to the advisor at the next dispatch */
  forCouncil?: string[];
  /** The ruler's messages waiting for an answer, oldest first - kept until the reply is sent, so a restart answers them rather than swallow them */
  unanswered?: { text: string; thenGo: boolean }[];
  /** The picture of what the current audience decided, painted when the court is dismissed */
  decisionPicture?: { turn: number; year: string; caption: string; description: string };
  annals?: Annal[];
  /** Where the realm stood among its rivals at the last dispatch, as the chancery reckoned it */
  standing?: string;
  /** agent: a realm with no human ruler - the advisor rules alone, under the same limits (it acts every few turns) */
  kind?: "human" | "agent";
  /** The model this seat's advisor runs on, when not the default */
  model?: string;
  /** Reasoning effort for every call made for this seat; overrides the per-role setting */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Telegram chat bound to this seat - the first person to message the advisor bot */
  chatId?: number;
  rulerName?: string;
  /** The ruler's wishes in the advisor's words; the steward plays each round by this */
  will: string;
  /** The advisor's own operating plan: what it intends and why. Governing may update it; the will it may not. */
  plan?: string;
  character?: Character;
  /** Advisors to choose from during setup or on /advisors, and whether the ruler has already sent for a second three at setup */
  candidates?: Candidate[];
  /** The candidate a ruler took under /advisors while time passed: a copy, not a place in the draw. They take the seat once the age is done, after its letter */
  heldTake?: Candidate;
  rerolled?: boolean;
  /** War is the ruler's alone unless they have said, in plain words, that the advisor may declare it */
  mayDeclareWar?: boolean;
  /** What set_orders refused at the last look-in or the audiences before it, kept for the next look-in (src/refusals.ts says when one is dropped) */
  refused?: Refusal[];
  /** set_orders' refusals gathered since the last look-in ended */
  refusing?: string[];
  /** The turn this seat last read the chancery log - at a look-in, or at a ruler's audience: the next look-in reads on from there, across rounds */
  lookedAt?: number;
  /** Setup round in progress: the answers given so far */
  setup?: string[];
  /** The realm has been destroyed; its ruler has been told */
  fallen?: boolean;
  /** The ruler's own words made public this round, for the Chronicler */
  proclamations?: string[];
  /** Rolling campaign memory, one short entry per round */
  journal: string[];
  chat: ChatMessage[];
  ready: boolean;
  /** Set by the advisor's dismiss_court tool when the ruler says to proceed in plain words */
  dismissed?: boolean;
  /** The advisor's reply to the ruler's first word told what it will do without setting the orders (not served then): the next reply sets them */
  ordersOwed?: boolean;
  /** The order book of the sitting court (Olle, 2026-11-29): nothing in the realm moves while the court sits. The advisor's orders in an audience are
   *  entered here, in order, and carried out when the court rises - so the ruler can change their mind until then, and no court sees what another
   *  decides while both sit (Russia declared war in court and Rome, still sitting, read it and armed before a year had passed) */
  orderBook?: Record<string, unknown>[];
  /** What goes out with the first of the coming years, when every court has risen: a declaration of war, and the posture that names its aim */
  atDawn?: Record<string, unknown>;
};

/** A picture that was asked for: who saw it ("chronicle" for the whole world, else the civ) and what it showed */
export type Picture = { turn: number; year: string; for: string; caption: string; description: string };

/** costUsd as the backends report it (kept, so old records compare); pricedUsd the sum of each call's priced figure, or its costUsd where the model
 *  has no price (prices.ts) - the figure totals show. A role first counted before pricing existed starts it from its costUsd */
export type Usage = { calls: number; inputTokens: number; outputTokens: number; costUsd: number; pricedUsd?: number };

export type State = {
  /** The realms at the table: each ruler's seat bound to its advisor bot, and the sovereigns', which have none */
  seats: Seat[];
  heraldChats: number[];
  /** The players' group, where the rulers and the Chronicler read together: learned when an advisor bot is added to it (the latest group wins) */
  groupChat?: number;
  /** The advisor bots that are members of that group, by bot index: only these post there */
  groupBots?: number[];
  usage: Record<string, Usage>;
  /** Every ruler's proclamation so far, for the Chronicler's epic */
  proclaimed?: { turn: number; year: string; text: string }[];
  /** The Chronicler's chapters as they were published - the world epic is written from these */
  chapters?: { years: string; text: string; undelivered?: boolean; held?: boolean }[];
  /** The name the world-history bot currently shows */
  heraldName?: string;
  /** The name each advisor bot currently shows, by bot - it belongs to the bot, which keeps it between games */
  botNames?: Record<number, string>;
  /** The closing epic has been told: the game is over. Set only once the epic is out, so a stall or a restart before it leaves the ending to be told */
  epicTold?: boolean;
  /** The steps of the closing words already done ("broadcast", "saga of Korea"): an ending taken up again after a restart does only what is left */
  endingDone?: string[];
  /** Pictures painted lately, so that nobody is shown the same scene twice */
  pictures?: Picture[];
  /** Every wonder picture painted, beyond the ledger's sixty: a place picture names a city's wonders by them, and their PNGs go to its painter (picture guide N) */
  paintedWonders?: { wonder: string; civ: string; place?: string; year: string; description: string }[];
  /** The world era of the last city postcard: one per world era (place-postcards, 2026-11-27) */
  postcardEra?: string;
  /** The city of the last postcard and its people (Olle, 2026-11-30): the next one is of another city, and of another people where one has a city to show */
  lastPostcard?: { city: string; civ: string };
  /** Each city's last postcard, by city: the year it shows. Its picture is kept beside the wonders' and goes along when the city is painted again */
  postcards?: Record<string, string>;
  /** The age being played, kept on disk as it goes: after urgent news (urgent) the rest of it is played once the councils have risen; after a restart, the rest of it is played on.
   *  Cleared once every turn of it is played. remaining is an older file's way of saying where it ends. */
  pendingRound?: {
    fromTurn: number; fromYear: string; untilTurn?: number; remaining?: number;
    publicEvents: { turn: number; year: string; text: string }[];
    /** The advisors' look-in notes so far, by civ - the letters are written from them */
    notes?: Record<string, string[]>;
    /** What the rulers proclaimed before the age began, for its chapter */
    proclaimed?: string[];
    urgent?: boolean;
  };
  /** audience: rulers talk with their advisors; passing: a round is being played */
  phase: "setup" | "audience" | "passing";
  /** Chosen with /newgame; the world is made once every ruler has picked a people */
  mapSize?: string;
  /** The shape of the world (the engine's map type); Pangaea when unset */
  mapType?: string;
  /** Set once the first realm reaches the late-game age: ages are shorter from then on, for the rest of the game */
  lateGame?: boolean;
  /** The turns an age has now, once a late-game age has been reached (LATE_AGES); only ever shortens */
  lateRound?: number;
  /** The turn each age began at, in order: what "this age and the one before" means for memories kept by age */
  ageStarts?: number[];
  aiCivs?: number;
  difficulty?: string;
  /** Who may raise world wonders: everyone, only the rulers' realms, or every realm with an advisor (rulers' and agents') */
  wonders?: "all" | "rulers" | "advised";
  /** The workshop door: when open, a ruler may ask the advisor or clerk to speak out of character (for testing). Closed in a real game. */
  workshop?: boolean;
  /** The pace (pacing, 2026-11-27): no clock, set hours, or dynamic; chosen in /newgame. paceNext: a change the first seat made, from the next age */
  pace?: Pace;
  paceNext?: Pace;
  /** The quick start: ages still to run without a clock before the pace begins */
  quickLeft?: number;
  /** The clock, as instants: when the present age's letters arrived and when the next are due. A restart or a change of pace recomputes from them */
  clock?: { lettersAt: number; dueAt?: number };
  /** A finished age waiting for its time; sent by whatever process is up then */
  held?: HeldAge;
};

const empty = (): State => ({ seats: [], heraldChats: [], usage: {}, phase: "audience" });

export const state: State = existsSync(FILE) ? { ...empty(), ...JSON.parse(readFileSync(FILE, "utf8")) } : empty();
/** The last run died while time was passing: the round, or the delivery of its letters, is taken up again at startup */
export const diedPassing = state.phase === "passing" && !state.held; // a held age is not time passing: it waits for its hour
if (diedPassing) state.phase = "audience";
// A seat was once bound to a bot by its place in the list; a state file from then gets the binding written out
state.seats.forEach((seat, index) => {
  const legacy = seat as Seat & { botName?: string };
  if (seat.kind !== "agent" && seat.bot === undefined) seat.bot = index;
  if (legacy.botName !== undefined) {
    (state.botNames ??= {})[seat.bot ?? index] = legacy.botName; // a sovereign's seat held the name of the bot at its place, too
    delete legacy.botName;
  }
});
delete (state as { roundInProgress?: unknown }).roundInProgress; // an older version's round guard, long unused
for (const seat of state.seats) {
  const legacy = seat as Seat & { unanswered?: unknown; choices?: unknown };
  if (legacy.unanswered && !Array.isArray(legacy.unanswered)) seat.unanswered = [legacy.unanswered as { text: string; thenGo: boolean }]; // one message, as an older version kept it
  delete legacy.choices; // buttons for the ways forward, never offered
}

export function persist() {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE + ".tmp", JSON.stringify(state, null, 2));
  renameSync(FILE + ".tmp", FILE);
}

export function addUsage(role: string, usage: { inputTokens: number; outputTokens: number; costUsd: number; pricedUsd: number | null }) {
  const total = (state.usage[role] ??= { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, pricedUsd: 0 });
  total.calls++;
  total.inputTokens += usage.inputTokens;
  total.outputTokens += usage.outputTokens;
  total.pricedUsd = (total.pricedUsd ?? total.costUsd) + (usage.pricedUsd ?? usage.costUsd);
  total.costUsd += usage.costUsd;
  persist();
}

/** Until a letter has been stored with its mark, the chat is kept by count as it always was */
const CHAT_MEMORY = 16;
/** A runaway audience cannot flood the prompt */
const CHAT_CEILING = 40;

/** The chat the advisor is shown is the audience in progress - from the letter that opened it - and, before that, only its own last closing:
 *  what it promised last time. Older talk lives on in the will record, the plan, the journal and the letters, each with its own rule */
export function remember(seat: Seat, message: ChatMessage) {
  if (message.from === "advisor" && seat.closing) { message.closing = true; seat.closing = undefined; } // the reply that listed the loose ends
  seat.chat.push(message);
  const opened = seat.chat.findLastIndex((entry) => entry.letter);
  if (opened >= 0) {
    const lastClosing = seat.chat.slice(0, opened).findLastIndex((entry) => entry.closing);
    seat.chat = [...(lastClosing >= 0 ? [seat.chat[lastClosing]] : []), ...seat.chat.slice(opened)];
  } else if (seat.chat.length > CHAT_MEMORY) seat.chat.splice(0, seat.chat.length - CHAT_MEMORY);
  if (seat.chat.length > CHAT_CEILING) seat.chat.splice(0, seat.chat.length - CHAT_CEILING);
  persist();
}

/** The engine's eras in order; a world's era is the furthest any living power has reached */
export const ERAS = ["Ancient", "Classical", "Medieval", "Renaissance", "Industrial", "Modern", "Atomic", "Information", "Future"];
export const eraRank = (era?: string) => ERAS.findIndex((name) => era?.startsWith(name));
export const worldEra = (majorCivs: { alive: boolean; era?: string }[]) =>
  majorCivs.filter((civ) => civ.alive && eraRank(civ.era) >= 0).sort((a, b) => eraRank(b.era) - eraRank(a.era))[0]?.era;

const PICTURE_MEMORY = 60;

export function recordPicture(picture: Picture) {
  (state.pictures ??= []).push(picture);
  if (state.pictures.length > PICTURE_MEMORY) state.pictures.splice(0, state.pictures.length - PICTURE_MEMORY);
  persist();
}

/** A picture that never arrived was never seen */
export function forgetPicture(picture: Picture) {
  state.pictures = (state.pictures ?? []).filter((other) => other !== picture);
  persist();
}

/** A caption is a heading on its own line, a blank line, then the body (Olle, 2026-11-07): the heading the code sets, or the writer's own title.
 *  The break is stored in the caption, so every send carries it and the startsWith checks on headings keep working */
export const captioned = (heading: string, body = "") => (body.trim() ? `${heading.trim()}\n\n${body.trim()}` : heading.trim());
/** A writer's caption ("a short title, a full stop, then one sentence"): its first sentence becomes the heading, without the full stop. The stop of
 *  an abbreviation ends no sentence: "St. Petersburg on the Dry Hill" was cut after "St" (Olle, 2026-11-28) */
export const headed = (caption: string) => {
  if (caption.includes("\n\n")) return caption.trim(); // headed already
  const [, title, body] = /^(.+?(?<!\b(?:St|Sts|Mt|Ft|Dr|Mr|Mrs|Ms))[.!?])\s+(\S[\s\S]*)$/.exec(caption.trim()) ?? [];
  return title ? captioned(title.replace(/\.$/, ""), body) : caption.trim();
};
/** A caption on one line, as the writers read it in their lists: the heading's full stop put back */
export const oneLine = (caption: string) => caption.replace(/([^.!?:])\s*\n\n\s*/g, "$1. ").replace(/\s*\n+\s*/g, " ");
/** What goes under a picture sent with a note (a wonder's boon): after the body, or as the body when the caption is a heading alone */
export const withNote = (caption: string, note?: string) => (!note ? caption : caption.includes("\n\n") ? `${caption}. ${note}` : captioned(caption, note));

/** What these viewers have been shown in this age and the one before, for whoever describes the next picture (the last eight until two ages are on record) */
export const recentPictures = (viewers: string[]) => {
  const since = state.ageStarts?.at(-2);
  const shown = (state.pictures ?? []).filter((picture) => viewers.includes(picture.for));
  return (since === undefined ? shown.slice(-8) : shown.filter((picture) => picture.turn >= since))
    .map((picture) => `${picture.year}: ${oneLine(picture.caption)} - ${picture.description.slice(0, 180)}`).join("\n") || "(none yet)";
};
