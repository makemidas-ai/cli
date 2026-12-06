import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { captionBox, captionFit, captionsHtml, overlayArgs, pageSize } from '../src/captions.ts';
import { cutFilter, planCut, wordList } from '../src/cut.ts';
import { parseRate } from '../src/media.ts';
import {
  CUT_PAD,
  captionGroups,
  cutTranscript,
  isFiller,
  joinText,
  keepIntervals,
  mapTime,
  parseWordRanges,
  timedWords,
  type Word,
  widenShortWords,
  wordsOf,
} from '../src/words.ts';

const w = (text: string, start: number, end: number): Word => ({ text, start, end });

// "So um today we talk." with a long pause, then "Thanks!"
const WORDS: Word[] = [
  w('So', 0.5, 0.8),
  w('um,', 1.0, 1.3),
  w('today', 1.6, 2.0),
  w('we', 2.1, 2.3),
  w('talk.', 2.4, 2.9),
  w('Thanks!', 5.0, 5.6),
];

test('timedWords uses the words, or times segment words by syllable', () => {
  const exact = timedWords({
    text: 'Hi there',
    durationSeconds: 3,
    segments: [{ start: 0, end: 2, text: 'Hi there' }],
    words: [
      { word: ' Hi', start: 0.2, end: 0.5 },
      { word: 'there', start: 0.6, end: 1.1 },
    ],
  });
  assert.equal(exact.estimated, false);
  assert.deepEqual(exact.words[0], { text: 'Hi', start: 0.2, end: 0.5 });

  const guessed = timedWords({
    text: '',
    durationSeconds: 4,
    segments: [
      { start: 1, end: 2, text: 'Hello beautiful world.' },
      { start: 2, end: 3, text: '你好世界' },
    ],
  });
  assert.equal(guessed.estimated, true);
  assert.deepEqual(
    guessed.words.map((x) => x.text),
    ['Hello', 'beautiful', 'world.', '你', '好', '世', '界']
  );
  assert.equal(guessed.words[0].start, 1);
  assert.equal(guessed.words[2].end, 2);
  // "beautiful" (3 syllables) takes longer than "world" (1).
  const span = (x: Word) => x.end - x.start;
  assert.ok(span(guessed.words[1]) > span(guessed.words[2]));
});

test('timedWords joins a hyphenated piece to the word before it', () => {
  const { words } = timedWords({
    text: 'Game-changer - really.',
    durationSeconds: 6,
    segments: [{ start: 4.5, end: 5.9, text: 'Game-changer - really.' }],
    words: [
      { word: 'game', start: 4.54, end: 5 },
      { word: '-changer.', start: 5, end: 5.44 },
      { word: '-', start: 5.5, end: 5.65 },
      { word: 'really.', start: 5.65, end: 5.9 },
    ],
  });
  assert.deepEqual(words, [
    { text: 'game-changer.', start: 4.54, end: 5.44 },
    { text: '-', start: 5.5, end: 5.65 },
    { text: 'really.', start: 5.65, end: 5.9 },
  ]);
});

test('wordsOf keeps punctuation with its word and splits CJK by character', () => {
  assert.deepEqual(wordsOf('Hi , there!'), ['Hi,', 'there!']);
  assert.deepEqual(wordsOf('我用 MakeMidas 做视频。'), ['我', '用', 'MakeMidas', '做', '视', '频。']);
  assert.equal(joinText([{ text: '你' }, { text: '好' }, { text: 'AI' }]), '你好 AI');
});

test('captions break at sentence marks, pauses and the word limit', () => {
  const groups = captionGroups(WORDS, { maxWords: 3, maxEms: 20 });
  assert.deepEqual(
    groups.map((g) => joinText(g.words)),
    ['So um,', 'today we talk.', 'Thanks!']
  );
  // Each stays until the next starts, or a moment after its last word.
  assert.equal(groups[0].end, 1.6);
  assert.equal(groups[1].end, 3.5);
  assert.equal(groups[2].end, 6.2);
  const tight = captionGroups(WORDS.slice(2, 5), { maxWords: 2, maxEms: 20 });
  assert.deepEqual(tight.map((g) => g.words.length), [2, 1]);
  // Chinese: characters count less than words, up to the width.
  const zh = [...'今天我们用这个做视频'].map((c, i) => w(c, i * 0.2, i * 0.2 + 0.2));
  assert.deepEqual(
    captionGroups(zh, { maxWords: 3, maxEms: 8 }).map((g) => g.words.length),
    [7, 3]
  );
});

