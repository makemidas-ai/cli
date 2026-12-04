import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import type { Globals } from './commands.ts';
import { CliError, EXIT } from './errors.ts';
import { log, print, printJson } from './output.ts';

/*
 * `makemidas frames <video>`: stills from a clip, evenly spread, and one
 * contact sheet of them, made on this computer with FFmpeg. An agent opens
 * the sheet to check a clip it cannot watch. Nothing is sent to MakeMidas
 * and nothing is charged.
 */

export const FRAME_DEFAULTS = { count: 6, width: 480 } as const;

/** Runs a program and gives its stdout; rejects with the process error. */
export type Runner = (command: string, args: string[]) => Promise<string>;

export const runTool: Runner = (command, args) =>
  new Promise((done, fail) => {
    execFile(
      command,
      args,
      { maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          Object.assign(error, { stderr: String(stderr) });
          fail(error);
        } else {
          done(String(stdout));
        }
      }
    );
  });

/** Where `count` stills fall: the middle of each equal part of the clip. */
export function frameTimes(seconds: number, count: number): number[] {
  return Array.from(
    { length: count },
    (_, i) => Math.round(((i + 0.5) * seconds * 1000) / count) / 1000
  );
}

/** Columns and rows of the contact sheet: close to square, wider than tall. */
export function sheetGrid(count: number): { cols: number; rows: number } {
  const cols = Math.ceil(Math.sqrt(count));
  return { cols, rows: Math.ceil(count / cols) };
}

function missingTool(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

/** A tool error as one readable line, FFmpeg's own last line included. */
function toolError(what: string, error: unknown): CliError {
  if (missingTool(error)) {
    return new CliError(
      '`makemidas frames` needs FFmpeg (ffmpeg and ffprobe on the PATH): https://ffmpeg.org/download.html',
      EXIT.USAGE,
      'ffmpeg_missing'
    );
  }
  const detail = String((error as { stderr?: string })?.stderr ?? '')
    .trim()
    .split('\n')
    .at(-1);
  return new CliError(
    `${what}${detail ? `: ${detail}` : ''}`,
    EXIT.USAGE,
    'bad_file'
  );
}

/** The clip's length in seconds, from ffprobe. */
export async function probeSeconds(
  source: string,
  run: Runner = runTool
): Promise<number> {
  let out: string;
  try {
    out = await run('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      source,
    ]);
  } catch (error) {
    throw toolError(`Can't read ${source} as a video`, error);
  }
  const seconds = Number.parseFloat(out.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new CliError(
      `${source} has no length; give a video file or link.`,
      EXIT.USAGE,
      'bad_file'
    );
  }
  return seconds;
}

export type FramesOptions = {
  count: number;
  width: number;
  out: string;
  force: boolean;
};

export type FramesResult = {
  seconds: number;
  sheet: string;
  frames: { file: string; seconds: number }[];
};

/** `clip.mp4` and `https://…/clip.mp4?x` both name the folder `clip-frames`. */
function folderName(source: string): string {
  let name = source;
  if (/^https?:\/\//i.test(source)) {
    try {
      name = decodeURIComponent(new URL(source).pathname);
    } catch {
      name = 'video';
    }
  }
  const base = basename(name, extname(name)).replace(/[^\w.-]+/g, '-');
  return `${base || 'video'}-frames`;
}

/**
 * Save `count` stills of the clip and a contact sheet of them under
 * `<out>/<name>-frames/`. Refuses to overwrite without `force`.
 */
export async function makeFrames(
  source: string,
  opts: FramesOptions,
  run: Runner = runTool
): Promise<FramesResult> {
  // A name starting with "-" would read as an FFmpeg option.
  const input = source.startsWith('-') ? `./${source}` : source;
  const seconds = await probeSeconds(input, run);
  const dir = join(resolve(opts.out), folderName(source));
  const sheet = join(dir, 'sheet.jpg');
  if (existsSync(sheet) && !opts.force) {
    throw new CliError(
      `${dir} exists; use --force to overwrite or -o for another folder.`,
      EXIT.USAGE,
      'exists'
    );
  }
  await mkdir(dir, { recursive: true });
  const frames: FramesResult['frames'] = [];
  for (const [i, at] of frameTimes(seconds, opts.count).entries()) {
    const file = join(dir, `${String(i + 1).padStart(2, '0')}.jpg`);
    try {
      await run('ffmpeg', [
        '-v',
        'error',
        '-ss',
        String(at),
        '-i',
        input,
        '-frames:v',
        '1',
        '-vf',
        `scale=${opts.width}:-2`,
        '-q:v',
        '3',
        '-y',
        file,
      ]);
    } catch (error) {
      throw toolError(`Can't take a frame at ${at}s`, error);
    }
    if (!existsSync(file)) {
      throw new CliError(
        `FFmpeg made no frame at ${at}s of ${source}.`,
        EXIT.USAGE,
        'bad_file'
      );
    }
    frames.push({ file, seconds: at });
  }
  const { cols, rows } = sheetGrid(frames.length);
  try {
    await run('ffmpeg', [
      '-v',
      'error',
      '-i',
      join(dir, '%02d.jpg'),
      '-vf',
      // Only this run's stills, not ones left from a run with more.
      `trim=end_frame=${frames.length},tile=${cols}x${rows}:padding=6:margin=6:color=black`,
      '-frames:v',
      '1',
      '-q:v',
      '3',
      '-y',
      sheet,
    ]);
  } catch (error) {
    throw toolError("Can't make the contact sheet", error);
  }
  return { seconds, sheet, frames };
}

/** The command: saves the stills and the sheet, prints the sheet's path. */
export async function frames(
  g: Globals,
  source: string,
  opts: FramesOptions,
  run: Runner = runTool
): Promise<void> {
  const result = await makeFrames(source, opts, run);
  if (g.json) {
    printJson(result);
    return;
  }
  log(
    `${result.frames.length} frames of ${result.seconds.toFixed(1)}s at ${result.frames.map((f) => `${f.seconds}s`).join(', ')}`
  );
  print(result.sheet);
}
