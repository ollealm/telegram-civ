// One round of play, shared by the Telegram bots and the test harness:
// the advisors govern every few turns, time passes, then dispatches and the Chronicler's chapter go out.

import { advisorReport, advisorUrgent, governPass, heraldNewspaper, sendAtDawn, type Dispatch } from "./agents.ts";
import { host, type RoundResult } from "./host.ts";
import { eraRank, keepRolls, persist, remember, rollsKept, state, type Seat } from "./store.ts";

const TURNS_PER_ROUND = Number(process.env.TURNS_PER_ROUND ?? 12);
const EARLY_ROUND_TURNS = Number(process.env.EARLY_ROUND_TURNS ?? 24);
const EARLY_GAME_UNTIL_TURN = Number(process.env.EARLY_GAME_UNTIL_TURN ?? 24);
export const GOVERN_EVERY = Number(process.env.GOVERN_EVERY_TURNS ?? 4);
/** A ruler's court read the log at the turn its letter was written, and its audience reads the same: the next look-in starts from there - unless
 *  the last look-in lies further back than that briefing's window (an age: the host's default, from the cadence it is told), when it starts from
 *  the look-in, so nothing between is skipped */
const audienceRead = (seats: Seat[], turn: number, ageTurns: number) => {
  for (const seat of seats.filter((each) => each.kind !== "agent"))
    if (seat.lookedAt === undefined || seat.lookedAt >= turn - ageTurns) seat.lookedAt = Math.max(seat.lookedAt ?? turn, turn);
};

/** Turns in the round that starts at this turn - longer while the early game is slow */
/** Later in the game an age is shorter: more happens in a turn, and the ruler should be asked more often. LATE_AGES="Industrial:8,Information:4" -
 *  once any realm has reached an age named here, every age after it has that many turns, for the rest of the game */
const LATE_AGES = (process.env.LATE_AGES ?? "").split(",").map((entry) => entry.trim().split(":")).map(([era, turns]) => ({ era, turns: Number(turns) })).filter((entry) => entry.era && Number.isFinite(entry.turns) && entry.turns > 0); // empty: every age after the first is TURNS_PER_ROUND
export const roundLength = (turn: number) => (turn < EARLY_GAME_UNTIL_TURN ? EARLY_ROUND_TURNS : state.lateRound ?? (state.lateGame ? 8 : TURNS_PER_ROUND));
/** Looked at when an age begins: the furthest realm's age sets the length of every age after it, and it never lengthens again */
export const noteLateGame = (majorCivs: { alive: boolean; era?: string }[]) => {
  const furthest = Math.max(...majorCivs.filter((civ) => civ.alive).map((civ) => eraRank(civ.era)));
  const reached = LATE_AGES.filter((entry) => furthest >= eraRank(entry.era)).map((entry) => entry.turns);
  if (!reached.length) return;
  const length = Math.min(...reached, state.lateRound ?? Infinity);
  if (length === state.lateRound) return;
  state.lateRound = length; state.lateGame = true;
  persist();
};

/** Turns that will pass when the court now sitting rises: the rest of an interrupted age, or a whole new one */
export const turnsAhead = (turn: number) => {
  const pending = state.pendingRound;
  return pending ? Math.max(0, (pending.untilTurn ?? turn + (pending.remaining ?? 0)) - turn) : roundLength(turn);
};

/** Where a round's words go: Telegram in play, the console in the harness */
/** The letter as the ruler reads it: the summons, the story and its door - an emergency council's question with it; never the road or the matters */
export const letterOf = (dispatch: Dispatch) => [dispatch.heading, dispatch.text, dispatch.door, dispatch.question].filter(Boolean).join("\n\n");

/** An age's letter set down: the annal for the saga, the agenda kept back until the ruler's first word (the advisor answers it with these matters,
 *  adjusted to what they said), and the letter in the audience's transcript */
export function fileLetter(seat: Seat, dispatch: Dispatch, years: string) {
  const agenda = dispatch.agenda?.length ? dispatch.agenda : undefined;
  (seat.annals ??= []).push({ years, heading: dispatch.heading, story: dispatch.text, door: dispatch.door || undefined, course: dispatch.road || undefined, agenda, undelivered: true });
  seat.agenda = agenda;
  seat.road = dispatch.road || undefined;
  remember(seat, { from: "advisor", text: [dispatch.text, dispatch.door].filter(Boolean).join("\n\n"), letter: true });
}

