import { readFile } from 'node:fs/promises';
import { CliError, EXIT } from './errors.ts';

/*
 * Timed words from a transcript, for `makemidas captions` and `cut`. A
 * transcript is the JSON `makemidas transcribe --format json` saves:
 * `words` (each word and when it is heard) when the model timed words
 * (Nemotron and Whisper both do; Whisper transcripts made before
 * 2026-12-05 don't), else `segments` only, whose words are timed here by
 * sharing each segment's time out by syllables. Pure apart from reading
 * the file.
 */

export type Word = { text: string; start: number; end: number };

export type Transcript = {
  text: string;
  durationSeconds: number;
  language?: string;
  speakers?: number;
  segments: { start: number; end: number; text: string; speaker?: number }[];
  words?: { word: string; start: number; end: number; speaker?: number }[];
};

export type TimedWords = {
  words: Word[];
  /** True when the words came from segments and their times are guesses. */
  estimated: boolean;
  duration: number;
  language?: string;
};

const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;
const STOP = /[.!?…。！？]["'”’」』)]*$/;
const CLAUSE = /[,;:—–，；：、]["'”’」』)]*$/;
/** Punctuation that belongs to the word before it. */
const TRAILING = /^[.,!?…;:)\]}"'”’」』。！？，；：、—–]+$/;

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Reads a transcript JSON file, refusing anything without timings. */
export async function readTranscript(path: string): Promise<Transcript> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new CliError(
      `Can't read ${path} as a transcript: make one with \`makemidas transcribe <file> --format json\`.`,
      EXIT.USAGE,
      'bad_transcript'
    );
  }
  const t = parsed as Partial<Transcript> | null;
  if (!t || !Array.isArray(t.segments)) {
    throw new CliError(
      `${path} is not a MakeMidas transcript (no segments): make one with \`makemidas transcribe <file> --format json\`.`,
      EXIT.USAGE,
      'bad_transcript'
    );
  }
  return t as Transcript;
}

/** The words of a line: spaced words, and each CJK character on its own. */
export function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const chunk of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (!chunk) continue;
    if (!WIDE.test(chunk)) {
      if (TRAILING.test(chunk) && out.length) out[out.length - 1] += chunk;
      else out.push(chunk);
      continue;
    }
    let latin = '';
    for (const char of chunk) {
      if (WIDE.test(char) && !TRAILING.test(char)) {
        if (latin) out.push(latin);
        latin = '';
        out.push(char);
      } else if (TRAILING.test(char) && !latin && out.length) {
        out[out.length - 1] += char;
      } else {
        latin += char;
      }
    }
    if (latin) out.push(latin);
  }
  return out;
}

/** About how many syllables a word takes to say. */
function syllables(word: string): number {
  const wide = [...word].filter((char) => WIDE.test(char)).length;
  if (wide) return wide;
  const letters = word.replace(/[^A-Za-z0-9]/g, '');
  if (!letters) return 0.3;
  if (/^[A-Z]{2,5}$/.test(letters)) return letters.length;
  const groups = letters.toLowerCase().replace(/([^aeiouy])e$/, '$1').match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 0);
}

/** Words of one segment, its time shared out by syllables. */
export function estimateWords(text: string, start: number, end: number): Word[] {
  const words = wordsOf(text);
  const span = end - start;
  if (!words.length || !(span > 0)) return [];
  const weights = words.map(syllables);
  const total = weights.reduce((sum, w) => sum + w, 0);
  let at = start;
  return words.map((word, i) => {
    const from = at;
    at += (weights[i] / total) * span;
    return { text: word, start: round(from), end: round(at) };
  });
}

/** The shortest a word is taken to last. */
export const MIN_WORD = 0.15;

/**
 * Speech models sometimes time a word far too short (a 0.03 s "kept" after
 * a pause): its sound began earlier. Such a word starts earlier, into the
 * silence before it but never into the word before, so its caption lights
 * long enough to see and a cut before it doesn't clip it.
 */
export function widenShortWords(words: readonly Word[]): Word[] {
  return words.map((word, i) => {
    const short = MIN_WORD - (word.end - word.start);
    if (short <= 0) return word;
    const room = word.start - (words[i - 1]?.end ?? 0);
    if (room <= 0) return word;
    return { ...word, start: round(word.start - Math.min(room, short)) };
  });
}

const HYPHEN_PIECE = /^-[\p{L}\p{N}]/u;
const WORD_END = /[\p{L}\p{N}]$/u;

