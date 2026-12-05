import { existsSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Globals } from './commands.ts';
import { CliError, EXIT } from './errors.ts';
import { CAPTION_COLORS, HYPERFRAMES_VERSION } from './film-edit.ts';
import { baseName, ffmpeg, localFile, probeMedia, runVisible, safeInput } from './media.ts';
import { log, print, printJson } from './output.ts';
import { type CaptionGroup, captionGroups, readTranscript, timedWords } from './words.ts';

/*
 * `makemidas captions <video> --transcript <t.json>`: word-by-word captions
 * burned into a video on this computer. The captions are a HyperFrames
 * project (https://hyperframes.heygen.com): a transparent page where a few
 * words pop in at a time and the spoken word lights up. HyperFrames renders
 * it to a transparent MOV and FFmpeg lays that over the video, whose
 * picture and sound are otherwise untouched. The project stays, so the
 * look can be edited and rendered again with `npm run render`. Nothing is
 * sent to MakeMidas and nothing is charged.
 */

export type CaptionsOptions = {
  transcript: string;
  maxWords?: number;
  render: boolean;
  out: string;
  force: boolean;
};

const WIDE = /[⺀-鿿가-힯豈-﫿︰-﹏＀-￯]/;
/** Captions render at most this many pixels on the long side, then scale. */
const MAX_SIDE = 1920;

