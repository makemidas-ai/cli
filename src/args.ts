import { parseArgs } from 'node:util';
import type {
  AudioTask,
  EditTask,
  FilmCard,
  FilmSettings,
  GenerationInput,
  RenderInput,
  TemplateValue,
  TranscriptFormat,
} from './api.ts';
import { CliError, EXIT } from './errors.ts';

export const usageError = (message: string) =>
  new CliError(`${message}\nRun \`makemidas --help\` for usage.`, EXIT.USAGE, 'usage');

export function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: 'boolean', default: false },
        quiet: { type: 'boolean', default: false },
        'base-url': { type: 'string' },
        version: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        'no-browser': { type: 'boolean', default: false },
        model: { type: 'string', short: 'm' },
        aspect: { type: 'string', short: 'a' },
        resolution: { type: 'string', short: 'r' },
        count: { type: 'string', short: 'n' },
        style: { type: 'string' },
        enhance: { type: 'boolean', default: false },
        ref: { type: 'string', multiple: true, default: [] },
        duration: { type: 'string', short: 'd' },
        'frame-mode': { type: 'string' },
        audio: { type: 'boolean', default: false },
        'quoted-credits': { type: 'string' },
        'max-credits': { type: 'string' },
        out: { type: 'string', short: 'o', default: '.' },
        'no-download': { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
        wait: { type: 'boolean', default: false },
        'no-wait': { type: 'boolean', default: false },
        timeout: { type: 'string', default: '15' },
        limit: { type: 'string', default: '20' },
        before: { type: 'string' },
        kind: { type: 'string' },
        lyrics: { type: 'string' },
        title: { type: 'string' },
        instrumental: { type: 'boolean', default: false },
        loop: { type: 'boolean', default: false },
        bpm: { type: 'string' },
        voice: { type: 'string' },
        delivery: { type: 'string' },
        speed: { type: 'string' },
        stability: { type: 'string' },
        language: { type: 'string' },
        format: { type: 'string' },
        scale: { type: 'string' },
        models: { type: 'string' },
        generation: { type: 'string' },
        yes: { type: 'boolean', short: 'y', default: false },
        seconds: { type: 'string' },
        brief: { type: 'string' },
        'text-model': { type: 'string' },
        'video-model': { type: 'string' },
        'frame-model': { type: 'string' },
        'speech-model': { type: 'string' },
        'music-model': { type: 'string' },
        'music-prompt': { type: 'string' },
        transition: { type: 'string' },
        brand: { type: 'string' },
        'clip-audio': { type: 'boolean', default: false },
        'no-write': { type: 'boolean', default: false },
        file: { type: 'string' },
        pieces: { type: 'boolean', default: false },
        character: { type: 'string' },
        'brand-logo': { type: 'boolean', default: false },
        q: { type: 'string' },
        direction: { type: 'string' },
        set: { type: 'string', multiple: true, default: [] },
        size: { type: 'string' },
        width: { type: 'string' },
        height: { type: 'string' },
        css: { type: 'string' },
        transparent: { type: 'boolean', default: false },
        video: { type: 'boolean', default: false },
        matte: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        fields: { type: 'string' },
        tag: { type: 'string', multiple: true, default: [] },
        keep: { type: 'boolean', default: false },
        transcript: { type: 'string' },
        list: { type: 'boolean', default: false },
        remove: { type: 'string' },
        fillers: { type: 'boolean', default: false },
        gaps: { type: 'string' },
        'max-words': { type: 'string' },
        position: { type: 'string' },
        'no-render': { type: 'boolean', default: false },
        subtitles: { type: 'string' },
        'title-card': { type: 'string' },
        'end-card': { type: 'string' },
        'lower-thirds': { type: 'string' },
        characters: { type: 'string' },
        'avatar-model': { type: 'string' },
        for: { type: 'string' },
        from: { type: 'string' },
        image: { type: 'string' },
      },
    });
  } catch (error) {
    throw usageError((error as Error).message);
  }
}

export type Parsed = ReturnType<typeof parse>;