/**
 * A piece starting with a hyphen joined to the word before it: Whisper
 * transcripts can split "game-changer" into `game` and `-changer`.
 */
export function joinHyphenPieces(words: readonly Word[]): Word[] {
  const joined: Word[] = [];
  for (const word of words) {
    const last = joined.at(-1);
    if (last && HYPHEN_PIECE.test(word.text) && WORD_END.test(last.text)) {
      joined[joined.length - 1] = {
        text: last.text + word.text,
        start: last.start,
        end: Math.max(last.end, word.end),
      };
      continue;
    }
    joined.push(word);
  }
  return joined;
}

/** Every word with its time: the transcript's own, or estimated. */
export function timedWords(t: Transcript): TimedWords {
  const last = t.segments.at(-1)?.end ?? 0;
  const duration = Math.max(t.durationSeconds || 0, last);
  if (t.words?.length) {
    return {
      words: widenShortWords(
        joinHyphenPieces(
          t.words
            .map((w) => ({ text: w.word.trim(), start: w.start, end: w.end }))
            .filter((w) => w.text && w.end >= w.start)
        )
      ),
      estimated: false,
      duration,
      language: t.language,
    };
  }
  return {
    words: t.segments.flatMap((s) => estimateWords(s.text, s.start, s.end)),
    estimated: true,
    duration,
    language: t.language,
  };
}

/** Shown width of a word, in ems: a CJK character is one, others half. */
function ems(text: string): number {
  let total = 0;
  for (const char of text) total += WIDE.test(char) ? 1 : 0.5;
  return total;
}

/** A group's words as one line: spaced, except between CJK characters. */
export function joinText(words: readonly { text: string }[]): string {
  let out = '';
  for (const word of words) {
    const spaced = out && !(WIDE.test(out.at(-1) ?? '') && WIDE.test(word.text[0]));
    out += (spaced ? ' ' : '') + word.text;
  }
  return out;
}

export type CaptionGroup = { start: number; end: number; words: Word[] };

/** How long a caption stays after its last word when nobody speaks next. */
const LINGER = 0.6;
/** Silence that always starts a new caption. */
const BREAK = 0.5;

/**
 * The words in groups shown one after another: at most `maxWords` words
 * (a CJK character counts 0.4) and `maxEms` wide, a group ends at a sentence or clause mark or a pause,
 * and each stays until the next starts or a moment after its last word.
 */
export function captionGroups(
  words: readonly Word[],
  options: { maxWords: number; maxEms: number }
): CaptionGroup[] {
  const groups: Word[][] = [];
  let current: Word[] = [];
  const width = (list: Word[]) => ems(joinText(list));
  // A CJK character is a word here, but reads as less than an English one.
  const count = (list: Word[]) =>
    list.reduce((sum, w) => sum + (WIDE.test(w.text[0]) ? 0.4 : 1), 0);
  for (const word of words) {
    const prev = current.at(-1);
    const paused = prev !== undefined && word.start - prev.end > BREAK;
    const full =
      count(current) + count([word]) > options.maxWords ||
      width([...current, word]) > options.maxEms;
    if (current.length && (full || paused)) {
      groups.push(current);
      current = [];
    }
    current.push(word);
    if (STOP.test(word.text) || CLAUSE.test(word.text)) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);
  return groups.map((group, i) => {
    const last = group[group.length - 1].end;
    const next = groups[i + 1]?.[0].start ?? Number.POSITIVE_INFINITY;
    return {
      start: group[0].start,
      end: round(Math.min(next, last + LINGER)),
      words: group,
    };
  });
}

// ---------------------------------------------------------------------------
// Cutting

/** Words people say while thinking, removed by `cut --fillers`. */
const FILLERS = new Set([
  'um',
  'umm',
  'uh',
  'uhh',
  'uhm',
  'erm',
  'er',
  'ah',
  'hmm',
  'hm',
  'mm',
  'mhm',
  '嗯',
  '呃',
  '额',
  '恩',
]);

export function isFiller(text: string): boolean {
  return FILLERS.has(text.toLowerCase().replace(/[^\p{L}]/gu, ''));
}

/**
 * Word numbers (from 1, as `cut --list` prints them) from `5`, `12-18`
 * and lists of them: `3,12-18,40`.
 */
