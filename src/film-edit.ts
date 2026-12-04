import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Api, FilmEditKit } from './api.ts';
import type { Globals, SaveOptions } from './commands.ts';
import { writeOutput } from './commands.ts';
import { log, print, printJson } from './output.ts';

/*
 * `makemidas film edit <id>`: a finished film as a HyperFrames project
 * (https://hyperframes.heygen.com) an agent or a person renders and keeps
 * editing on their own computer. The service sends the edit kit: every
 * clip, voiceover line and the music on one timeline, each line's words
 * with the time each is heard, and caption groups. This writes the pieces
 * under assets/ and an index.html that plays them with a slow push-in on
 * every shot (held shots play slower rather than freeze), captions that pop
 * in a few words at a time with the spoken word lit, and the music under
 * the voice. Nothing here is charged.
 */

/** The HyperFrames release the project's scripts pin, for repeatable renders. */
export const HYPERFRAMES_VERSION = '0.10.11';
const GSAP_URL = 'https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js';

/** The caption look: white words, the spoken one in gold. */
export const CAPTION_COLORS = { ink: '#ffffff', lit: '#FFC83D' } as const;

const WIDE = /[⺀-鿿가-힯豈-﫿︰-﹏＀-￯]/;

const EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
};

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

/** Local file names for the kit's pieces, relative to the project. */
export type EditFiles = {
  clips: string[];
  voiceover: string[];
  music: string | null;
};

/** Where captions sit: clear of the buttons short-video apps draw. */
function captionBox(width: number, height: number) {
  if (width < height) {
    // 9:16: the area TikTok, Reels and Shorts all leave clear.
    return {
      left: Math.round(width * 0.111),
      width: Math.round(width * 0.611),
      bottom: Math.round(height * 0.365),
      size: Math.round(width * 0.08),
    };
  }
  const square = width === height;
  return {
    left: Math.round(width * 0.12),
    width: Math.round(width * 0.76),
    bottom: Math.round(height * (square ? 0.16 : 0.1)),
    size: Math.round(Math.min(width, height) * (square ? 0.075 : 0.065)),
  };
}