export function intOption(
  value: string | undefined,
  name: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw usageError(`--${name} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}

export function numberOption(
  value: string | undefined,
  name: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < min || n > max) {
    throw usageError(`--${name} must be a number from ${min} to ${max}.`);
  }
  return n;
}

type Values = Parsed['values'];

/** Options set on the command line, by name (booleans only when true). */
function given(v: Values, names: string[]): string[] {
  return names.filter((name) => {
    const value = (v as Record<string, unknown>)[name];
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== false;
  });
}

/** Refuse options that belong to another command. */
function refuse(v: Values, names: string[], command: string): void {
  const wrong = given(v, names);
  if (wrong.length) {
    throw usageError(
      `${wrong.map((name) => `--${name}`).join(', ')} ${wrong.length === 1 ? 'is' : 'are'} not for \`${command}\`.`
    );
  }
}

const VISUAL_OPTIONS = [
  'aspect',
  'resolution',
  'count',
  'style',
  'enhance',
  'ref',
  'frame-mode',
  'audio',
  'brand',
  'brand-logo',
  'character',
];
const MUSIC_OPTIONS = ['lyrics', 'title', 'instrumental'];
const SFX_OPTIONS = ['loop', 'bpm'];
const SPEECH_OPTIONS = ['voice', 'delivery', 'speed', 'stability', 'language'];

function quotedCredits(v: Values): number | undefined {
  return intOption(v['quoted-credits'], 'quoted-credits', 0, 1_000_000);
}

/** The generation request a `makemidas image|video` command line asks for. */
export function generationInput(
  kind: 'image' | 'video',
  prompt: string | undefined,
  v: Parsed['values']
): GenerationInput {
  if (!prompt?.trim()) {
    throw usageError(`Give a prompt: \`makemidas ${kind} "a fox in the snow"\`.`);
  }
  if (kind === 'image' && (v.duration || v.audio || v['frame-mode'])) {
    throw usageError('--duration, --audio and --frame-mode are for videos.');
  }
  refuse(
    v,
    [...MUSIC_OPTIONS, ...SFX_OPTIONS, ...SPEECH_OPTIONS, 'scale', 'format'],
    kind
  );
  const input: GenerationInput = {
    kind,
    prompt: prompt.trim(),
    ...(v.model ? { model: v.model } : {}),
    ...(v.aspect ? { aspectRatio: v.aspect } : {}),
    ...(v.resolution ? { resolution: v.resolution } : {}),
    ...(v.style ? { style: v.style } : {}),
    ...(v.enhance ? { enhance: true } : {}),
    ...(v.brand ? { brandId: v.brand } : {}),
    ...(v.character ? { characterId: v.character } : {}),
  };
  if (v['brand-logo']) {
    if (kind !== 'image' || !v.brand) {
      throw usageError('--brand-logo goes with --brand on images.');
    }
    input.brandLogo = true;
  }
  const count = intOption(v.count, 'count', 1, 4);
  if (count) input.count = count;
  const quoted = quotedCredits(v);
  if (quoted !== undefined) input.quotedCredits = quoted;
  if (kind === 'video') {
    const duration = intOption(v.duration, 'duration', 1, 30);
    if (duration) input.duration = duration;
    if (v.audio) input.audio = true;
    if (v['frame-mode']) {
      if (!['none', 'first', 'first_last', 'reference'].includes(v['frame-mode'])) {
        throw usageError('--frame-mode must be none, first, first_last or reference.');
      }
      input.frameMode = v['frame-mode'];
    }
  }
  return input;
}

/** The `makemidas music|sfx|speech` command each audio task is run with. */
export const AUDIO_COMMANDS: Record<AudioTask, string> = {
  music: 'music',
  sfx: 'sfx',
  speech: 'speech',
};