export function parseWordRanges(spec: string, count: number): number[] {
  const picked = new Set<number>();
  for (const part of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    const from = Number(match?.[1]);
    const to = Number(match?.[2] ?? match?.[1]);
    if (!match || from < 1 || to < from || to > count) {
      throw new CliError(
        `--remove takes word numbers from 1 to ${count} (\`makemidas cut <video> --transcript <t.json> --list\`), like 3,12-18; not "${part}".`,
        EXIT.USAGE,
        'usage'
      );
    }
    for (let n = from; n <= to; n++) picked.add(n - 1);
  }
  return [...picked].sort((a, b) => a - b);
}

export type Interval = { start: number; end: number };

/** Kept around each word so its first and last sounds aren't clipped. */
export const CUT_PAD = 0.08;

/**
 * The parts of the recording to keep when the words at `removed` (0-based)
 * go. Silence between kept words stays, shortened to at most `maxGap`
 * seconds when given; where words were removed, the pauses either side of
 * them stay (each up to `maxGap / 2`). Sound before the first word and
 * after the last stays when that word stays.
 */
export function keepIntervals(
  words: readonly Word[],
  removed: ReadonlySet<number>,
  duration: number,
  maxGap?: number
): Interval[] {
  const out: Interval[] = [];
  // Silence kept next to a pause that is shortened: half the gap each side.
  const edge =
    maxGap === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(CUT_PAD, maxGap / 2);
  let open: Interval | null = null;
  words.forEach((word, i) => {
    const prev = words[i - 1];
    if (removed.has(i)) {
      if (open && prev) {
        // Keep the pause before the removed word (up to maxGap / 2).
        open.end = Math.min(word.start, Math.max(open.end, prev.end + edge));
        out.push(open);
        open = null;
      }
      return;
    }
    if (open && prev) {
      // The word before stays too: keep the silence between, up to maxGap.
      if (word.start - prev.end <= 2 * edge) {
        open.end = word.end + CUT_PAD;
        return;
      }
      open.end = prev.end + edge;
      out.push(open);
      open = { start: word.start - edge, end: word.end + CUT_PAD };
      return;
    }
    // The first word, or the first after removed words: keep the pause
    // before it (up to maxGap / 2).
    open = {
      start: prev ? Math.max(prev.end, word.start - edge) : word.start - edge,
      end: word.end + CUT_PAD,
    };
  });
  if (open && !removed.has(words.length - 1)) {
    const last = words[words.length - 1];
    (open as Interval).end = Math.max((open as Interval).end, last.end + edge);
  }
  if (open) out.push(open);
  // Clamp, round, and join parts that touch.
  const merged: Interval[] = [];
  for (const part of out) {
    const start = round(Math.max(0, part.start));
    const end = round(Math.min(duration, part.end));
    if (end - start < 0.02) continue;
    const prev = merged.at(-1);
    if (prev && start <= prev.end + 0.001) prev.end = Math.max(prev.end, end);
    else merged.push({ start, end });
  }
  return merged;
}

/** Where a time of the original lands in the cut, or null when cut out. */
export function mapTime(t: number, keep: readonly Interval[]): number | null {
  let offset = 0;
  for (const part of keep) {
    if (t < part.start) return null;
    if (t <= part.end) return round(offset + t - part.start);
    offset += part.end - part.start;
  }
  return null;
}

/** The transcript of the cut: kept words at their new times. */
export function cutTranscript(
  words: readonly Word[],
  removed: ReadonlySet<number>,
  keep: readonly Interval[],
  language?: string
): Transcript {
  const kept: Word[] = [];
  words.forEach((word, i) => {
    if (removed.has(i)) return;
    const start = mapTime(Math.max(word.start, 0), keep);
    const end = mapTime(word.end, keep);
    if (start === null || end === null) return;
    kept.push({ text: word.text, start, end: Math.max(start, end) });
  });
  const segments: Transcript['segments'] = [];
  let line: Word[] = [];
  const flush = () => {
    if (!line.length) return;
    segments.push({
      start: line[0].start,
      end: line[line.length - 1].end,
      text: joinText(line),
    });
    line = [];
  };
  for (const word of kept) {
    const prev = line.at(-1);
    if (prev && word.start - prev.end > 1) flush();
    line.push(word);
    if (STOP.test(word.text)) flush();
  }
  flush();
  const duration = round(keep.reduce((sum, p) => sum + p.end - p.start, 0));
  return {
    text: joinText(kept),
    durationSeconds: duration,
    ...(language ? { language } : {}),
    segments,
    words: kept.map((w) => ({ word: w.text, start: w.start, end: w.end })),
  };
}