function r(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The page size: the video's, scaled so the long side is at most 1920. */
export function pageSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** Words and width per caption: fewer, bigger words on a tall video. */
export function captionFit(width: number, height: number, maxWords?: number) {
  const tall = width < height;
  return { maxWords: maxWords ?? (tall ? 3 : 5), maxEms: tall ? 8 : 14 };
}

/** Where captions sit: clear of the buttons short-video apps draw. */
function captionBox(width: number, height: number) {
  if (width < height) {
    return {
      left: Math.round(width * 0.111),
      width: Math.round(width * 0.778),
      bottom: Math.round(height * 0.3),
      size: Math.round(width * 0.08),
    };
  }
  const square = width === height;
  return {
    left: Math.round(width * 0.08),
    width: Math.round(width * 0.84),
    bottom: Math.round(height * (square ? 0.14 : 0.09)),
    size: Math.round(Math.min(width, height) * (square ? 0.07 : 0.06)),
  };
}

/** The captions page: transparent, one block per caption group. Pure. */
export function captionsHtml(
  groups: readonly CaptionGroup[],
  size: { width: number; height: number },
  seconds: number
): string {
  const { width: W, height: H } = size;
  const total = r(seconds);
  const box = captionBox(W, H);
  const blocks: string[] = [];
  const tweens: string[] = [];
  groups.forEach((group, g) => {
    const id = `c${g + 1}`;
    const show = r(Math.max(0, group.start - 0.04));
    const hide = r(Math.min(group.end, total));
    if (hide <= show) return;
    const words = group.words.map((word, w) => {
      const gap =
        w > 0 && !(WIDE.test(group.words[w - 1].text.slice(-1)) && WIDE.test(word.text[0]))
          ? ' '
          : '';
      const wid = `${id}w${w}`;
      const off = Math.min(group.words[w + 1]?.start ?? word.end, hide);
      tweens.push(
        `tl.fromTo('#${wid}', { color: '${CAPTION_COLORS.ink}', scale: 1 }, { color: '${CAPTION_COLORS.lit}', scale: 1.06, duration: 0.07, ease: 'power2.out', immediateRender: false }, ${r(Math.max(word.start, show))});`,
        `tl.fromTo('#${wid}', { color: '${CAPTION_COLORS.lit}', scale: 1.06 }, { color: '${CAPTION_COLORS.ink}', scale: 1, duration: 0.1, ease: 'power2.in', immediateRender: false }, ${r(off)});`
      );
      const cls = WIDE.test(word.text[0]) ? 'w cjk' : 'w';
      return `${gap}<span class="${cls}" id="${wid}">${escapeHtml(word.text)}</span>`;
    });
    blocks.push(
      `<div class="cap clip" id="${id}" data-start="${show}" data-duration="${r(hide - show)}" data-track-index="1">` +
        `<div class="cap-in" data-layout-allow-overlap>${words.join('')}</div></div>`
    );
    tweens.push(
      `tl.fromTo('#${id} .cap-in', { scale: 0.72, y: ${Math.round(box.size * 0.28)}, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: 0.16, ease: 'back.out(2.2)' }, ${show});`
    );
  });
  const indent = (lines: string[], pad: string) => lines.map((line) => pad + line).join('\n');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>Captions</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      @font-face { font-family: 'Inter'; font-weight: 900; src: url('assets/fonts/inter-latin-900-normal.woff2') format('woff2'); }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: transparent; }
      #root { position: relative; width: ${W}px; height: ${H}px; }
      /* Captions: edit the size, colours and place here, then npm run render. */
      .cap { position: absolute; left: ${box.left}px; width: ${box.width}px; bottom: ${box.bottom}px; display: flex; justify-content: center; align-items: flex-end; }
      .cap-in { text-align: center; font-family: 'Inter', sans-serif; font-weight: 900; font-size: ${box.size}px; line-height: 1.12; letter-spacing: -0.01em; color: ${CAPTION_COLORS.ink}; -webkit-text-stroke: ${Math.round(box.size * 0.15)}px #000; paint-order: stroke fill; text-shadow: 0 ${Math.round(box.size * 0.07)}px ${Math.round(box.size * 0.2)}px rgba(0, 0, 0, 0.55); }
      .w { display: inline-block; transform-origin: 50% 70%; margin: 0 0.1em; }
      .w.cjk { margin: 0 0.02em; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
${indent(blocks, '      ')}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
${indent(tweens, '      ')}
      window.__timelines['main'] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
}

/** FFmpeg's arguments to lay the captions over the video. */
export function overlayArgs(
  video: string,
  layer: string,
  size: { width: number; height: number },
  output: string,
  audio: boolean
): string[] {
  return [
    '-i',
    video,
    '-i',
    layer,
    '-filter_complex',
    `[1:v]scale=${size.width}:${size.height}[c];[0:v][c]overlay=0:0:eof_action=pass:format=auto,format=yuv420p[v]`,
    '-map',
    '[v]',
    ...(audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k'] : []),
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-preset',
    'medium',
    '-movflags',
    '+faststart',
    output,
  ];
}

const sh = (arg: string) => `'${arg.replace(/'/g, `'\\''`)}'`;

function fontsDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
}

export async function captions(g: Globals, source: string, opts: CaptionsOptions): Promise<void> {
  const t = timedWords(await readTranscript(opts.transcript));
  if (!t.words.length) {
    throw new CliError(`${opts.transcript} has no words to caption.`, EXIT.USAGE, 'bad_transcript');
  }
  const input = resolve(safeInput(localFile(source, 'captions')));
  const media = await probeMedia(input, 'captions');
  if (!media.video) {
    throw new CliError(`${source} has no picture to put captions on.`, EXIT.USAGE, 'bad_file');
  }
  if (t.estimated) {
    log(
      'This transcript has no word timings, so each word is timed by guessing within its sentence. For captions that follow the voice exactly, transcribe with Nemotron, which times every word: `makemidas transcribe <file> -m nvidia/nemotron-3.5-transcribe --format json`.'
    );
  }
  const size = pageSize(media.video.width, media.video.height);
  const groups = captionGroups(
    t.words,
    captionFit(media.video.width, media.video.height, opts.maxWords)
  );
  const out = resolve(opts.out);
  const name = baseName(source);
  const dir = join(out, `${name}-captions`);
  const output = join(out, `${name}-captions.mp4`);
  if ((existsSync(join(dir, 'index.html')) || existsSync(output)) && !opts.force) {
    throw new CliError(
      `${existsSync(output) ? output : dir} exists; use --force to overwrite or -o for another folder.`,
      EXIT.USAGE,
      'exists'
    );
  }
  await mkdir(join(dir, 'assets', 'fonts'), { recursive: true });
  for (const font of ['inter-latin-900-normal.woff2', 'OFL.txt']) {
    await copyFile(join(fontsDir(), font), join(dir, 'assets', 'fonts', font));
  }
  const layer = join(dir, 'renders', 'captions.mov');
  const hf = `npx --yes hyperframes@${HYPERFRAMES_VERSION}`;
  const renderLayer = `${hf} render --format mov --fps ${media.video.fps} -o renders/captions.mov`;
  const burn = `ffmpeg -v error -y ${overlayArgs(input, 'renders/captions.mov', media.video, output, media.audio).map(sh).join(' ')}`;
  const files: Record<string, string> = {
    'index.html': captionsHtml(groups, size, media.seconds),
    'words.json': `${JSON.stringify({ estimated: t.estimated, groups }, null, 2)}\n`,
    'package.json': `${JSON.stringify(
      {
        name: `${name}-captions`,
        private: true,
        type: 'module',
        scripts: {
          check: `${hf} check`,
          preview: `${hf} preview`,
          render: `${renderLayer} && ${burn}`,
        },
      },
      null,
      2
    )}\n`,
    'hyperframes.json': `${JSON.stringify({ $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', paths: { assets: 'assets' } }, null, 2)}\n`,
    'README.md': `# Captions for ${name}\n\nMade by \`makemidas captions\`. \`index.html\` is the captions layer (styles at the top);\n\`words.json\` holds each caption's words and times. \`npm run render\` renders the\nlayer and lays it over the video into ${output}.\n`,
  };
  for (const [file, body] of Object.entries(files)) {
    await writeFile(join(dir, file), body);
  }
  if (!opts.render) {
    if (g.json) printJson({ dir, groups: groups.length, estimated: t.estimated, next: [`cd ${JSON.stringify(dir)}`, 'npm run render'] });
    else {
      print(dir);
      log(`Captions project ready (${groups.length} captions). Render it: cd ${JSON.stringify(dir)} && npm run render`);
    }
    return;
  }
  log(`Rendering ${groups.length} captions over ${media.seconds.toFixed(1)}s with HyperFrames (the first run downloads a headless Chrome)…`);
  await runVisible(
    'npx',
    ['--yes', `hyperframes@${HYPERFRAMES_VERSION}`, 'render', '--format', 'mov', '--fps', String(media.video.fps), '-o', 'renders/captions.mov'],
    dir,
    'captions'
  );
  if (!existsSync(layer)) {
    throw new CliError('HyperFrames made no captions layer; its output is above.', EXIT.FAILED, 'render_failed');
  }
  log('Laying the captions over the video…');
  await ffmpeg(overlayArgs(input, layer, media.video, output, media.audio), 'captions', `Can't put the captions on ${source}`);
  if (g.json) {
    printJson({ file: output, dir, groups: groups.length, estimated: t.estimated });
    return;
  }
  print(output);
  log(`Edit the look in ${join(dir, 'index.html')} and run \`npm run render\` there to make it again.`);
}