export type RoundIO = {
  /** Wraps slow work for one seat, e.g. to show "typing…" */
  working: <T>(seat: Seat, work: Promise<T>) => Promise<T>;
  dispatch: (seat: Seat, dispatch: Dispatch, round: RoundResult) => Promise<void>;
  /** A two-line note to a ruler whom the urgent news does not concern */
  notice: (seat: Seat, text: string) => Promise<void>;
  /** seen: what the whole world could see of the age besides its events - the armies' marches, and the chancery's flagged curiosities for the oddity of the age */
  chronicle: (chapter: string, images: { caption: string; description: string }[], round: RoundResult, seen: { campaigns: string[]; curiosities: string[] }) => Promise<void>;
  log: (...args: unknown[]) => void;
  /** The court has closed (pacing, 2026-11-27): an emergency that comes up now is not put to the ruler; the advisor settles it at once and the years go on */
  closed?: () => boolean;
  /** The advisor settles an emergency without the ruler, from its own emergency letter, as after a bare /onward; returns what it did */
  settle?: (seat: Seat, dispatch: Dispatch, news: string) => Promise<string>;
};

export async function playRound(allSeats: Seat[], io: RoundIO): Promise<RoundResult> {
  // Set before anything is awaited, so that a second dismissal arriving meanwhile finds time already passing
  state.phase = "passing";
  persist();
  let urgentFor: Seat[] | undefined;
  try {
    const opening = await host.state();
    noteLateGame(opening.majorCivs);
    // A fallen realm has no advisor left to govern or report
    const alive = new Set(opening.majorCivs.filter((civ) => civ.alive).map((civ) => civ.civ));
    const seats = allSeats.filter((seat) => alive.has(seat.civ));
    // Resuming after urgent news or a restart: play what is left of the interrupted round, and report on the whole of it
    const pending = state.pendingRound;
    const fromTurn = pending?.fromTurn ?? opening.turn;
    const untilTurn = pending ? pending.untilTurn ?? opening.turn + (pending.remaining ?? 0) : fromTurn + roundLength(fromTurn);
    const length = untilTurn - fromTurn;
    // What the rulers said aloud before this round began belongs to the chapter about it (a sovereign's word, said at a look-in, is gathered when the age ends)
    const spoken = seats.filter((seat) => seat.kind !== "agent").flatMap((seat) => seat.proclamations ?? []);
    for (const seat of seats) if (seat.kind !== "agent") seat.proclamations = undefined;
    (state.proclaimed ??= []).push(...spoken.map((text) => ({ turn: fromTurn, year: opening.year, text })));
    const proclaimed = [...(pending?.proclaimed ?? []), ...spoken];
    const notes = new Map(seats.map((seat) => [seat.civ, [...(pending?.notes?.[seat.civ] ?? [])]]));
    // The age in progress is on disk from here until its letters are written: whatever stops it - urgent news, a failure, a restart - the rest is played on later
    if (state.ageStarts?.at(-1) !== fromTurn) (state.ageStarts ??= []).push(fromTurn); // an age resumed after a stop is the same age
    const progress: NonNullable<typeof state.pendingRound> = (state.pendingRound = { fromTurn, fromYear: pending?.fromYear ?? opening.year, untilTurn, publicEvents: pending?.publicEvents ?? [], notes: Object.fromEntries(notes), proclaimed });
    persist();
    // Each court's rolls as its ruler leaves them (store.Rolls): kept as the years begin to pass, and again for a ruler who has just held an emergency
    // audience. An age resumed after a restart keeps the ones it has: its ruler has been told nothing since
    const rolls = rollsKept();
    for (const seat of seats.filter((each) => each.kind !== "agent"))
      if (!pending || (pending.urgent && seat.annals?.at(-1)?.urgent) || !rolls[seat.civ])
        rolls[seat.civ] = { year: opening.year, briefing: await host.briefing(seat.civ).catch(() => undefined), will: seat.will, plan: seat.plan, dispatch: seat.annals?.at(-1)?.story };
    keepRolls(rolls);
    // Every court has risen: a declaration of war decided in one goes out now, with the first of the years, and is news to the others from the first turn
    for (const seat of seats) await sendAtDawn(seat, io.log);
    io.log(pending ? `Round resuming at turn ${opening.turn}, ${untilTurn - opening.turn} turns left` : `Round starting at turn ${fromTurn}, ${length} turns`);
    let round: RoundResult | undefined;
    let carried = progress.publicEvents;
    // A council event (war, a lost city, victory) ends the round early
    // Everyone looks in on schedule; in between, an advisor is sent for only when something happened in their realm
    let woken: Record<string, string[]> = {};
    const sentFor = new Set<string>();
    // Each seat reads the log on from where it last read it, across rounds: reset to the round's start, the lines between the last look-in of one round
    // and the start of the next reached no look-in at all (14-16% of the chancery in Runs 15 and 16). A turn past the present is a former game's
    const lookedAt = new Map(seats.map((seat) => [seat.civ, seat.lookedAt !== undefined && seat.lookedAt <= opening.turn ? seat.lookedAt : fromTurn]));
    const lookInFailures = new Map<string, number>();
    let played = opening.turn - fromTurn;
    // An emergency after the court has closed is settled by the advisors and the age plays on: back here, for the rest of its turns
    for (;;) {
    for (; played < length; ) {
      const now = fromTurn + played;
      const scheduled = Object.keys(woken).length === 0;
      const standing = (seat: Seat) => !round || round.rankings.some((rank) => rank.civ === seat.civ); // a realm that fell during this age has no one left to look in
      const due = (scheduled ? seats : seats.filter((seat) => woken[seat.civ])).filter(standing);
      // The notes are stamped with the year, as the host stamps its log (end years, 2026-11-05)
      const stamp = due.length ? await host.state().then((game) => game.year).catch(() => `T${now}`) : `T${now}`;
      await Promise.all(
        due.map((seat) =>
          io
            .working(seat, governPass(seat, lookedAt.get(seat.civ)!, GOVERN_EVERY, woken[seat.civ], seat.kind === "agent" && scheduled && played === 0))
            .then((entry) => {
              lookInFailures.set(seat.civ, 0);
              notes.get(seat.civ)!.push(`${stamp}: ${entry}`);
              lookedAt.set(seat.civ, now);
              seat.lookedAt = now; // persisted with the round's progress, after the advance
            })
            // A look-in that never happened must not read as a quiet one: the dispatch is written from these notes, and so is the journal
            .catch((error) => {
              // Three unreachable look-ins running is not a hiccup: the round stops rather than play on without the advisor
              const failures = (lookInFailures.get(seat.civ) ?? 0) + 1;
              lookInFailures.set(seat.civ, failures);
              if (failures >= 3) throw new Error(`${seat.civ}'s advisor could not be reached three look-ins running (${error.message}); the age is halted so the realm does not run on unadvised`);
              io.log(`govern pass for ${seat.civ} failed:`, error.message); notes.get(seat.civ)!.push(`${stamp}: (no look-in this year - the advisor could not be reached: ${String(error.message).slice(0, 80)}. The realm ran on the standing orders alone.)`); }),
        ),
      );
      const untilNextLookIn = GOVERN_EVERY - (played % GOVERN_EVERY);
      const chunk = await host.advance(Math.min(untilNextLookIn, length - played), true, { ageTurns: length, lookInTurns: GOVERN_EVERY });
      played = chunk.turn - fromTurn;
      round = { ...chunk, fromTurn, fromYear: progress.fromYear, publicEvents: [...(round?.publicEvents ?? carried), ...chunk.publicEvents] };
      carried = [];
      progress.publicEvents = round.publicEvents;
      persist();
      // A wake-up that lands on a scheduled look-in anyway needs no pass of its own
      // ...and an advisor is sent for at most once between two look-ins; whatever else happens waits for the next one
      if (played % GOVERN_EVERY === 0) sentFor.clear();
      woken = played % GOVERN_EVERY === 0 || played >= length ? {}
        : Object.fromEntries(Object.entries(chunk.wake ?? {}).filter(([civ]) => seats.some((seat) => seat.civ === civ) && !sentFor.has(civ)));
      for (const civ of Object.keys(woken)) sentFor.add(civ);
      io.log(`Advanced to turn ${chunk.turn}`, chunk.stoppedEarly ?? "", Object.keys(woken).length ? `woke ${Object.keys(woken).join(", ")}` : "");
      if (chunk.stoppedEarly || chunk.turn === now) break;
    }
    // Every turn of it was played before a restart: nothing to advance, only the letters to write
    if (!round) round = { ...(await host.advance(0, true, { ageTurns: length, lookInTurns: GOVERN_EVERY })), fromTurn, fromYear: progress.fromYear, publicEvents: carried };
    const stopped = round;
    const emergency = stopped.stoppedEarly;
    if (!emergency || /has won/.test(emergency) || length - (stopped.turn - fromTurn) <= 0 || !io.closed?.() || !io.settle) break;
    // The court closed before this came up: each ruler's advisor writes its emergency letter as ever, then settles it as after a bare /onward,
    // and both go into its notes, so the age's letter tells what came up and what it did. Nothing reaches the rulers now (Olle, 2026-11-27, point 1)
    io.log(`Emergency after the court closed (${emergency}): the advisors settle it and the age plays on`);
    await Promise.allSettled(seats.filter((seat) => seat.kind !== "agent").map(async (seat) => {
      const war = (stopped.wars ?? []).find((w) => w.declaredBy === seat.civ || w.target === seat.civ || w.drawnIn.some((d) => d.civ === seat.civ));
      const pact = war?.drawnIn.find((d) => d.civ === seat.civ)?.with;
      const part = war ? (war.declaredBy === seat.civ ? "declarer" : pact ? "drawnIn" : "struck") : stopped.declaredBy === seat.civ ? "declarer" : emergency.includes(seat.civ) ? "struck" : "other";
      const briefing = await host.briefing(seat.civ).catch(() => ({ note: `${seat.civ} is no more.` }));
      const dispatch = await advisorUrgent(seat, emergency, briefing, part, pact).catch((error) => {
        io.log(`the emergency letter for ${seat.civ} failed:`, error.message);
        return { text: "", question: "", journal: "(The advisor could not be reached about it.)" } as unknown as Dispatch;
      });
      const done = await io.settle!(seat, dispatch, emergency).catch((error) => { io.log(`settling the emergency for ${seat.civ} failed:`, error.message); return "(the advisor could not be reached; the realm ran on its standing orders)"; });
      notes.get(seat.civ)!.push(`${stopped.year}: an emergency after the court had closed, so the ruler was not asked: ${emergency.replace(/[.!]+$/, "")}. ${dispatch.journal} What I did: ${done}`);
      (seat.annals ??= []).push({ years: stopped.year, heading: `Emergency, ${stopped.year}: ${emergency.replace(/[.!]+$/, "")}.`, story: dispatch.text, question: dispatch.question || undefined, urgent: true, settled: done, rulerSaid: [] });
    }));
    progress.notes = Object.fromEntries(notes);
    persist();
    woken = {};
    }
    const finished = round!;

    // Urgent news (not a victory): summon only the rulers it concerns, keep the rest of the round for afterwards
    const news = finished.stoppedEarly;
    const remaining = length - (finished.turn - fromTurn);
    if (news && !/has won/.test(news) && remaining > 0) {
      // Every ruler is called to the emergency council - the one it concerns to answer, the others to see whether they will join in, stand aside or change course
      const rulers = seats.filter((seat) => seat.kind !== "agent");
      audienceRead(rulers, finished.turn, length);
      progress.urgent = true;
      persist();
      // No chapter for a broken age: the Chronicler writes when the age is whole, and this news is carried into it
      // One ruler's failed letter must not cost the others theirs
      const summoned = await Promise.allSettled(
        rulers.map(async (seat) => {
          // A ruler whose own order began the war hears how it has begun, not that they were attacked; one pulled in by its own pact hears that; the realm
          // declared on was struck. The host's fields say which; a war it only found at war names nobody, and a realm the sentence names was struck
          const war = (finished.wars ?? []).find((w) => w.declaredBy === seat.civ || w.target === seat.civ || w.drawnIn.some((d) => d.civ === seat.civ));
          const pact = war?.drawnIn.find((d) => d.civ === seat.civ)?.with;
          const part = war ? (war.declaredBy === seat.civ ? "declarer" : pact ? "drawnIn" : "struck")
            : finished.declaredBy === seat.civ ? "declarer" : news.includes(seat.civ) ? "struck" : "other";
          const briefing = await host.briefing(seat.civ).catch(() => ({ note: `${seat.civ} is no more.` }));
          const dispatch = await io.working(seat, advisorUrgent(seat, news, briefing, part, pact));
          // The age so far, from the round's start to the stop: the emergency letter's campaign map shows the war's first marches (a failed /age leaves the plain map, logged)
          dispatch.age = await host.age(seat.civ, fromTurn).catch((error) => { io.log(`the age summary for ${seat.civ} failed:`, error.message); return undefined; });
          // The ruler must see at a glance that this is not the regular audience, and may dismiss it with one tap
          dispatch.heading = `Emergency council, ${finished.year}: ${news.replace(/[.!]+$/, "")}.`;
          dispatch.question = [dispatch.question, "/onward"].filter(Boolean).join("\n\n");
          notes.get(seat.civ)!.push(dispatch.journal);
          (seat.annals ??= []).push({ years: finished.year, heading: dispatch.heading, story: dispatch.text, question: dispatch.question, urgent: true, undelivered: true });
          remember(seat, { from: "advisor", text: [dispatch.text, dispatch.question].filter(Boolean).join("\n\n"), letter: true });
          await io.dispatch(seat, dispatch, finished);
        }),
      );
      summoned.forEach((result, index) => {
        if (result.status !== "rejected") return;
        io.log(`emergency letter failed for ${rulers[index].civ}:`, result.reason?.message ?? result.reason);
        void io.notice(rulers[index], `The clocks have stopped, Majesty: ${news}. My letter on it was lost on the road - ask me what it means for us, and /onward when you are ready.`);
      });
      urgentFor = rulers;
      return finished;
    }

    // Every turn of the age is played: from here on a restart finds letters to deliver, not an age to resume
    audienceRead(seats, finished.turn, length);
    state.pendingRound = undefined;
    persist();

    // One realm's failed letter must not cost the others theirs
    // What every realm's people did in the age, from the host: the letters are written from their own, the chapter from what the world could see of all of them
    const ages = new Map(await Promise.all(seats.map(async (seat) => [seat.civ, await host.age(seat.civ, finished.fromTurn).catch((error) => { io.log(`the age summary for ${seat.civ} failed:`, error.message); return undefined; })] as const)));
    const campaigns = seats.flatMap((seat) => {
      const age = ages.get(seat.civ);
      if (!age) return [];
      return [
        ...age.marches.map((m) => `${seat.civ}: ${m.told}`),
        ...age.lost.map((l) => `${seat.civ} lost ${l.what} ${l.at}.`),
        // A ruled realm tells its own campaigns; the others' are told by those who saw them
        ...age.enemyMarches.filter((m) => !seats.some((other) => other.civ === m.whose)).map((m) => m.told),
        ...age.enemyLost.map((l) => `${l.whose} lost ${l.what} ${l.at}.`),
        ...age.citiesTaken.map((t) => `${t.city} fell to ${t.by} in ${t.year}.`),
        ...age.explorers.map((e) => `${/^[AEIOU]/i.test(seat.civ) ? "An" : "A"} ${seat.civ} ${e.what} was seen as far as ${e.reached}.`),
      ];
    }).filter((line, index, all) => all.indexOf(line) === index);
    // Candidates for the oddity of the age, from every realm: the world's lines once, a realm's own lines under its name
    const curiosities = seats.flatMap((seat) => (ages.get(seat.civ)?.curiosities ?? []).map((line) => (/^Our /.test(line) ? `${seat.civ}: ${line}` : line)))
      .filter((line, index, all) => all.indexOf(line) === index);
    // A sovereign's word is a public event the moment it is said (POST /proclaim), so the Chronicler reads it with the world's events: only its
    // once-an-age guard is cleared here. What is "said in the courts" for the chapter is the rulers' remarks leaked by their advisors
    for (const seat of seats) if (seat.kind === "agent") seat.proclamations = undefined;
    const proclaimedInAge = proclaimed;
    // The Chronicler reads its own last two chapters whole; of what lies further back, only the last few events
    const lastChapters = (state.chapters ?? []).slice(-2).map(({ years, text }) => ({ years, text }));
    const lastChaptersFrom = state.ageStarts?.at(-1 - lastChapters.length) ?? finished.fromTurn;
    const cast = seats.map((seat) => `${seat.civ}: ${seat.kind === "agent" ? `${seat.character?.name ?? "a sovereign"}${seat.character?.title ? `, ${seat.character.title}` : ""}` : seat.rulerName ?? "a ruler"}`);
    persist();
    const settled = await Promise.allSettled([
      ...seats.map(async (seat) => {
        const governLogs = notes.get(seat.civ)!;
        // The letter reads the whole age's log, not the host's last twelve turns (the first age is 24 turns long)
        const briefing = await host.briefing(seat.civ, finished.fromTurn).catch(() => ({ note: `${seat.civ} is no more.` }));
        if (seat.kind === "agent") {
          // An agent realm holds no council with itself: its journal is its own look-in notes, and it weighs the longer game at the first look-in of the next age
          const entry = governLogs.map((note) => note.replace(/^(?:T\d+|AD \d+|\d+ BC): /, "")).filter((note) => !/^nothing to change/i.test(note)).join(" ");
          seat.journal.push(`${finished.fromYear} to ${finished.year}: ${entry.length > 1200 ? `...${entry.slice(-1200)}` : entry || "A quiet age; nothing changed."}`);
          return;
        }
        const ending = finished.stoppedEarly && /has won/.test(finished.stoppedEarly) ? finished.stoppedEarly.replace(/[.!]+$/, "") : undefined;
        // What the realm's people did in these years, from where every company stood: the half of the story the ledgers never held
        const age = ages.get(seat.civ);
        const dispatch = await io.working(seat, advisorReport(seat, finished, governLogs, briefing, ending, age?.lines ?? []));
        dispatch.age = age;
        // The letter opens with the advisor's own summons, so the ruler knows at a glance that a new court has begun and when - or, in the last letter, that the game is over
        dispatch.heading ||= ending ? `The game is over: ${ending}.` : `You are called to court, ${finished.year}.`;
        seat.journal.push(`${finished.fromYear} to ${finished.year}: ${dispatch.journal}`);
        fileLetter(seat, dispatch, `${finished.fromYear} to ${finished.year}`);
        seat.forCouncil = undefined; // what was left with the clerk has now been answered
        await io.dispatch(seat, dispatch, finished);
      }),
      // Earlier chapters come from the host, so a restart does not make the Chronicler forget
      host
        .events()
        .then((all) => heraldNewspaper(finished, { earlier: all.filter((event) => event.turn < lastChaptersFrom).slice(-8), lastChapters, proclamations: proclaimedInAge, campaigns, cast }))
        .then(({ chapter, images }) => {
          (state.chapters ??= []).push({ years: `${finished.fromYear} to ${finished.year}`, text: chapter, undelivered: true });
          return io.chronicle(chapter, images, finished, { campaigns, curiosities });
        }),
    ]);
    settled.forEach((result, index) => {
      if (result.status !== "rejected") return;
      const seat = seats[index];
      io.log(`dispatch failed for ${seat?.civ ?? "the chronicle"}:`, result.reason?.message ?? result.reason);
      if (seat && seat.kind !== "agent") void io.notice(seat, `My letter for ${finished.fromYear} to ${finished.year} was lost on the road, Majesty - the realm ran on your standing wishes meanwhile. Ask me anything of these years, and /onward when you are ready.`);
    });
    return finished;
  } finally {
    // After urgent news only the rulers concerned are waited for; everyone else stays dismissed
    for (const seat of state.seats) seat.ready = urgentFor !== undefined && !urgentFor.includes(seat);
    state.phase = "audience";
    persist();
  }
}
