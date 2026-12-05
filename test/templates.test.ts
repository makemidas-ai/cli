import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  editInput,
  filmSettings,
  parse,
  renderOptions,
  templateValues,
} from '../src/args.ts';
import { CliError, EXIT } from '../src/errors.ts';

const FILE_ID = '11111111-2222-4333-8444-555555555555';
const GEN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ASSET_ID = '99999999-8888-4777-8666-555555555555';

const usage = (e: unknown) => e instanceof CliError && e.exitCode === EXIT.USAGE;

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'makemidas-'));
}

// ---------------------------------------------------------------------------
// Request bodies from the command line
// ---------------------------------------------------------------------------

test('--set values: text, image references and local files', () => {
  const { values, files } = templateValues([
    'quote=Make it: simple.',
    'photo=asset:abc',
    'still=generation:gen1/2',
    'backdrop=background:paper',
    'logo=brand-image:img1',
    'author=',
    'portrait=./me.JPG',
  ]);
  assert.deepEqual(values, {
    quote: 'Make it: simple.',
    photo: { assetId: 'abc' },
    still: { generationId: 'gen1', index: 1 },
    backdrop: { backgroundId: 'paper' },
    logo: { brandImageId: 'img1' },
    author: null,
  });
  assert.deepEqual(files, { portrait: './me.JPG' });
  assert.throws(() => templateValues(['nofield']), usage);
  assert.throws(() => templateValues(['x=generation:g/9']), usage);
});

test('render options: sizes, formats and video settings', () => {
  assert.deepEqual(renderOptions(parse(['--size', 'og', '--format', 'webp', '--scale', '2']).values), {
    size: 'og',
    format: 'webp',
    scale: 2,
  });
  assert.deepEqual(
    renderOptions(
      parse(['--video', '--seconds', '6', '--format', 'mov', '--width', '1280', '--height', '720']).values
    ),
    { width: 1280, height: 720, seconds: 6, format: 'mov' }
  );
  assert.throws(() => renderOptions(parse(['--size', 'huge']).values), usage);
  assert.throws(() => renderOptions(parse(['--width', '800']).values), /together/);
  assert.throws(() => renderOptions(parse(['--seconds', '5']).values), /--video/);
  assert.throws(() => renderOptions(parse(['--video', '--format', 'png']).values), usage);
  assert.throws(() => renderOptions(parse(['--video', '--seconds', '30']).values), usage);
});

test('a talking avatar is an edit with its size, direction or character', () => {
  assert.deepEqual(
    editInput(
      'talking-avatar',
      parse(['-r', '720P', '--direction', ' smiles, nods ', '-m', 'kie/infinitetalk']).values
    ),
    {
      kind: 'edit',
      task: 'talking-avatar',
      model: 'kie/infinitetalk',
      resolution: '720p',
      prompt: 'smiles, nods',
    }
  );
  assert.deepEqual(editInput('talking-avatar', parse(['--character', 'c1']).values), {
    kind: 'edit',
    task: 'talking-avatar',
    characterId: 'c1',
  });
  assert.throws(() => editInput('talking-avatar', parse(['-r', '1080p']).values), usage);
  assert.throws(() => editInput('talking-avatar', parse(['--ref', 'x.png']).values), usage);
  assert.throws(() => editInput('remove-background', parse(['--direction', 'x']).values), usage);
});

test('film settings: social style, subtitles, cards, cast and avatar model', () => {
  assert.deepEqual(
    filmSettings(
      parse([
        '--style',
        'social',
        '--subtitles',
        'off',
        '--title-card',
        'on',
        '--end-card',
        'Cold Brew Co.',
        '--lower-thirds',
        'on',
        '--characters',
        'a, b',
        '--avatar-model',
        'kie/infinitetalk',
      ]).values
    ),
    {
      style: 'social',
      subtitles: false,
      titleCard: {},
      endCard: { title: 'Cold Brew Co.' },
      lowerThirds: true,
      characterIds: ['a', 'b'],
      avatarModel: 'kie/infinitetalk',
    }
  );
  assert.deepEqual(filmSettings(parse(['--title-card', 'off', '--characters', 'none']).values), {
    titleCard: null,
    characterIds: [],
  });
  assert.throws(() => filmSettings(parse(['--style', 'anime']).values), usage);
  assert.throws(() => filmSettings(parse(['--subtitles', 'maybe']).values), usage);
});

// ---------------------------------------------------------------------------
// The command line, against a local mock server
// ---------------------------------------------------------------------------

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

interface Seen {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

type Reply =
  | { status: number; json: unknown }
  | { status: number; bytes: string | Uint8Array; type: string };

async function withServer(
  handler: (req: Seen, baseUrl: string) => Reply,
  fn: (baseUrl: string, seen: Seen[]) => Promise<void>
) {
  const seen: Seen[] = [];
  let baseUrl = '';
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const entry: Seen = {
      method: req.method ?? 'GET',
      path: req.url ?? '',
      headers: req.headers,
      body: Buffer.concat(chunks),
    };
    seen.push(entry);
    const reply = handler(entry, baseUrl);
    if ('json' in reply) {
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.json));
    } else {
      res.writeHead(reply.status, { 'Content-Type': reply.type });
      res.end(reply.bytes);
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl, seen);
  } finally {
    server.close();
  }
}

