import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { type CliError, EXIT } from '../src/errors.ts';
import {
  frameTimes,
  makeFrames,
  probeSeconds,
  type Runner,
  sheetGrid,
} from '../src/frames.ts';
import { setQuiet } from '../src/output.ts';

setQuiet(true);

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'makemidas-frames-'));
}

test('frameTimes takes the middle of each equal part', () => {
  assert.deepEqual(frameTimes(6, 3), [1, 3, 5]);
  assert.deepEqual(frameTimes(5, 1), [2.5]);
  for (const t of frameTimes(4.04, 16)) assert.ok(t > 0 && t < 4.04);
});

test('sheetGrid is close to square and fits every still', () => {
  assert.deepEqual(sheetGrid(1), { cols: 1, rows: 1 });
  assert.deepEqual(sheetGrid(6), { cols: 3, rows: 2 });
  assert.deepEqual(sheetGrid(9), { cols: 3, rows: 3 });
  assert.deepEqual(sheetGrid(10), { cols: 4, rows: 3 });
});

test('a missing FFmpeg is a usage error that says where to get it', async () => {
  const run: Runner = async () => {
    throw Object.assign(new Error('spawn ffprobe ENOENT'), { code: 'ENOENT' });
  };
  await assert.rejects(probeSeconds('clip.mp4', run), (error: CliError) => {
    assert.equal(error.exitCode, EXIT.USAGE);
    assert.equal(error.code, 'ffmpeg_missing');
    assert.match(error.message, /ffmpeg\.org/);
    return true;
  });
});

test('a file with no length is refused', async () => {
  const run: Runner = async () => 'N/A\n';
  await assert.rejects(probeSeconds('notes.txt', run), /has no length/);
});

test('makeFrames seeks to each time, scales, and tiles only this run', async () => {
  const out = await tempDir();
  const calls: string[][] = [];
  const run: Runner = async (command, args) => {
    calls.push([command, ...args]);
    if (command === 'ffprobe') return '8.0\n';
    await writeFile(args.at(-1)!, 'jpg');
    return '';
  };
  const result = await makeFrames(
    'https://cdn.test/a/my clip.mp4?sig=1',
    { count: 4, width: 320, out, force: false },
    run
  );
  const dir = join(out, 'my-clip-frames');
  assert.equal(result.seconds, 8);
  assert.equal(result.sheet, join(dir, 'sheet.jpg'));
  assert.deepEqual(
    result.frames.map((f) => f.seconds),
    [1, 3, 5, 7]
  );
  const grabs = calls.filter((c) => c[0] === 'ffmpeg' && c.includes('-ss'));
  assert.equal(grabs.length, 4);
  assert.equal(grabs[1][grabs[1].indexOf('-ss') + 1], '3');
  assert.ok(grabs[0].includes('scale=320:-2'));
  const tile = calls.at(-1)!;
  assert.ok(tile.some((a) => a === 'trim=end_frame=4,tile=2x2:padding=6:margin=6:color=black'));

  // A second run into the same folder needs --force.
  await assert.rejects(
    makeFrames(
      'https://cdn.test/a/my clip.mp4',
      { count: 4, width: 320, out, force: false },
      run
    ),
    /--force/
  );
});

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test(
  'makeFrames with the real FFmpeg',
  { skip: hasFfmpeg() ? false : 'FFmpeg is not installed' },
  async () => {
    const out = await tempDir();
    const clip = join(out, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=25:duration=3',
      '-pix_fmt',
      'yuv420p',
      clip,
    ]);
    const result = await makeFrames(clip, {
      count: 5,
      width: 160,
      out,
      force: false,
    });
    assert.ok(Math.abs(result.seconds - 3) < 0.1);
    assert.ok(existsSync(result.sheet));
    const files = await readdir(join(out, 'clip-frames'));
    assert.deepEqual(files.sort(), [
      '01.jpg',
      '02.jpg',
      '03.jpg',
      '04.jpg',
      '05.jpg',
      'sheet.jpg',
    ]);
    // Fewer stills over an older, longer run: the sheet holds only these.
    const again = await makeFrames(clip, {
      count: 2,
      width: 160,
      out,
      force: true,
    });
    const size = execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=width',
      '-of',
      'csv=p=0',
      again.sheet,
    ])
      .toString()
      .trim();
    // Two columns of 160 px, padding 6 between, margin 6 around.
    assert.equal(size, String(2 * 160 + 6 + 2 * 6));
  }
);

test('a file name starting with a dash is passed as a path', async () => {
  const out = await tempDir();
  const inputs: string[] = [];
  const run: Runner = async (command, args) => {
    if (command === 'ffprobe') {
      inputs.push(args.at(-1)!);
      return '2\n';
    }
    if (args.includes('-ss')) inputs.push(args[args.indexOf('-i') + 1]);
    await writeFile(args.at(-1)!, 'jpg');
    return '';
  };
  await makeFrames('-y.mp4', { count: 1, width: 160, out, force: false }, run);
  assert.deepEqual(inputs, ['./-y.mp4', './-y.mp4']);
});