/** The composition: the film as HyperFrames HTML. Pure. */
export function compositionHtml(kit: FilmEditKit, files: EditFiles): string {
  const { width: W, height: H } = kit;
  const total = r(kit.seconds);
  const shots: string[] = [];
  const tweens: string[] = [];
  const crossfade = kit.transition === 'crossfade';
  kit.clips.forEach((clip, i) => {
    const n = i + 1;
    const held = clip.playbackRate < 1;
    const push = held ? 1.1 : 1.06;
    const drift = held ? 0 : [0, -2, 2][i % 3];
    shots.push(
      `<div class="shot" id="s${n}"><div class="inner" data-layout-allow-overflow>` +
        `<video id="v${n}" class="clip" src="${escapeHtml(files.clips[i])}" ` +
        `data-start="${r(clip.start)}" data-duration="${r(clip.seconds)}" ` +
        `data-playback-rate="${clip.playbackRate}" data-track-index="${n}" ` +
        'muted playsinline></video></div></div>'
    );
    tweens.push(
      `tl.fromTo('#s${n} .inner', { scale: 1, xPercent: 0 }, { scale: ${push}, xPercent: ${drift}, duration: ${r(clip.seconds)}, ease: 'none' }, ${r(clip.start)});`
    );
    if (crossfade && i > 0) {
      const overlap = r(kit.clips[i - 1].start + kit.clips[i - 1].seconds - clip.start);
      if (overlap > 0) {
        tweens.push(
          `tl.fromTo('#s${n}', { opacity: 0 }, { opacity: 1, duration: ${overlap}, ease: 'none' }, ${r(clip.start)});`
        );
      }
    }
  });

  const audio: string[] = kit.voiceover.map(
    (line, i) =>
      `<audio id="voice${i + 1}" src="${escapeHtml(files.voiceover[i])}" ` +
      `data-start="${r(line.start)}" data-duration="${r(line.seconds)}" ` +
      `data-track-index="${100 + i}" data-volume="1"></audio>`
  );
  if (kit.music && files.music) {
    const v = kit.music.volume;
    const lane = {
      version: 1,
      lanes: [
        {
          target: 'volume',
          points: [
            { t: 0, v: 0 },
            { t: 0.6, v },
            { t: r(Math.max(0.6, total - 1.2)), v },
            { t: total, v: 0 },
          ],
        },
      ],
    };
    audio.push(
      `<audio id="music" src="${escapeHtml(files.music)}" data-start="0" ` +
        `data-duration="${total}" data-track-index="99" ` +
        `data-automation='${JSON.stringify(lane)}'></audio>`
    );
  }

  const box = captionBox(W, H);
  const captions: string[] = [];
  kit.captions.forEach((group, g) => {
    const id = `c${g + 1}`;
    const show = r(Math.max(0, group.start - 0.04));
    const hide = r(Math.min(group.end - 0.04, total));
    if (hide <= show) return;
    const words = group.words.map((word, w) => {
      const gap =
        w > 0 &&
        !(WIDE.test(group.words[w - 1].text.slice(-1)) && WIDE.test(word.text[0]))
          ? ' '
          : '';
      const wid = `${id}w${w}`;
      const off = group.words[w + 1]?.start ?? word.end;
      tweens.push(
        `tl.fromTo('#${wid}', { color: '${CAPTION_COLORS.ink}', scale: 1 }, { color: '${CAPTION_COLORS.lit}', scale: 1.1, duration: 0.07, ease: 'power2.out', immediateRender: false }, ${r(word.start)});`,
        `tl.fromTo('#${wid}', { color: '${CAPTION_COLORS.lit}', scale: 1.1 }, { color: '${CAPTION_COLORS.ink}', scale: 1, duration: 0.1, ease: 'power2.in', immediateRender: false }, ${r(off)});`
      );
      return `${gap}<span class="w" id="${wid}">${escapeHtml(word.text)}</span>`;
    });
    captions.push(
      `<div class="cap clip" id="${id}" data-start="${show}" data-duration="${r(hide - show)}" data-track-index="200">` +
        `<div class="cap-in" data-layout-allow-overlap>${words.join('')}</div></div>`
    );
    tweens.push(
      `tl.fromTo('#${id} .cap-in', { scale: 0.72, y: ${Math.round(box.size * 0.28)}, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: 0.16, ease: 'back.out(2.2)' }, ${show});`
    );
  });
  tweens.push(
    `tl.fromTo('#fade', { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'none' }, ${r(Math.max(0, total - 0.35))});`
  );

  const indent = (lines: string[], pad: string) =>
    lines.map((line) => pad + line).join('\n');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${escapeHtml(kit.title)}</title>
    <script src="${GSAP_URL}"></script>
    <style>
      @font-face { font-family: 'Inter'; font-weight: 900; src: url('assets/fonts/inter-latin-900-normal.woff2') format('woff2'); }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
      #root { position: relative; width: ${W}px; height: ${H}px; }
      .shot, .inner { position: absolute; inset: 0; overflow: hidden; }
      .inner { transform-origin: 50% 40%; }
      .inner video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      /* Captions: edit the size, colours and place here. */
      .cap { position: absolute; left: ${box.left}px; width: ${box.width}px; bottom: ${box.bottom}px; display: flex; justify-content: center; align-items: flex-end; }
      .cap-in { text-align: center; font-family: 'Inter', sans-serif; font-weight: 900; font-size: ${box.size}px; line-height: 1.1; letter-spacing: -0.01em; color: ${CAPTION_COLORS.ink}; -webkit-text-stroke: ${Math.round(box.size * 0.15)}px #000; paint-order: stroke fill; text-shadow: 0 ${Math.round(box.size * 0.07)}px ${Math.round(box.size * 0.2)}px rgba(0, 0, 0, 0.55); }
      .w { display: inline-block; transform-origin: 50% 70%; margin: 0 0.05em; }
      #fade { position: absolute; inset: 0; background: #000; opacity: 0; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
${indent(shots, '      ')}
${indent(captions, '      ')}
      <div id="fade"></div>
${indent(audio, '      ')}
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

function projectPackage(name: string): string {
  const hf = `npx --yes hyperframes@${HYPERFRAMES_VERSION}`;
  return `${JSON.stringify(
    {
      name,
      private: true,
      type: 'module',
      scripts: {
        check: `${hf} check`,
        preview: `${hf} preview`,
        render: `${hf} render --quality delivery -o renders/film.mp4`,
      },
    },
    null,
    2
  )}\n`;
}

const HYPERFRAMES_JSON = `${JSON.stringify(
  {
    $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
    paths: { assets: 'assets' },
    media: { autoProxy: true },
  },
  null,
  2
)}\n`;

function readme(kit: FilmEditKit, dir: string): string {
  return `# ${kit.title}

A HyperFrames project of MakeMidas film ${kit.filmId}, made by \`makemidas film edit\`.

- \`npm run render\` makes \`renders/film.mp4\` (${kit.width}x${kit.height}, ${kit.seconds}s).
- \`npm run preview\` opens it in HyperFrames Studio; \`npm run check\` lints it.
- \`index.html\` is the film: each shot is a \`<video>\` with its start, length
  and playback rate; captions are the \`.cap\` blocks, styled at the top of the
  file; \`kit.json\` holds the timeline and each word's time.
- Ask your agent for changes in plain words ("bigger captions", "music
  quieter", "cut shot 3 shorter"); the makemidas-film-edit skill knows this
  layout.

Made in ${dir}.
`;
}

/** The fonts shipped with the CLI (OFL), for the captions. */
function fontsDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
}

/**
 * Writes the HyperFrames project for film `id` into `<out>/film-<id>-edit/`
 * and returns its directory and the files written.
 */
export async function writeEditProject(
  api: Api,
  id: string,
  save: SaveOptions
): Promise<{ dir: string; files: string[]; kit: FilmEditKit }> {
  const kit = await api.filmEditKit(id);
  const dir = resolve(save.out ?? '.', `film-${id.slice(0, 8)}-edit`);
  await mkdir(join(dir, 'assets', 'fonts'), { recursive: true });
  const written: string[] = [];
  const fetchTo = async (url: string, name: string): Promise<string> => {
    const { bytes, type } = await api.download(url);
    const rel = `assets/${name}.${EXT[type.split(';')[0].trim()] ?? 'bin'}`;
    if (await writeOutput(join(dir, rel), bytes, save.force)) {
      written.push(join(dir, rel));
    }
    return rel;
  };
  log(`Downloading ${kit.clips.length} clips, ${kit.voiceover.length} voiceover lines${kit.music ? ' and the music' : ''}…`);
  const files: EditFiles = { clips: [], voiceover: [], music: null };
  let shot = 0;
  for (const clip of kit.clips) {
    const name =
      clip.kind === 'title_card'
        ? 'title-card'
        : clip.kind === 'end_card'
          ? 'end-card'
          : `clip-${++shot}`;
    files.clips.push(await fetchTo(clip.url, name));
  }
  for (const [i, line] of kit.voiceover.entries()) {
    files.voiceover.push(await fetchTo(line.url, `voice-${i + 1}`));
  }
  if (kit.music) files.music = await fetchTo(kit.music.url, 'music');
  for (const font of ['inter-latin-900-normal.woff2', 'OFL.txt']) {
    await copyFile(join(fontsDir(), font), join(dir, 'assets', 'fonts', font));
  }
  const text = (name: string, body: string) => ({ name, body });
  const local = {
    ...kit,
    clips: kit.clips.map(({ url: _url, ...clip }, i) => ({ ...clip, file: files.clips[i] })),
    voiceover: kit.voiceover.map(({ url: _url, ...line }, i) => ({
      ...line,
      file: files.voiceover[i],
    })),
    music: kit.music && files.music ? { volume: kit.music.volume, file: files.music } : null,
  };
  for (const file of [
    text('index.html', compositionHtml(kit, files)),
    text('kit.json', `${JSON.stringify(local, null, 2)}\n`),
    text('package.json', projectPackage(`film-${id.slice(0, 8)}`)),
    text('hyperframes.json', HYPERFRAMES_JSON),
    text('README.md', readme(kit, dir)),
  ]) {
    const path = join(dir, file.name);
    if (await writeOutput(path, new TextEncoder().encode(file.body), save.force)) {
      written.push(path);
    }
  }
  return { dir, files: written, kit };
}

export async function filmEdit(
  api: Api,
  g: Globals,
  id: string,
  save: SaveOptions
): Promise<void> {
  const { dir, files, kit } = await writeEditProject(api, id, save);
  const next = [`cd ${JSON.stringify(dir)}`, 'npm run render'];
  if (g.json) {
    printJson({ id: kit.filmId, dir, files, seconds: kit.seconds, next });
    return;
  }
  print(dir);
  log(
    `HyperFrames project ready (${kit.seconds}s, ${kit.captions.length} caption groups). Render it on this computer, free:\n  ${next.join('\n  ')}\nNeeds Node.js 22+ and FFmpeg; the first render downloads a headless Chrome.`
  );
}