/** A `makemidas music|sfx|speech` request: kind audio with its task. */
export function audioInput(
  task: AudioTask,
  prompt: string | undefined,
  v: Values
): GenerationInput {
  const command = AUDIO_COMMANDS[task];
  if (!prompt?.trim()) {
    throw usageError(
      task === 'speech'
        ? 'Give the text to speak: `makemidas speech "Welcome back."`.'
        : `Give a prompt: \`makemidas ${command} "${task === 'music' ? 'lo-fi beat for studying' : 'a door creaking open'}"\`.`
    );
  }
  const others: string[] = [...VISUAL_OPTIONS, 'scale', 'format'];
  if (task !== 'music') others.push(...MUSIC_OPTIONS);
  if (task !== 'sfx') others.push(...SFX_OPTIONS);
  if (task !== 'speech') others.push(...SPEECH_OPTIONS);
  // Only music models list track lengths; sound effects set their own.
  if (task !== 'music') others.push('duration');
  refuse(v, others, command);
  const input: GenerationInput = {
    kind: 'audio',
    task,
    // A voiceover reads the text as written; prompts are trimmed.
    prompt: task === 'speech' ? prompt : prompt.trim(),
    ...(v.model ? { model: v.model } : {}),
  };
  if (task === 'music') {
    if (v.lyrics !== undefined) input.lyrics = v.lyrics;
    if (v.title !== undefined) input.title = v.title;
    if (v.instrumental) input.instrumental = true;
    if (v.lyrics !== undefined && v.instrumental) {
      throw usageError('--lyrics and --instrumental do not go together.');
    }
  }
  if (task === 'music') {
    const seconds = intOption(v.duration, 'duration', 1, 240);
    if (seconds) input.durationSeconds = seconds;
  }
  if (task === 'sfx') {
    if (v.loop) input.loop = true;
    const bpm = intOption(v.bpm, 'bpm', 40, 240);
    if (bpm !== undefined) input.bpm = bpm;
  }
  if (task === 'speech') {
    if (v.delivery !== undefined && (v.speed !== undefined || v.stability !== undefined)) {
      throw usageError(
        '--delivery is for Gemini TTS models, --speed and --stability for ElevenLabs models; use one or the other.'
      );
    }
    if (v.voice) input.voice = v.voice;
    if (v.delivery !== undefined) input.delivery = v.delivery;
    const speed = numberOption(v.speed, 'speed', 0.7, 1.2);
    if (speed !== undefined) input.speed = speed;
    const stability = numberOption(v.stability, 'stability', 0, 1);
    if (stability !== undefined) input.stability = stability;
    if (v.language) input.language = v.language;
  }
  const quoted = quotedCredits(v);
  if (quoted !== undefined) input.quotedCredits = quoted;
  return input;
}

export const DEFAULT_TRANSCRIPTION_MODEL = 'openai/whisper-large-v2';
const TRANSCRIPT_FORMATS: TranscriptFormat[] = ['txt', 'srt', 'vtt', 'json'];

/** The one file or link a `transcribe`/`remove-bg`/`upscale…` command takes. */
export function sourceArg(rest: string[], command: string, what: string): string {
  if (rest.length !== 1 || !rest[0].trim()) {
    throw usageError(`Give one ${what}: \`makemidas ${command} <file-or-url>\`.`);
  }
  return rest[0];
}

/** `--position` for captions: auto (default), bottom, middle or top. */
export function captionPosition(
  value: string | undefined
): 'auto' | 'bottom' | 'middle' | 'top' {
  if (value === undefined) return 'auto';
  if (value === 'auto' || value === 'bottom' || value === 'middle' || value === 'top') {
    return value;
  }
  throw usageError('--position must be auto, bottom, middle or top.');
}

/** `--transcript` for captions and cut: the JSON transcribe saves. */
export function transcriptArg(value: string | undefined, command: string): string {
  if (!value) {
    throw usageError(
      `\`${command}\` needs the recording's transcript: \`makemidas transcribe <file> --format json\` (every word timed), then --transcript <file>.json.`
    );
  }
  return value;
}

/** A `makemidas transcribe` request, without the fileId the upload returns. */
export function transcriptionInput(v: Values): {
  input: GenerationInput;
  format: TranscriptFormat;
} {
  refuse(
    v,
    [
      ...VISUAL_OPTIONS,
      ...MUSIC_OPTIONS.filter((name) => name !== 'title'),
      ...SFX_OPTIONS,
      ...SPEECH_OPTIONS,
      'duration',
      'scale',
    ],
    'transcribe'
  );
  const format = (v.format ?? 'txt').toLowerCase() as TranscriptFormat;
  if (!TRANSCRIPT_FORMATS.includes(format)) {
    throw usageError('--format must be txt, srt, vtt or json.');
  }
  const input: GenerationInput = {
    kind: 'transcription',
    model: v.model ?? DEFAULT_TRANSCRIPTION_MODEL,
    ...(v.title !== undefined ? { title: v.title } : {}),
  };
  const quoted = quotedCredits(v);
  if (quoted !== undefined) input.quotedCredits = quoted;
  return { input, format };
}