function run(args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { env: { ...process.env, MAKEMIDAS_API_KEY: 'mm_test' } },
      (error, stdout, stderr) =>
        done({ code: error ? Number(error.code) : 0, stdout, stderr })
    );
  });
}

const json = (status: number, body: unknown): Reply => ({ status, json: body });
const body = (seen: Seen) => JSON.parse(seen.body.toString('utf8'));

function generation(kind: string, status: string, outputs: unknown[] = []) {
  return {
    id: GEN_ID,
    kind,
    model: 'template/render',
    prompt: '',
    params: {},
    count: 1,
    credits: 0,
    status,
    watermarked: false,
    outputs,
    createdAt: '2026-12-03T00:00:00Z',
    webUrl: 'https://makemidas.test/g',
  };
}

const QUOTA = { freePerDay: 10, usedToday: 1, freeLeft: 9, creditsPerImage: 1 };

test('`makemidas render` fills a template, uploads a local photo and saves the PNG', async () => {
  const dir = await tempDir();
  const photo = join(dir, 'me.png');
  await writeFile(photo, new Uint8Array([137, 80, 78, 71]));
  await withServer(
    (req, baseUrl) => {
      if (req.path === '/api/v1/assets') {
        return json(201, {
          asset: { id: ASSET_ID, kind: 'image', name: 'me.png', size: 4, tags: [] },
          deduped: false,
          usage: { tier: 'free', bytes: 4 },
        });
      }
      if (req.path === '/api/v1/renders') {
        return json(201, {
          generation: generation('image', 'done', [
            { status: 'done', url: `${baseUrl}/files/card.png` },
          ]),
          credits: 0,
          quota: QUOTA,
        });
      }
      return { status: 200, bytes: 'PNG', type: 'image/png' };
    },
    async (baseUrl, seen) => {
      const result = await run([
        'render',
        'quote-card',
        '--set',
        'quote=Make it simple.',
        '--set',
        `photo=${photo}`,
        '--size',
        'portrait',
        '--brand',
        'none',
        '-o',
        dir,
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.match(String(seen[0].headers['content-type']), /^multipart\/form-data/);
      assert.deepEqual(body(seen[1]), {
        templateId: 'quote-card',
        values: { quote: 'Make it simple.', photo: { assetId: ASSET_ID } },
        brandId: null,
        size: 'portrait',
      });
      const file = join(dir, 'makemidas-aaaaaaaa-1.png');
      assert.equal(result.stdout, `${file}\n`);
      assert.equal(await readFile(file, 'utf8'), 'PNG');
    }
  );
});

test('`makemidas html --video` sends the page and CSS, waits and saves the MP4', async () => {
  const dir = await tempDir();
  const page = join(dir, 'intro.html');
  const css = join(dir, 'intro.css');
  await writeFile(page, '<h1>Hello</h1>');
  await writeFile(css, 'h1{animation:in 1s}');
  await withServer(
    (req, baseUrl) => {
      if (req.path === '/api/v1/video-renders') {
        return json(202, { generation: generation('video', 'running'), credits: 2 });
      }
      if (req.path.startsWith('/api/v1/generations/')) {
        return json(
          200,
          generation('video', 'done', [{ status: 'done', url: `${baseUrl}/files/intro.mp4` }])
        );
      }
      return { status: 200, bytes: 'MP4', type: 'video/mp4' };
    },
    async (baseUrl, seen) => {
      const result = await run([
        'html',
        page,
        '--css',
        css,
        '--video',
        '--seconds',
        '6',
        '--size',
        'landscape',
        '-o',
        dir,
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.deepEqual(body(seen[0]), {
        html: '<h1>Hello</h1>',
        css: 'h1{animation:in 1s}',
        size: 'landscape',
        seconds: 6,
      });
      assert.equal(seen[1].path, `/api/v1/generations/${GEN_ID}?wait=40`);
      assert.equal(result.stdout, `${join(dir, 'makemidas-aaaaaaaa-1.mp4')}\n`);
    }
  );
});

test('`makemidas html` refuses template options', async () => {
  const result = await run(['html', 'page.html', '--set', 'a=b', '--base-url', 'http://127.0.0.1:9']);
  assert.equal(result.code, EXIT.USAGE);
  assert.match(result.stderr, /--set and --brand are for templates/);
});

test('`makemidas template save` sends the page, fields and canvas', async () => {
  const dir = await tempDir();
  const page = join(dir, 'card.html');
  const fields = join(dir, 'fields.json');
  await writeFile(page, '<h1 data-var-text="title">Hi</h1>');
  const list = [{ id: 'title', type: 'text', label: 'Title', default: 'Hi', maxLength: 60 }];
  await writeFile(fields, JSON.stringify({ fields: list }));
  await withServer(
    () =>
      json(201, {
        id: FILE_ID,
        name: 'Launch',
        description: '',
        category: 'custom',
        sizes: [],
        transparent: false,
        video: null,
        fields: [{ id: 'title', type: 'text', label: 'Title' }],
        saved: true,
      }),
    async (baseUrl, seen) => {
      const result = await run([
        'template',
        'save',
        page,
        '--name',
        'Launch',
        '--fields',
        fields,
        '--width',
        '1200',
        '--height',
        '630',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(seen[0].method, 'POST');
      assert.equal(seen[0].path, '/api/v1/templates');
      assert.deepEqual(body(seen[0]), {
        name: 'Launch',
        width: 1200,
        height: 630,
        html: '<h1 data-var-text="title">Hi</h1>',
        fields: list,
      });
      assert.match(result.stdout, new RegExp(`makemidas render ${FILE_ID} --set title=`));
    }
  );
});

test('`makemidas template delete` needs --yes off a terminal', async () => {
  const result = await run(['template', 'delete', FILE_ID, '--base-url', 'http://127.0.0.1:9']);
  assert.equal(result.code, EXIT.USAGE);
  assert.match(result.stderr, /--yes/);
});

test('`makemidas avatar` uploads the portrait and the voice track, then lip-syncs', async () => {
  const dir = await tempDir();
  const face = join(dir, 'face.png');
  const voice = join(dir, 'line.mp3');
  await writeFile(face, new Uint8Array([137, 80, 78, 71]));
  await writeFile(voice, 'ID3voice');
  await withServer(
    (req, baseUrl) => {
      if (req.path === '/api/v1/uploads') return json(201, { id: 'ref-1' });
      if (req.path === '/api/v1/voice-uploads') {
        return json(201, { fileId: FILE_ID, durationSeconds: 4.2, credits: 21 });
      }
      if (req.path === '/api/v1/generations') {
        return json(
          201,
          generation('edit', 'done', [{ status: 'done', url: `${baseUrl}/files/talk.mp4` }])
        );
      }
      return { status: 200, bytes: 'MP4', type: 'video/mp4' };
    },
    async (baseUrl, seen) => {
      const result = await run([
        'avatar',
        face,
        voice,
        '-r',
        '480p',
        '--direction',
        'smiles',
        '-o',
        dir,
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(seen[1].path, '/api/v1/voice-uploads');
      assert.equal(seen[1].headers['content-type'], 'audio/mpeg');
      assert.deepEqual(body(seen[2]), {
        kind: 'edit',
        task: 'talking-avatar',
        resolution: '480p',
        prompt: 'smiles',
        referenceIds: ['ref-1'],
        fileId: FILE_ID,
      });
      assert.equal(result.stdout, `${join(dir, 'makemidas-aaaaaaaa-1.mp4')}\n`);
    }
  );
});

test('`makemidas avatar --character` takes only the voice track', async () => {
  await withServer(
    (req) => {
      if (req.path === '/api/v1/voice-uploads') {
        return json(201, { fileId: FILE_ID, durationSeconds: 3, credits: 15 });
      }
      return json(201, generation('edit', 'running'));
    },
    async (baseUrl, seen) => {
      const result = await run([
        'avatar',
        'https://example.test/line.mp3',
        '--character',
        'char-1',
        '--no-wait',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, EXIT.NOT_READY, result.stderr);
      assert.deepEqual(body(seen[0]), { url: 'https://example.test/line.mp3' });
      assert.deepEqual(body(seen[1]), {
        kind: 'edit',
        task: 'talking-avatar',
        characterId: 'char-1',
        fileId: FILE_ID,
      });
    }
  );
  const wrong = await run(['avatar', 'face.png', '--base-url', 'http://127.0.0.1:9']);
  assert.equal(wrong.code, EXIT.USAGE);
});

test('`makemidas assets upload` keeps a file and tags it', async () => {
  const dir = await tempDir();
  const logo = join(dir, 'logo.png');
  await writeFile(logo, new Uint8Array([137, 80, 78, 71]));
  const asset = { id: ASSET_ID, kind: 'image', name: 'logo.png', size: 4, tags: [] };
  await withServer(
    (req) =>
      req.method === 'PATCH'
        ? json(200, { asset: { ...asset, tags: ['brand'] } })
        : json(201, { asset, deduped: false, usage: { tier: 'free', bytes: 4 } }),
    async (baseUrl, seen) => {
      const result = await run([
        'assets',
        'upload',
        logo,
        '--tag',
        'brand',
        '--json',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(seen[0].path, '/api/v1/assets');
      assert.equal(seen[1].path, `/api/v1/assets/${ASSET_ID}`);
      assert.deepEqual(body(seen[1]), { tags: ['brand'] });
      const kept = JSON.parse(result.stdout).assets[0];
      assert.equal(kept.id, ASSET_ID);
      assert.deepEqual(kept.tags, ['brand']);
      assert.equal(kept.deduped, false);
    }
  );
});