test('word numbers, ranges and fillers', () => {
  assert.deepEqual(parseWordRanges('2, 4-5', 6), [1, 3, 4]);
  assert.throws(() => parseWordRanges('0', 6), /from 1 to 6/);
  assert.throws(() => parseWordRanges('5-3', 6));
  assert.throws(() => parseWordRanges('7', 6));
  assert.ok(isFiller('Um,') && isFiller('嗯') && isFiller('uh...'));
  assert.ok(!isFiller('umbrella') && !isFiller('a'));
});

test('removing a filler keeps the pauses around it', () => {
  const keep = keepIntervals(WORDS, new Set([1]), 7);
  assert.deepEqual(keep, [
    { start: 0, end: 1 },
    { start: 1.3, end: 7 },
  ]);
});

test('--gaps shortens every pause, the edges too', () => {
  const keep = keepIntervals(WORDS, new Set(), 7, 0.4);
  // 0.5s lead → 0.2; the 2.1s pause after "talk." → 0.2 + 0.2.
  assert.equal(keep[0].start, 0.3);
  const total = keep.reduce((sum, p) => sum + p.end - p.start, 0);
  assert.ok(total < 7 - 2.5, `kept ${total}s`);
  assert.equal(keep.at(-1)?.end, 5.8);
  // No pause in the cut is longer than 0.4s.
  const cut = cutTranscript(WORDS, new Set(), keep);
  for (let i = 1; i < cut.words!.length; i++) {
    assert.ok(cut.words![i].start - cut.words![i - 1].end <= 0.4 + 1e-6);
  }
});

test('removing the first or last words drops the sound around them', () => {
  const keep = keepIntervals(WORDS, new Set([0, 5]), 7);
  assert.equal(keep[0].start, 0.8);
  assert.equal(keep.at(-1)?.end, 5);
});

test('the cut transcript has the kept words at their new times', () => {
  const removed = new Set([1, 5]);
  const keep = keepIntervals(WORDS, removed, 7, 0.4);
  const t = cutTranscript(WORDS, removed, keep, 'en');
  assert.equal(t.text, 'So today we talk.');
  assert.equal(t.language, 'en');
  assert.deepEqual(t.segments.map((s) => s.text), ['So today we talk.']);
  assert.equal(t.words![0].start, 0.2);
  for (const word of t.words!) assert.ok(word.end <= t.durationSeconds);
  assert.equal(mapTime(1.1, keep), null);
  assert.equal(mapTime(10, keep), null);
});

test('planCut joins --remove and --fillers, and every pad stays in bounds', () => {
  const plan = planCut(WORDS, 7, { remove: '6', fillers: true });
  assert.deepEqual(plan.removed, [1, 5]);
  assert.ok(plan.cutSeconds < plan.seconds);
  for (const p of plan.keep) assert.ok(p.start >= 0 && p.end <= 7 && p.end > p.start);
  assert.ok(CUT_PAD < 0.2);
  assert.match(wordList(WORDS), /^ {4}1 {2}0:00\.50 {2}So\n/);
});

test('the cut filter trims and joins the picture and the sound', () => {
  const keep = [
    { start: 0, end: 1 },
    { start: 1.3, end: 2 },
  ];
  const both = cutFilter(keep, { seconds: 2, video: { width: 2, height: 2, fps: 30 }, audio: true });
  assert.match(both, /\[0:v\]trim=start=0:end=1,setpts=PTS-STARTPTS\[v0\]/);
  assert.match(both, /\[0:a\]atrim=start=1\.3:end=2,asetpts=PTS-STARTPTS,afade/);
  assert.match(both, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[v\]\[a\]$/);
  const sound = cutFilter(keep, { seconds: 2, video: null, audio: true });
  assert.doesNotMatch(sound, /0:v/);
  assert.match(sound, /concat=n=2:v=0:a=1\[a\]$/);
});

test('the captions page: transparent, one block per caption, words lit in turn', () => {
  const groups = captionGroups(WORDS, { maxWords: 3, maxEms: 20 });
  const html = captionsHtml(groups, { width: 1080, height: 1920 }, 7);
  assert.match(html, /background: transparent/);
  assert.match(html, /data-duration="7"/);
  assert.equal(html.match(/class="cap clip"/g)?.length, 3);
  assert.match(html, /<span class="w" id="c2w0">today<\/span> <span class="w" id="c2w1">we<\/span>/);
  assert.match(html, /tl\.fromTo\('#c2w0'.*?, 1\.6\);/);
  const zh = captionsHtml(
    captionGroups([w('你', 0, 0.2), w('好', 0.2, 0.4)], { maxWords: 3, maxEms: 8 }),
    { width: 1920, height: 1080 },
    1
  );
  assert.match(zh, /<span class="w cjk" id="c1w0">你<\/span><span class="w cjk" id="c1w1">好<\/span>/);
  assert.doesNotMatch(captionsHtml([{ start: 0, end: 1, words: [w('<b>', 0, 1)] }], { width: 2, height: 2 }, 1), /<b>/);
});