/** The `makemidas …` command that runs each edit task. */
export const EDIT_COMMANDS: Record<EditTask, string> = {
  'remove-background': 'remove-bg',
  'upscale-image': 'upscale',
  'upscale-video': 'upscale-video',
  'talking-avatar': 'avatar',
  'separate-audio': 'separate',
  'dub-video': 'dub',
};

const VIDEO_UPSCALE_RESOLUTIONS = ['1080P', '2K', '4K'];
const AVATAR_RESOLUTIONS = ['480p', '720p'];

/** A `makemidas remove-bg|upscale|upscale-video|avatar|separate|dub` request (kind edit). */
export function editInput(task: EditTask, v: Values): GenerationInput {
  const command = EDIT_COMMANDS[task];
  const others = [
    ...VISUAL_OPTIONS.filter((name) => name !== 'resolution'),
    ...MUSIC_OPTIONS,
    ...SFX_OPTIONS,
    ...SPEECH_OPTIONS.filter(
      (name) => name !== 'language' || task !== 'dub-video'
    ),
    'duration',
    'format',
  ];
  if (task !== 'upscale-image') others.push('scale');
  if (task !== 'upscale-video' && task !== 'talking-avatar') {
    others.push('resolution');
  }
  if (task !== 'talking-avatar') others.push('direction');
  refuse(
    v,
    task === 'talking-avatar'
      ? others.filter((name) => name !== 'character')
      : others,
    command
  );
  const input: GenerationInput = {
    kind: 'edit',
    task,
    ...(v.model ? { model: v.model } : {}),
  };
  if (task === 'talking-avatar') {
    if (v.resolution !== undefined) {
      const resolution = v.resolution.toLowerCase();
      if (!AVATAR_RESOLUTIONS.includes(resolution)) {
        throw usageError('--resolution must be 480p or 720p.');
      }
      input.resolution = resolution;
    }
    if (v.direction !== undefined) {
      const direction = v.direction.trim();
      if (direction.length > 1000) {
        throw usageError('--direction is at most 1,000 characters.');
      }
      if (direction) input.prompt = direction;
    }
    if (v.character) input.characterId = v.character;
  }
  if (task === 'upscale-image' && v.scale !== undefined) {
    const scale = Number(v.scale.replace(/x$/i, ''));
    if (![1, 2, 4, 8].includes(scale)) {
      throw usageError('--scale must be 1, 2, 4 or 8.');
    }
    input.upscaleFactor = scale;
  }
  if (task === 'upscale-video' && v.resolution !== undefined) {
    const resolution = v.resolution.toUpperCase();
    if (!VIDEO_UPSCALE_RESOLUTIONS.includes(resolution)) {
      throw usageError('--resolution must be 1080P, 2K or 4K.');
    }
    input.resolution = resolution;
  }
  if (task === 'dub-video') {
    const language = v.language?.trim();
    if (!language) {
      throw usageError(
        'Give the language to dub into: `makemidas dub clip.mp4 --language es-MX` (`makemidas models bytedance/seed-audio-1.5-dub` lists them).'
      );
    }
    input.language = language;
  }
  const quoted = quotedCredits(v);
  if (quoted !== undefined) input.quotedCredits = quoted;
  return input;
}

