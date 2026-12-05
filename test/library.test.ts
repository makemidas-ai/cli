import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * Picking models by the job, prompt examples, and saving characters, run
 * through the command line against a local mock server.
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const GEN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CHAR_ID = 'cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee';

interface Seen {
  method: string;
  path: string;
  type: string;
  body: Buffer;
}

async function withServer(
  reply: (req: Seen) => { status: number; json: unknown },
  fn: (baseUrl: string, seen: Seen[]) => Promise<void>
) {
  const seen: Seen[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const entry: Seen = {
      method: req.method ?? 'GET',
      path: req.url ?? '',
      type: String(req.headers['content-type'] ?? ''),
      body: Buffer.concat(chunks),
    };
    seen.push(entry);
    const { status, json } = reply(entry);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`, seen);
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

const character = {
  id: CHAR_ID,
  name: 'Mia',
  description: 'red scarf',
  imageCount: 1,
};

test('`makemidas models --for` asks for models by the job', async () => {
  await withServer(
    () => ({
      status: 200,
      json: {
        models: [
          {
            kind: 'image',
            id: 'google/gemini-3-pro-image',
            label: 'Nano Banana Pro',
            tier: 'paid',
            aspectRatios: ['1:1'],
            maxReferences: 10,
            credits: [{ resolution: '1K', credits: 30 }],
            uses: ['final', 'edit', 'text', 'references'],
          },
        ],
      },
    }),
    async (baseUrl, seen) => {
      const result = await run(['models', 'image', '--for', 'text', '--base-url', baseUrl]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(seen[0].path, '/api/v1/models?kind=image&use=text');
      assert.match(result.stdout, /\[final, edit, text, references\]/);
    }
  );
  const bad = await run(['models', '--for', 'cheap']);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /--for must be draft, final/);
});

test('`makemidas examples` searches real results', async () => {
  await withServer(
    () => ({
      status: 200,
      json: {
        examples: [
          {
            id: 'autumnFox',
            kind: 'image',
            model: 'black-forest-labs/flux-3-image-klein',
            modelLabel: 'Flux 3 Klein',
            prompt: 'vintage 35mm film photo of a red fox',
            url: 'https://makemidas.test/showcase/fox.webp',
          },
        ],
      },
    }),
    async (baseUrl, seen) => {
      const result = await run([
        'examples',
        'red',
        'fox',
        '--kind',
        'image',
        '--limit',
        '5',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(
        seen[0].path,
        '/api/v1/examples?query=red+fox&kind=image&limit=5'
      );
      assert.match(result.stdout, /autumnFox {2}image {2}black-forest-labs/);
      assert.match(result.stdout, /https:\/\/makemidas\.test\/showcase\/fox\.webp/);
    }
  );
});

test('`makemidas characters create` uploads a local image with its name', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'makemidas-'));
  const file = join(dir, 'mia.png');
  await writeFile(file, new Uint8Array([137, 80, 78, 71]));
  await withServer(
    () => ({ status: 201, json: { character } }),
    async (baseUrl, seen) => {
      const result = await run([
        'characters',
        'create',
        'Mia',
        file,
        '--description',
        'red scarf',
        '--json',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(seen[0].method, 'POST');
      assert.equal(seen[0].path, '/api/v1/characters');
      assert.match(seen[0].type, /^multipart\/form-data/);
      const text = seen[0].body.toString('latin1');
      assert.match(text, /name="name"\r\n\r\nMia\r\n/);
      assert.match(text, /name="description"\r\n\r\nred scarf\r\n/);
      assert.match(text, /name="file"; filename="mia.png"\r\nContent-Type: image\/png/);
      assert.equal(JSON.parse(result.stdout).character.id, CHAR_ID);
    }
  );
});

test('`--from` saves a generated image; `characters add` adds one', async () => {
  await withServer(
    () => ({ status: 200, json: { character: { ...character, imageCount: 2 } } }),
    async (baseUrl, seen) => {
      const created = await run([
        'characters',
        'create',
        'Mia',
        '--from',
        GEN_ID,
        '--image',
        '2',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(created.code, 0, created.stderr);
      assert.deepEqual(JSON.parse(seen[0].body.toString('utf8')), {
        name: 'Mia',
        generationId: GEN_ID,
        index: 1,
      });
      assert.match(created.stdout, /Mia \(2 images\)/);

      const added = await run([
        'characters',
        'add',
        CHAR_ID,
        '--from',
        GEN_ID,
        '--base-url',
        baseUrl,
      ]);
      assert.equal(added.code, 0, added.stderr);
      assert.equal(seen[1].path, `/api/v1/characters/${CHAR_ID}/images`);
      assert.deepEqual(JSON.parse(seen[1].body.toString('utf8')), {
        generationId: GEN_ID,
        index: 0,
      });
    }
  );
});

test('character commands check their input before sending', async () => {
  const cases: [string[], RegExp][] = [
    [['characters', 'create'], /Give a name and one image/],
    [['characters', 'create', 'Mia'], /Give an image file or --from/],
    [['characters', 'create', 'Mia', 'a.png', '--from', GEN_ID], /not both/],
    [['characters', 'create', 'Mia', 'a.png', '--image', '2'], /--image goes with --from/],
    [['characters', 'create', 'Mia', 'notes.txt'], /JPG, PNG or WebP/],
    [['characters', 'rename'], /characters create/],
  ];
  for (const [args, message] of cases) {
    const result = await run([...args, '--base-url', 'http://127.0.0.1:9']);
    assert.equal(result.code, 2, args.join(' '));
    assert.match(result.stderr, message);
  }
});
