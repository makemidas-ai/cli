import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Api, type FilmEditKit } from '../src/api.ts';
import { compositionHtml, filmEdit, HYPERFRAMES_VERSION } from '../src/film-edit.ts';
import { setQuiet } from '../src/output.ts';

process.env.MAKEMIDAS_API_KEY = 'mm_test';
setQuiet(true);

const ID = '11111111-2222-3333-4444-555555555555';

function kit(extra: Partial<FilmEditKit> = {}): FilmEditKit {
  const words = [
    { text: 'your', start: 0.1, end: 0.4 },
    { text: 'new', start: 0.4, end: 0.7 },
    { text: 'mug.', start: 0.7, end: 1.1 },
  ];
  return {
    filmId: ID,
    title: 'Mug <launch>',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    seconds: 9.5,
    clips: [
      { kind: 'shot', shotId: 'a', start: 0, seconds: 5.5, sourceSeconds: 4, playbackRate: 0.75, url: 'https://files.test/a.mp4', talking: false },
      { kind: 'shot', shotId: 'b', start: 5.5, seconds: 4, sourceSeconds: 4, playbackRate: 1, url: 'https://files.test/b.mp4', talking: false },
    ],
    voiceover: [
      { shotId: 'a', start: 0, seconds: 5.3, text: 'your new mug.', url: 'https://files.test/v.wav', words },
    ],
    captions: [{ start: 0.1, end: 1.3, words }],
    music: { url: 'https://files.test/m.mp3', volume: 0.16 },
    transition: 'cut',
    howTo: '',
    ...extra,
  };
}

const files = {
  clips: ['assets/clip-1.mp4', 'assets/clip-2.mp4'],
  voiceover: ['assets/voice-1.wav'],
  music: 'assets/music.mp3',
};

test('places each clip at its start, length and playback rate', () => {
  const html = compositionHtml(kit(), files);
  assert.match(html, /data-composition-id="main" data-start="0" data-duration="9.5" data-width="1080" data-height="1920"/);
  assert.match(html, /src="assets\/clip-1.mp4" data-start="0" data-duration="5.5" data-playback-rate="0.75"/);
  assert.match(html, /src="assets\/clip-2.mp4" data-start="5.5" data-duration="4" data-playback-rate="1"/);
  // A held shot pushes in further than the others.
  assert.match(html, /tl.fromTo\('#s1 .inner', \{ scale: 1, xPercent: 0 \}, \{ scale: 1.1,/);
  assert.match(html, /<audio id="voice1" src="assets\/voice-1.wav" data-start="0" data-duration="5.3"/);
  assert.match(html, /<audio id="music"[^>]*"target":"volume"/);
});

test('captions pop in by group and light each word as it is heard', () => {
  const html = compositionHtml(kit(), files);
  assert.match(html, /<div class="cap clip" id="c1" data-start="0.06" data-duration="1.2"/);
  assert.match(html, /<span class="w" id="c1w0">your<\/span> <span class="w" id="c1w1">new<\/span>/);
  assert.match(html, /tl.fromTo\('#c1w1', \{ color: '#ffffff', scale: 1 \}, \{ color: '#FFC83D'[^)]*\}, 0.4\);/);
  // Portrait captions stay inside the area short-video apps leave clear.
  assert.match(html, /\.cap \{ position: absolute; left: 120px; width: 660px; bottom: 701px;/);
});

test('escapes text and joins Chinese words without spaces', () => {
  const html = compositionHtml(
    kit({
      captions: [
        {
          start: 0,
          end: 1,
          words: [
            { text: '你', start: 0, end: 0.3 },
            { text: '好<b>', start: 0.3, end: 0.6 },
          ],
        },
      ],
    }),
    files
  );
  assert.match(html, /<title>Mug &lt;launch&gt;<\/title>/);
  assert.match(html, /c1w0">你<\/span><span class="w" id="c1w1">好&lt;b&gt;<\/span>/);
});

test('film edit writes a HyperFrames project with the pieces', async () => {
  const api = new Api('https://makemidas.test');
  api.fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'files.test') {
      const type = url.pathname.endsWith('.mp3')
        ? 'audio/mpeg'
        : url.pathname.endsWith('.wav')
          ? 'audio/wav'
          : 'video/mp4';
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': type } });
    }
    assert.equal(url.pathname, `/api/v1/films/${ID}/edit-kit`);
    return Response.json(kit());
  }) as typeof fetch;
  const out = await mkdtemp(join(tmpdir(), 'mm-edit-'));
  const write = process.stdout.write;
  let printed = '';
  process.stdout.write = ((chunk: string) => {
    printed += chunk;
    return true;
  }) as typeof process.stdout.write;
  try {
    await filmEdit(api, { json: true }, ID, { out, force: false });
  } finally {
    process.stdout.write = write;
  }
  const dir = join(out, 'film-11111111-edit');
  const result = JSON.parse(printed);
  assert.equal(result.dir, dir);
  for (const file of [
    'index.html',
    'kit.json',
    'package.json',
    'hyperframes.json',
    'README.md',
    'assets/clip-1.mp4',
    'assets/clip-2.mp4',
    'assets/voice-1.wav',
    'assets/music.mp3',
    'assets/fonts/inter-latin-900-normal.woff2',
    'assets/fonts/OFL.txt',
  ]) {
    await stat(join(dir, file));
  }
  const local = JSON.parse(await readFile(join(dir, 'kit.json'), 'utf8'));
  assert.equal(local.clips[0].file, 'assets/clip-1.mp4');
  assert.equal(local.clips[0].url, undefined);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.render, new RegExp(`hyperframes@${HYPERFRAMES_VERSION} render`));
});