/** `--models a,b[,c,d]` for `makemidas compare`. */
export function compareModels(value: string | undefined): string[] {
  const models = (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (models.length < 2 || models.length > 4) {
    throw usageError('Give 2 to 4 image models: `--models a,b[,c,d]`.');
  }
  if (new Set(models).size !== models.length) {
    throw usageError('--models must be different models.');
  }
  return models;
}

export function compareOptions(v: Values): void {
  refuse(
    v,
    [
      'model',
      'resolution',
      'count',
      'style',
      'enhance',
      'frame-mode',
      'audio',
      'duration',
      ...MUSIC_OPTIONS,
      ...SFX_OPTIONS,
      ...SPEECH_OPTIONS,
      'scale',
      'format',
    ],
    'compare'
  );
}

const FEEDBACK_KINDS = ['bug', 'quality', 'feature', 'praise', 'other'] as const;

export function feedbackKind(value: string | undefined): (typeof FEEDBACK_KINDS)[number] {
  const kind = value ?? 'other';
  if (!(FEEDBACK_KINDS as readonly string[]).includes(kind)) {
    throw usageError('--kind must be bug, quality, feature, praise or other.');
  }
  return kind as (typeof FEEDBACK_KINDS)[number];
}

// ---------------------------------------------------------------- films

const TRANSITIONS = ['cut', 'fade', 'crossfade'] as const;

/**
 * Film settings from the command line. `none` turns music or the brand off;
 * a voice of `default` uses the voiceover model's own.
 */
export function filmSettings(v: Values): Partial<FilmSettings> {
  const settings: Partial<FilmSettings> = {};
  if (v.aspect) settings.aspectRatio = v.aspect;
  if (v.resolution) settings.resolution = v.resolution;
  if (v['text-model']) settings.textModel = v['text-model'];
  if (v['video-model']) settings.videoModel = v['video-model'];
  if (v['frame-model']) settings.frameModel = v['frame-model'];
  if (v['speech-model']) settings.speechModel = v['speech-model'];
  if (v.voice) settings.voice = v.voice === 'default' ? null : v.voice;
  if (v['music-model']) {
    settings.musicModel = v['music-model'] === 'none' ? null : v['music-model'];
  }
  if (v['music-prompt']) settings.musicPrompt = v['music-prompt'];
  if (v.brand) settings.brandId = v.brand === 'none' ? null : v.brand;
  if (v['clip-audio']) settings.clipAudio = true;
  if (v.transition) {
    if (!(TRANSITIONS as readonly string[]).includes(v.transition)) {
      throw usageError(`--transition must be ${TRANSITIONS.join(', ')}.`);
    }
    settings.transition = v.transition as FilmSettings['transition'];
  }
  if (v.style) {
    if (v.style !== 'film' && v.style !== 'social') {
      throw usageError(
        '--style must be film or social (a short vertical video for TikTok, Reels or Shorts).'
      );
    }
    settings.style = v.style;
  }
  if (v.subtitles !== undefined) settings.subtitles = onOff(v.subtitles, 'subtitles');
  if (v['lower-thirds'] !== undefined) {
    settings.lowerThirds = onOff(v['lower-thirds'], 'lower-thirds');
  }
  if (v['title-card'] !== undefined) {
    settings.titleCard = filmCard(v['title-card']);
  }
  if (v['end-card'] !== undefined) settings.endCard = filmCard(v['end-card']);
  if (v.characters !== undefined) {
    settings.characterIds =
      v.characters === 'none'
        ? []
        : v.characters
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean);
    if (settings.characterIds.length > 4) {
      throw usageError('--characters takes up to 4 character ids.');
    }
  }
  if (v['avatar-model']) settings.avatarModel = v['avatar-model'];
  return settings;
}

function onOff(value: string, name: string): boolean {
  const lower = value.toLowerCase();
  if (lower === 'on' || lower === 'true' || lower === 'yes') return true;
  if (lower === 'off' || lower === 'false' || lower === 'no') return false;
  throw usageError(`--${name} must be on or off.`);
}

/** `--title-card on|off|"<title>"`: the default card, none, or one with that title. */
function filmCard(value: string): FilmCard | null {
  const lower = value.trim().toLowerCase();
  if (lower === 'off' || lower === 'none') return null;
  if (lower === 'on' || lower === 'yes') return {};
  if (value.trim().length > 80) {
    throw usageError('A card title is at most 80 characters.');
  }
  return { title: value.trim() };
}

/** About how long the film should be, in seconds. */
export function filmSeconds(v: Values): number | undefined {
  return intOption(v.seconds, 'seconds', 10, 120);
}

// ---------------------------------------------------------------- templates

const TEMPLATE_SIZES = ['square', 'portrait', 'story', 'landscape', 'og'];
const IMAGE_FILE = /\.(jpe?g|png|webp)$/i;

