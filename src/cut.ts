import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Globals } from './commands.ts';
import { CliError, EXIT } from './errors.ts';
import { baseName, ffmpeg, localFile, type MediaInfo, probeMedia, safeInput } from './media.ts';
import { log, print, printJson } from './output.ts';
import {
  cutTranscript,
  type Interval,
  isFiller,
  keepIntervals,
  parseWordRanges,
  readTranscript,
  timedWords,
  type Word,
} from './words.ts';

/*
 * `makemidas cut <video> --transcript <t.json>`: cut a recording on its
 * words, on this computer with FFmpeg. `--list` numbers the words;
 * `--remove 12-18,40` drops words by number, `--fillers` drops um and uh,
 * `--gaps 0.4` shortens every pause to at most that. Writes the cut and
 * its transcript (words at their new times) for `makemidas captions`.
 * Nothing is sent to MakeMidas and nothing is charged.
 */

export type CutOptions = {
  transcript: string;
  list: boolean;
  remove?: string;
  fillers: boolean;
  gaps?: number;
  out: string;
  force: boolean;
};

export type CutPlan = {
  removed: number[];
  keep: Interval[];
  seconds: number;
  cutSeconds: number;
};

function fmt(t: number): string {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0')}`;
}

/** The numbered words, as `--list` prints them. */
export function wordList(words: readonly Word[]): string {
  return words
    .map((w, i) => `${String(i + 1).padStart(5)}  ${fmt(w.start)}  ${w.text}`)
    .join('\n');
}

/** Which words go and which parts stay. Pure. */
export function planCut(
  words: readonly Word[],
  duration: number,
  opts: Pick<CutOptions, 'remove' | 'fillers' | 'gaps'>
): CutPlan {
  const removed = new Set(opts.remove ? parseWordRanges(opts.remove, words.length) : []);
  if (opts.fillers) {
    words.forEach((w, i) => {
      if (isFiller(w.text)) removed.add(i);
    });
  }
  const keep = keepIntervals(words, removed, duration, opts.gaps);
  return {
    removed: [...removed].sort((a, b) => a - b),
    keep,
    seconds: duration,
    cutSeconds: Math.round(keep.reduce((sum, p) => sum + p.end - p.start, 0) * 1000) / 1000,
  };
}

/** FFmpeg's filter graph: each kept part trimmed, faded a hair, joined. */
export function cutFilter(keep: readonly Interval[], media: MediaInfo): string {
  const parts: string[] = [];
  const labels: string[] = [];
  keep.forEach((p, i) => {
    const len = Math.round((p.end - p.start) * 1000) / 1000;
    const fade = Math.min(0.01, len / 4);
    if (media.video) {
      parts.push(
        `[0:v]trim=start=${p.start}:end=${p.end},setpts=PTS-STARTPTS[v${i}]`
      );
      labels.push(`[v${i}]`);
    }
    if (media.audio) {
      parts.push(
        `[0:a]atrim=start=${p.start}:end=${p.end},asetpts=PTS-STARTPTS,afade=t=in:d=${fade},afade=t=out:st=${Math.max(0, len - fade)}:d=${fade}[a${i}]`
      );
      labels.push(`[a${i}]`);
    }
  });
  const v = media.video ? 1 : 0;
  const a = media.audio ? 1 : 0;
  const outs = `${v ? '[v]' : ''}${a ? '[a]' : ''}`;
  parts.push(`${labels.join('')}concat=n=${keep.length}:v=${v}:a=${a}${outs}`);
  return parts.join(';');
}

export async function cut(g: Globals, source: string, opts: CutOptions): Promise<void> {
  const t = timedWords(await readTranscript(opts.transcript));
  if (!t.words.length) {
    throw new CliError(`${opts.transcript} has no words to cut on.`, EXIT.USAGE, 'bad_transcript');
  }
  if (opts.list) {
    if (g.json) {
      printJson({
        estimated: t.estimated,
        words: t.words.map((w, i) => ({ n: i + 1, ...w })),
      });
    } else {
      print(wordList(t.words));
      if (t.estimated) log(ESTIMATED);
    }
    return;
  }
  if (!opts.remove && !opts.fillers && opts.gaps === undefined) {
    throw new CliError(
      'Say what to cut: --remove <word numbers> (see --list), --fillers, or --gaps <seconds>.',
      EXIT.USAGE,
      'usage'
    );
  }
  if (t.estimated) log(ESTIMATED);
  const input = safeInput(localFile(source, 'cut'));
  const media = await probeMedia(input, 'cut');
  const plan = planCut(t.words, media.seconds, opts);
  if (!plan.keep.length) {
    throw new CliError('That removes every word; nothing would be left.', EXIT.USAGE, 'usage');
  }
  const dir = resolve(opts.out);
  const ext = media.video ? 'mp4' : 'm4a';
  const file = join(dir, `${baseName(source)}-cut.${ext}`);
  const json = join(dir, `${baseName(source)}-cut.json`);
  for (const path of [file, json]) {
    if (existsSync(path) && !opts.force) {
      throw new CliError(`${path} exists; use --force to overwrite or -o for another folder.`, EXIT.USAGE, 'exists');
    }
  }
  await mkdir(dir, { recursive: true });
  log(
    `Cutting ${plan.removed.length} words: ${plan.seconds.toFixed(1)}s → ${plan.cutSeconds.toFixed(1)}s in ${plan.keep.length} parts…`
  );
  await ffmpeg(
    [
      '-i',
      input,
      '-filter_complex',
      cutFilter(plan.keep, media),
      ...(media.video ? ['-map', '[v]'] : []),
      ...(media.audio ? ['-map', '[a]'] : []),
      ...(media.video ? ['-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p'] : []),
      ...(media.audio ? ['-c:a', 'aac', '-b:a', '192k'] : []),
      '-movflags',
      '+faststart',
      file,
    ],
    'cut',
    `Can't cut ${source}`
  );
  const removed = new Set(plan.removed);
  const transcript = cutTranscript(t.words, removed, plan.keep, t.language);
  await writeFile(json, `${JSON.stringify(transcript, null, 2)}\n`);
  if (g.json) {
    printJson({
      file,
      transcript: json,
      seconds: plan.seconds,
      cutSeconds: plan.cutSeconds,
      removedWords: plan.removed.map((i) => ({ n: i + 1, ...t.words[i] })),
      keep: plan.keep,
    });
    return;
  }
  print(file);
  log(`Transcript of the cut: ${json} (use it with \`makemidas captions\`).`);
}

const ESTIMATED =
  'This transcript has no word timings, so they are estimated from its segments and a cut may land mid-word. For exact cuts, transcribe with Nemotron, which times every word: `makemidas transcribe <file> -m nvidia/nemotron-3.5-transcribe --format json`.';
