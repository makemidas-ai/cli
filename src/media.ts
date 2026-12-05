import { execFile, spawn } from 'node:child_process';
import { basename, extname } from 'node:path';
import { CliError, EXIT } from './errors.ts';
import { type Runner, runTool } from './frames.ts';

/*
 * What `captions` and `cut` need to know about a local recording, from
 * ffprobe, and how they run FFmpeg and HyperFrames.
 */

export type MediaInfo = {
  seconds: number;
  /** Null for an audio file. */
  video: { width: number; height: number; fps: number } | null;
  audio: boolean;
};

export function toolMissing(tool: string, command: string): CliError {
  return new CliError(
    `\`makemidas ${command}\` needs ${tool} on this computer: ${tool === 'FFmpeg' ? 'https://ffmpeg.org/download.html' : 'Node.js 22+ (https://nodejs.org)'}`,
    EXIT.USAGE,
    tool === 'FFmpeg' ? 'ffmpeg_missing' : 'node_missing'
  );
}

/** Frame rate from ffprobe's `30000/1001`, rounded; 30 when unreadable. */
export function parseRate(rate: string | undefined): number {
  const [num, den] = (rate ?? '').split('/').map(Number);
  const fps = den ? num / den : num;
  return Number.isFinite(fps) && fps > 1 && fps <= 240 ? Math.round(fps) : 30;
}

export async function probeMedia(
  source: string,
  command: string,
  run: Runner = runTool
): Promise<MediaInfo> {
  let out: string;
  try {
    out = await run('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type,width,height,avg_frame_rate,r_frame_rate:stream_disposition=attached_pic',
      '-of',
      'json',
      source,
    ]);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      throw toolMissing('FFmpeg', command);
    }
    throw new CliError(`Can't read ${source} as audio or video.`, EXIT.USAGE, 'bad_file');
  }
  const info = JSON.parse(out) as {
    format?: { duration?: string };
    streams?: {
      codec_type?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      disposition?: { attached_pic?: number };
    }[];
  };
  const seconds = Number.parseFloat(info.format?.duration ?? '');
  const streams = info.streams ?? [];
  // Cover art in an MP3 is a "video" stream of one picture: not a video.
  const v = streams.find(
    (s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.width && s.height
  );
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new CliError(`${source} has no length.`, EXIT.USAGE, 'bad_file');
  }
  return {
    seconds,
    video: v
      ? {
          width: v.width as number,
          height: v.height as number,
          fps: parseRate(v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate),
        }
      : null,
    audio: streams.some((s) => s.codec_type === 'audio'),
  };
}

/** `talk.mp4` → `talk`, safe as a file name. */
export function baseName(source: string): string {
  return basename(source, extname(source)).replace(/[^\w.-]+/g, '-') || 'video';
}

/** captions and cut work on a file on this computer, not a link. */
export function localFile(source: string, command: string): string {
  if (/^https?:\/\//i.test(source)) {
    throw new CliError(
      `\`makemidas ${command}\` works on a file on this computer; download ${source} first.`,
      EXIT.USAGE,
      'usage'
    );
  }
  return source;
}

/** A file name starting with "-" would read as an FFmpeg option. */
export function safeInput(source: string): string {
  return source.startsWith('-') ? `./${source}` : source;
}

/** Runs FFmpeg; on failure, its last line of output says why. */
export async function ffmpeg(args: string[], command: string, what: string): Promise<void> {
  await new Promise<void>((done, fail) => {
    execFile(
      'ffmpeg',
      ['-v', 'error', '-y', ...args],
      { maxBuffer: 16 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (!error) return done();
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return fail(toolMissing('FFmpeg', command));
        }
        const detail = String(stderr).trim().split('\n').at(-1);
        fail(new CliError(`${what}${detail ? `: ${detail}` : ''}`, EXIT.FAILED, 'ffmpeg_failed'));
      }
    );
  });
}

/**
 * Runs a long command (HyperFrames) with its progress shown on stderr,
 * so stdout stays for the result.
 */
export async function runVisible(
  program: string,
  args: string[],
  cwd: string,
  command: string
): Promise<void> {
  await new Promise<void>((done, fail) => {
    const child = spawn(program, args, { cwd, stdio: ['ignore', 2, 2] });
    child.on('error', (error) => {
      fail(
        (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? toolMissing('Node.js', command)
          : error
      );
    });
    child.on('exit', (code) => {
      if (code === 0) done();
      else
        fail(
          new CliError(
            `${program} ${args.slice(0, 3).join(' ')} stopped (exit ${code}); its output is above.`,
            EXIT.FAILED,
            'render_failed'
          )
        );
    });
  });
}
