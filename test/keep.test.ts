import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * Keeping generated results in the asset library (`--keep`, `assets keep`),
 * run through the command line against a local mock server.
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const GEN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ASSET_ID = 'dddddddd-bbbb-4ccc-8ddd-eeeeeeeeeeee';

interface Seen {
  method: string;
  path: string;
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

const kept = (name: string) => ({
  asset: {
    id: ASSET_ID,
    kind: 'image',
    name,
    tags: ['hero'],
    contentType: 'image/png',
    size: 2048,
    width: 1024,
    height: 1024,
    durationSeconds: null,
    createdAt: '2026-12-05T00:00:00.000Z',
  },
  deduped: false,
  usage: { tier: 'free', bytes: 2048, maxBytes: 1, files: 1, maxFiles: 20 },
});

const finished = {
  id: GEN_ID,
  kind: 'image',
  model: 'm',
  status: 'done',
  credits: 7,
  outputs: [
    { status: 'done', url: 'https://makemidas.test/o/1' },
    { status: 'failed' },
    { status: 'done', url: 'https://makemidas.test/o/3' },
  ],
};

const bodyOf = (seen: Seen) => JSON.parse(seen.body.toString('utf8'));

test('`--keep --tag` keeps every finished result in the library', async () => {
  await withServer(
    (req) =>
      req.path === '/api/v1/assets'
        ? { status: 201, json: kept('a fox.png') }
        : { status: 200, json: finished },
    async (baseUrl, seen) => {
      const result = await run([
        'get',
        GEN_ID,
        '--no-download',
        '--keep',
        '--tag',
        'hero',
        '--json',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(result.code, 0, result.stderr);
      const keeps = seen.filter((s) => s.path === '/api/v1/assets');
      assert.deepEqual(keeps.map(bodyOf), [
        { generationId: GEN_ID, index: 0, tags: ['hero'] },
        { generationId: GEN_ID, index: 2, tags: ['hero'] },
      ]);
      const out = JSON.parse(result.stdout);
      assert.deepEqual(
        out.assets.map((a: { index: number; id: string }) => [a.index, a.id]),
        [
          [0, ASSET_ID],
          [2, ASSET_ID],
        ]
      );
    }
  );
});

test('a full library warns, and the paid result still succeeds', async () => {
  await withServer(
    (req) =>
      req.path === '/api/v1/assets'
        ? {
            status: 413,
            json: { error: { code: 'storage_full', message: 'Your library is full' } },
          }
        : { status: 200, json: finished },
    async (baseUrl, seen) => {
      const result = await run(['get', GEN_ID, '--no-download', '--keep', '--base-url', baseUrl]);
      assert.equal(result.code, 0, result.stderr);
      assert.match(result.stderr, /Not kept in the library: Your library is full/);
      // Stops at the first refusal for lack of room.
      assert.equal(seen.filter((s) => s.path === '/api/v1/assets').length, 1);
    }
  );
});

test('`assets keep` keeps one output, or every finished one', async () => {
  await withServer(
    (req) =>
      req.path === '/api/v1/assets'
        ? { status: 201, json: kept('hero shot') }
        : { status: 200, json: finished },
    async (baseUrl, seen) => {
      const one = await run([
        'assets',
        'keep',
        `${GEN_ID}/3`,
        '--name',
        'hero shot',
        '--base-url',
        baseUrl,
      ]);
      assert.equal(one.code, 0, one.stderr);
      assert.deepEqual(bodyOf(seen[0]), {
        generationId: GEN_ID,
        index: 2,
        name: 'hero shot',
      });
      assert.match(one.stdout, new RegExp(`${ASSET_ID} {2}image`));

      seen.length = 0;
      const all = await run(['assets', 'keep', `generation:${GEN_ID}`, '--base-url', baseUrl]);
      assert.equal(all.code, 0, all.stderr);
      assert.deepEqual(
        seen.map((s) => s.path),
        [`/api/v1/generations/${GEN_ID}`, '/api/v1/assets', '/api/v1/assets']
      );
    }
  );
});

test('refuses --name for several outputs, and --tag without --keep', async () => {
  const named = await run(['assets', 'keep', `${GEN_ID}/1`, `${GEN_ID}/2`, '--name', 'x']);
  assert.equal(named.code, 2, named.stderr);
  assert.match(named.stderr, /--name goes with one output/);
  const tagged = await run(['image', 'a fox', '--tag', 'hero']);
  assert.equal(tagged.code, 2);
  assert.match(tagged.stderr, /--tag goes with --keep/);
  const transcript = await run(['transcribe', 'talk.mp3', '--keep']);
  assert.equal(transcript.code, 2);
  assert.match(transcript.stderr, /transcripts stay/);
});