test('sizes: big videos render captions at 1920 and scale; tall ones get fewer words', () => {
  assert.deepEqual(pageSize(3840, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(pageSize(720, 1280), { width: 720, height: 1280 });
  assert.equal(captionFit(1080, 1920).maxWords, 3);
  assert.equal(captionFit(1920, 1080).maxWords, 5);
  assert.equal(captionFit(1920, 1080, 2).maxWords, 2);
  assert.equal(parseRate('30000/1001'), 30);
  assert.equal(parseRate('0/0'), 30);
  const args = overlayArgs('in.mp4', 'c.mov', { width: 3840, height: 2160 }, 'out.mp4', false);
  assert.ok(args.includes('[1:v]scale=3840:2160[c];[0:v][c]overlay=0:0:eof_action=pass:format=auto,format=yuv420p[v]'));
  assert.ok(!args.includes('0:a:0'));
});

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
function run(args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    execFile(process.execPath, [CLI, ...args], (error, stdout, stderr) =>
      done({ code: error ? Number(error.code) : 0, stdout, stderr })
    );
  });
}

test('`cut --list` numbers the words; bad input is a usage error', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'makemidas-words-'));
  const t = join(dir, 't.json');
  await writeFile(
    t,
    JSON.stringify({
      text: 'So today',
      durationSeconds: 2,
      segments: [{ start: 0, end: 2, text: 'So today' }],
      words: [
        { word: 'So', start: 0.1, end: 0.4 },
        { word: 'today', start: 0.5, end: 1 },
      ],
    })
  );
  const listed = await run(['cut', 'talk.mp4', '--transcript', t, '--list', '--json']);
  assert.equal(listed.code, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout).words[1], { n: 2, text: 'today', start: 0.5, end: 1 });
  const nothing = await run(['cut', 'talk.mp4', '--transcript', t]);
  assert.equal(nothing.code, 2);
  assert.match(nothing.stderr, /Say what to cut/);
  const noTranscript = await run(['captions', 'talk.mp4']);
  assert.equal(noTranscript.code, 2);
  assert.match(noTranscript.stderr, /--format json/);
  const link = await run(['captions', 'https://x.test/a.mp4', '--transcript', t]);
  assert.equal(link.code, 2);
  assert.match(link.stderr, /download https:\/\/x\.test\/a\.mp4 first/);
  const notJson = await run(['cut', 'talk.mp4', '--transcript', CLI, '--list']);
  assert.equal(notJson.code, 2);
});

test('a word timed too short starts earlier, into the silence before it', () => {
  // From a real Nemotron transcript: "kept" 0.949-0.98 after a pause.
  const real = [w('mug', 0.474, 0.77), w('kept', 0.949, 0.98), w('my', 0.98, 1.423)];
  const widened = widenShortWords(real);
  assert.deepEqual(widened[1], { text: 'kept', start: 0.83, end: 0.98 });
  // Never into the word before; long words and back-to-back words stay.
  assert.deepEqual(widenShortWords([w('a', 0, 0.5), w('b', 0.5, 0.52)])[1], w('b', 0.5, 0.52));
  assert.deepEqual(widenShortWords([w('a', 0, 0.5), w('b', 0.55, 0.56)])[1], w('b', 0.5, 0.56));
  assert.equal(widened[2], real[2]);
  const t = timedWords({
    text: 'mug kept',
    durationSeconds: 2,
    segments: [{ start: 0, end: 1, text: 'mug kept' }],
    words: real.map((x) => ({ word: x.text, start: x.start, end: x.end })),
  });
  assert.equal(t.words[1].start, 0.83);
});

test('--position moves the captions: auto, bottom, middle or top', () => {
  assert.equal(captionBox(1080, 1920).place, 'bottom: 576px; align-items: flex-end;');
  assert.equal(captionBox(1080, 1920, 'bottom').place, 'bottom: 230px; align-items: flex-end;');
  assert.equal(captionBox(1080, 1920, 'top').place, 'top: 269px; align-items: flex-start;');
  assert.equal(captionBox(1920, 1080, 'middle').place, 'top: 0; bottom: 0; align-items: center;');
  assert.equal(captionBox(1920, 1080).place, 'bottom: 97px; align-items: flex-end;');
  const html = captionsHtml([], { width: 1080, height: 1920 }, 1, 'top');
  assert.match(html, /\.cap \{ position: absolute; left: 120px; width: 840px; top: 269px; align-items: flex-start;/);
});