/**
 * One `--set field=value`: text as given; `asset:<id>`,
 * `generation:<id>[/<n>]`, `background:<id>` and `brand-image:<id>` are
 * images; an empty value clears the field. A local image is uploaded to
 * the asset library first (the caller swaps `file:<path>` for its asset).
 */
export function templateValue(raw: string): TemplateValue {
  if (raw === '') return null;
  const [prefix, ...rest] = raw.split(':');
  const id = rest.join(':');
  if (id) {
    switch (prefix) {
      case 'asset':
        return { assetId: id };
      case 'generation': {
        const [generationId, n] = id.split('/');
        const index = n === undefined ? 0 : Number(n) - 1;
        if (!Number.isInteger(index) || index < 0 || index > 7) {
          throw usageError('Write generation:<id>/<n> with n from 1 to 8.');
        }
        return { generationId, index };
      }
      case 'background':
        return { backgroundId: id };
      case 'brand-image':
        return { brandImageId: id };
    }
  }
  return raw;
}

/** `--set a=b` pairs; values of local image files are returned apart. */
export function templateValues(sets: string[]): {
  values: Record<string, TemplateValue>;
  files: Record<string, string>;
} {
  const values: Record<string, TemplateValue> = {};
  const files: Record<string, string> = {};
  for (const set of sets) {
    const eq = set.indexOf('=');
    if (eq < 1) {
      throw usageError(`Write --set field=value (got "${set}").`);
    }
    const field = set.slice(0, eq).trim();
    const raw = set.slice(eq + 1);
    if (IMAGE_FILE.test(raw) && !raw.includes(':')) files[field] = raw;
    else values[field] = templateValue(raw);
  }
  return { values, files };
}

/** Size, format and video options shared by `render` and `html`. */
export function renderOptions(v: Values): Omit<RenderInput, 'templateId' | 'values' | 'html'> {
  const out: Omit<RenderInput, 'templateId' | 'values' | 'html'> = {};
  if (v.size) {
    if (!TEMPLATE_SIZES.includes(v.size)) {
      throw usageError(`--size must be ${TEMPLATE_SIZES.join(', ')}.`);
    }
    out.size = v.size;
  }
  const width = intOption(v.width, 'width', 200, 2048);
  const height = intOption(v.height, 'height', 200, 2048);
  if ((width === undefined) !== (height === undefined)) {
    throw usageError('Give --width and --height together.');
  }
  if (width !== undefined && v.size) {
    throw usageError('Use --size or --width and --height, not both.');
  }
  if (width !== undefined) out.width = width;
  if (height !== undefined) out.height = height;
  if (v.video) {
    if (v.scale !== undefined) throw usageError('--scale is for images.');
    const seconds = intOption(v.seconds, 'seconds', 2, 15);
    if (seconds !== undefined) out.seconds = seconds;
    if (v.format !== undefined) {
      const format = v.format.toLowerCase();
      if (format !== 'mp4' && format !== 'mov') {
        throw usageError('--format must be mp4 or mov (mov keeps transparency).');
      }
      out.format = format;
    }
    if (v.matte !== undefined) {
      if (!/^#[0-9a-f]{6}$/i.test(v.matte)) {
        throw usageError('--matte takes a color like #00b140.');
      }
      out.matte = v.matte;
    }
  } else {
    if (v.seconds !== undefined || v.matte !== undefined) {
      throw usageError('--seconds and --matte go with --video.');
    }
    if (v.scale !== undefined) {
      if (v.scale !== '1' && v.scale !== '2') {
        throw usageError('--scale must be 1 or 2.');
      }
      out.scale = Number(v.scale) as 1 | 2;
    }
    if (v.format !== undefined) {
      const format = v.format.toLowerCase();
      if (format !== 'png' && format !== 'webp') {
        throw usageError('--format must be png or webp (mp4 or mov with --video).');
      }
      out.format = format;
    }
  }
  return out;
}

/** `--brand <id|default|none>` on a render: left out uses the default brand. */
export function renderBrand(value: string | undefined): string | null | undefined {
  if (value === undefined || value === 'default') return undefined;
  return value === 'none' ? null : value;
}
