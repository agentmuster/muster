import {randomBytes} from 'node:crypto';
import {appendFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {writePrivate} from './account.js';
import {DATA} from './security.js';

// The coach's ledger: every note it gave, what it was based on, and how it landed. Later reviews judge whether the
// agent followed a note; repeating a stopped call is an override. The learning run reads this to sharpen, narrow or
// retire lessons that keep missing, and the Learnings panel shows it to the owner.

const DIR = path.join(DATA, 'coach');
const FILE = path.join(DIR, 'notes.json');
const CHECKS = path.join(DATA, 'logs', 'coach.jsonl');
const KEEP = 2000;

export type Outcome = 'pending' | 'followed' | 'ignored' | 'overridden';
export type CoachNote = {
  id: string;
  thread: string;
  cwd: string;
  at: number;
  kind: 'review' | 'after-compaction' | 'before-call';
  tool?: string;
  /** The suggestion. */
  note: string;
  /** What it rests on, for the agent to weigh. */
  why?: string;
  /** A short label for what it is about; a topic is raised once per session. */
  topic?: string;
  /** Ids of the lessons the note relied on. */
  lessons: string[];
  /** Paths of the skills it pointed to. */
  skills: string[];
  outcome: Outcome;
  judged?: number;
};
export type Tally = {coached: number; followed: number; ignored: number; overridden: number};

function read(): CoachNote[] {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')).notes ?? [];
  } catch {
    return [];
  }
}

function save(notes: CoachNote[]) {
  mkdirSync(DIR, {recursive: true, mode: 0o700});
  writePrivate(FILE, JSON.stringify({notes: notes.slice(-KEEP)}));
}

/** One line per check in logs/coach.jsonl: what was asked, how long it took and what the coach decided. */
export function logCheck(entry: Record<string, unknown>) {
  try {
    mkdirSync(path.dirname(CHECKS), {recursive: true, mode: 0o700});
    appendFileSync(CHECKS, JSON.stringify({at: new Date().toISOString(), ...entry}) + '\n', {mode: 0o600});
  } catch {
    // Logging never affects a check.
  }
}

export const ledger = {
  record(entry: Omit<CoachNote, 'id' | 'at' | 'outcome'>, now = Date.now()): CoachNote {
    const note: CoachNote = {...entry, id: randomBytes(5).toString('hex'), at: now, outcome: 'pending'};
    const notes = read();
    notes.push(note);
    save(notes);
    return note;
  },

  /** Records how a note landed. Only a pending note from the same thread can be judged. */
  judge(id: string, outcome: Exclude<Outcome, 'pending'>, thread?: string, now = Date.now()) {
    const notes = read();
    const note = notes.find(entry => entry.id === id);
    if (!note || note.outcome !== 'pending' || (thread && note.thread !== thread)) return undefined;
    note.outcome = outcome;
    note.judged = now;
    save(notes);
    return note;
  },

  /** Notes given in a thread, oldest first. */
  forThread(thread: string, limit = 12) {
    return read().filter(note => note.thread === thread).slice(-limit);
  },

  recent(limit = 20) {
    return read().slice(-limit).reverse();
  },

  /** How the notes based on each lesson landed. */
  byLesson(since = 0) {
    const tallies = new Map<string, Tally>();
    for (const note of read()) {
      if (note.at < since) continue;
      for (const id of note.lessons) {
        const tally = tallies.get(id) ?? {coached: 0, followed: 0, ignored: 0, overridden: 0};
        tally.coached++;
        if (note.outcome !== 'pending') tally[note.outcome]++;
        tallies.set(id, tally);
      }
    }
    return tallies;
  },

  /** Notes based on lessons that did not land, judged since a time: what the learning run should look at. */
  misses(since: number) {
    return read().filter(note => note.lessons.length && (note.outcome === 'ignored' || note.outcome === 'overridden') && (note.judged ?? 0) > since);
  },

  /** Counts for the Learnings panel. */
  stats(since: number) {
    const notes = read().filter(note => note.at >= since);
    const count = (test: (note: CoachNote) => boolean) => notes.filter(test).length;
    const checks = { reviews: 0, looks: 0, timeouts: 0, lookMs: [] as number[] };
    if (existsSync(CHECKS)) {
      for (const line of readFileSync(CHECKS, 'utf8').split('\n')) {
        if (!line) continue;
        let entry: any;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (Date.parse(entry.at) < since) continue;
        if (entry.kind === 'before-call') {
          checks.looks++;
          if (entry.action !== 'timeout') checks.lookMs.push(entry.ms);
        } else if (entry.kind === 'review' || entry.kind === 'after-compaction') checks.reviews++;
        if (entry.action === 'timeout') checks.timeouts++;
      }
    }
    const sorted = checks.lookMs.sort((a, b) => a - b);
    return {
      reviews: checks.reviews,
      looks: checks.looks,
      timeouts: checks.timeouts,
      lookMs: sorted.length ? sorted[Math.floor(sorted.length / 2)] : undefined,
      notes: count(note => note.kind !== 'before-call'),
      stopped: count(note => note.kind === 'before-call'),
      followed: count(note => note.outcome === 'followed'),
      ignored: count(note => note.outcome === 'ignored'),
      overridden: count(note => note.outcome === 'overridden'),
      pending: count(note => note.outcome === 'pending'),
    };
  },
};
