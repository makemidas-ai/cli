import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { accessToken, envCredential } from './auth.ts';
import { USER_AGENT } from './config.ts';
import { CliError, EXIT, type ErrorDetails, exitCodeFor } from './errors.ts';
import { log } from './output.ts';

/** Calls to MakeMidas's /api/v1 with the stored token or an API key. */

export type Kind = 'image' | 'video' | 'audio' | 'transcription' | 'edit';
export const KINDS: readonly Kind[] = [
  'image',
  'video',
  'audio',
  'transcription',
  'edit',
];

export type TranscriptFormat = 'txt' | 'srt' | 'vtt' | 'json';

export interface Output {
  status: 'running' | 'done' | 'failed';
  /** Signed link, valid for an hour. */
  url?: string;
  /** Separated audio only: which of the two tracks this is. */
  track?: 'voice' | 'background';
  /** Audio only: cover art the model made. */
  coverUrl?: string;
  /** Transcription only: the start of the text and its facts. */
  transcript?: {
    preview?: string;
    durationSeconds?: number;
    speakers?: number;
    language?: string;
  };
  /** Transcription only: a signed download link for each format. */
  downloads?: Partial<Record<TranscriptFormat, string>>;
}

export interface Generation {
  id: string;
  kind: Kind;
  model: string;
  modelLabel?: string;
  prompt: string;
  params: Record<string, unknown>;
  count: number;
  credits: number;
  status: 'running' | 'done' | 'failed';
  /**
   * While running: `submitting` while it is sent to a model provider,
   * `unknown` when the provider never confirmed it. Don't send it again.
   */
  submission?: 'submitting' | 'unknown';
  watermarked: boolean;
  outputs: Output[];
  error?: string;
  createdAt: string;
  webUrl: string;
}

/** One line of the credit history (GET /credits/activity). */
export interface CreditActivityEntry {
  id: string;
  at: string;
  type: 'grant' | 'charge' | 'refund';
  /** Positive for grants and refunds, negative for charges. */
  credits: number;
  source: string;
  generationId?: string;
  model?: string;
  expiresAt?: string;
  revokedAt?: string;
}

export interface CreditActivity {
  entries: CreditActivityEntry[];
  nextBefore: string | null;
}

export interface Credits {
  balance: number;
  expiring: { amount: number; expiresAt: string }[];
  /**
   * Today's unspent free credits, not in `balance`: for these models only,
   * gone at `expiresAt`. Null when there are none; older servers leave it
   * out.
   */
  daily?: { left: number; expiresAt: string; models: string[] } | null;
  plan: string | null;
  paid: boolean;
  watermarked: boolean;
  concurrency: number;
  maxOutputs: number;
}

interface ModelBase {
  id: string;
  label: string;
  tier: 'free' | 'paid';
  /** Images and videos only. */
  aspectRatios?: string[];
  /** Present on `GET /models/{id}`; the list may leave these out. */
  family?: string;
  /** Fraction off the list price, 0 when none. */
  discount?: number;
  resolutions?: string[];
  defaultResolution?: string | null;
  /** Images and videos: what the model is a good pick for (`models --for`). */
  uses?: string[];
}

/** What `models --for` takes (server 0.7: `GET /models?use=`). */
export const MODEL_USES = [
  'draft',
  'final',
  'edit',
  'text',
  'references',
  'first-last',
  'sound',
] as const;

export type Model =
  | (ModelBase & {
      kind: 'image';
      aspectRatios: string[];
      maxReferences: number;
      credits: { resolution: string; credits: number }[];
      creditsPerReference?: number;
    })
  | (ModelBase & {
      kind: 'video';
      aspectRatios: string[];
      durations: number[];
      defaultDuration?: number;
      frameModes: string[];
      frameLimits?: Record<string, { min: number; max: number }>;
      audio: boolean;
      credits: {
        resolution: string;
        creditsPerSecond: number;
        creditsPerSecondWithAudio?: number;
      }[];
      creditsPerFrame?: number;
    })
  | (ModelBase & {
      kind: 'audio';
      task: 'music' | 'sfx' | 'speech';
      durations: number[];
      defaultDuration: number | null;
      lyrics: boolean;
      instrumental: boolean;
      loop: boolean;
      creditsPerTrack?: number;
      creditsPer1kChars?: number;
      maxChars?: number;
      voices?: { id: string; name: string; description: string }[];
      defaultVoice?: string;
      speedRange?: { min: number; max: number; default: number };
      maxDeliveryChars?: number;
      languages?: string[];
    })
  | (ModelBase & {
      kind: 'transcription';
      creditsPerHour: number;
      maxDurationSeconds: number;
      maxBytes: number;
      formats: string;
      speakers: boolean;
      languages: number;
      outputFormats: TranscriptFormat[];
    })
  | (ModelBase & {
      kind: 'edit';
      task: EditTask;
      input: string;
      limits: string;
      credits?: { resolution: string; credits: number }[];
      creditsPerSecond?: { resolution: string; creditsPerSecond: number }[];
      /** Separate-audio and dub-video: by the second, at least `minCredits`. */
      creditsPerMinute?: number;
      minCredits?: number;
      /** Dub-video: the languages it dubs into. */
      languages?: string[];
      upscaleFactors?: number[];
    });

/** `GET /models/{id}`: the model and the smallest request for it. */
export interface ModelDetails {
  model: Model;
  example: Record<string, unknown>;
}

/** `POST /generations/estimate`: the price of a request, nothing charged. */
export interface Estimate {
  credits: number;
  listCredits: number;
  discount: number;
  /** Credits that can pay for this model, daily credits included. */
  balance: number;
  affordable: boolean;
  model: string;
  /**
   * The full request with every default filled in. Sent back to
   * `POST /generations` with `quotedCredits`, it runs at this price.
   */
  request: GenerationInput & {
    prompt: string;
    model: string;
    count: number;
    referenceIds: string[];
    enhance: boolean;
  };
  /** When not affordable: the cheapest model whose default fits. */
  suggestedModel?: string;
  /** When not affordable: the pricing page to get more credits. */
  topupUrl?: string;
}

export type AudioTask = 'music' | 'sfx' | 'speech';
export type EditTask =
  | 'remove-background'
  | 'upscale-image'
  | 'upscale-video'
  | 'talking-avatar'
  | 'separate-audio'
  | 'dub-video';

export interface GenerationInput {
  kind: Kind;
  /** What to make; the text to speak for a voiceover; none for edits and transcripts. */
  prompt?: string;
  model?: string;
  /** Audio and edits. */
  task?: AudioTask | EditTask;
  /**
   * Transcription, video upscale, talking avatars, audio to split and videos
   * to dub: an id from audio-, video-, voice-, separation- or dub-uploads.
   */
  fileId?: string;
  aspectRatio?: string;
  /** Null for a model without resolution choices. */
  resolution?: string | null;
  count?: number;
  referenceIds?: string[];
  enhance?: boolean;
  style?: string;
  duration?: number;
  frameMode?: string;
  audio?: boolean;
  /** Music: lyrics, title (transcription: its name), no vocals, length. */
  lyrics?: string;
  title?: string;
  instrumental?: boolean;
  durationSeconds?: number;
  /** Sound effects. */
  loop?: boolean;
  bpm?: number;
  /** Voiceovers. */
  voice?: string;
  delivery?: string;
  speed?: number;
  stability?: number;
  /** Voiceovers and dubs. */
  language?: string;
  /** Image upscale: 1, 2, 4 or 8. */
  upscaleFactor?: number;
  /** Images and videos: a saved brand's id; its guidelines join the prompt. */
  brandId?: string;
  /** With brandId, images: also send the brand's first logo. */
  brandLogo?: boolean;
  /** Images and videos: a saved character's id; its pictures are references. */
  characterId?: string;
  quotedCredits?: number;
}

/** `POST /audio-uploads` and the other media uploads: the file, measured and priced. */
export interface MediaUpload {
  fileId: string;
  fileName?: string;
  durationSeconds: number;
  contentType?: string;
  size?: number;
  /** Transcribing it with the default model, or upscaling it to 2K. */
  credits: number;
  /** Video uploads: the upscale price for each output box. */
  creditsByResolution?: Record<string, number>;
  /** Voice uploads: each talking avatar model's price by size. */
  creditsByModel?: Record<string, Record<string, number>>;
}

export interface CompareInput {
  prompt: string;
  models: string[];
  aspectRatio?: string;
  referenceIds?: string[];
  quotedCredits?: number;
}

/** `POST /generations/compare`: one image generation per model. */
export interface Comparison {
  credits: number;
  generations: Generation[];
  failed: {
    model: string;
    error: { code: string; message: string } & ErrorDetails;
  }[];
}

export interface FeedbackInput {
  kind: 'bug' | 'quality' | 'feature' | 'praise' | 'other';
  message: string;
  generationId?: string;
}

/** `GET /credits/purchase-link`: where to buy, and what is on sale. */
export interface PurchaseLink {
  url: string;
  plansUrl: string;
  packsUrl: string;
  billingUrl: string;
  purchasable: boolean;
  balance: number;
  plan: string | null;
  plans: {
    id: string;
    name: string;
    priceUsd: number;
    interval: 'month';
    monthlyCredits: number;
    concurrency: number;
    maxOutputs: number;
    popular: boolean;
    current: boolean;
  }[];
  packs: {
    id: string;
    priceUsd: number;
    credits: number;
    subscriberCredits: number;
    popular: boolean;
  }[];
}

// ---------------------------------------------------------------- films

export type FilmStage = 'draft' | 'storyboard' | 'frames' | 'film' | 'assembled';
export type FilmNext =
  | 'write_storyboard'
  | 'approve_frames'
  | 'making_frames'
  | 'approve_film'
  | 'making_film'
  | 'assemble'
  | 'assembling'
  | 'done'
  | 'paused';
export type FilmPart = 'frame' | 'clip' | 'voice';

export interface FilmPiece {
  generationId: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  /** Signed for an hour; get the project again for fresh links. */
  url?: string;
  error?: string;
}

export type FilmShotType = 'normal' | 'talking';

export interface FilmShot {
  id: string;
  position: number;
  /** talking: a cast character says the voiceover to camera, lip-synced. */
  type?: FilmShotType;
  description: string;
  prompt: string;
  camera: string | null;
  duration: number;
  /** How long it runs in the film (a talking shot: its line, measured). */
  seconds?: number;
  characterId: string | null;
  voiceover: string | null;
  assetIds: string[];
  error: string | null;
  frame: FilmPiece | null;
  clip: FilmPiece | null;
  voice: FilmPiece | null;
  /** Credits each step costs at today's prices. */
  credits: { frame: number; clip: number; voice: number };
}

export type FilmStyle = 'film' | 'social';

/** A title or end card: an animated template video; null for none. */
export interface FilmCard {
  templateId?: 'title-card' | 'quote-card';
  seconds?: number;
  /** The main line; the film title (end card: the brand) when left out. */
  title?: string | null;
  /** The small line; the brand name when left out. */
  subtitle?: string | null;
}

export interface FilmSettings {
  /** film, or social: a short vertical video written to stop the scroll. */
  style: FilmStyle;
  aspectRatio: string;
  videoModel: string;
  resolution: string;
  frameModel: string;
  clipAudio: boolean;
  speechModel: string;
  voice: string | null;
  musicModel: string | null;
  musicPrompt: string | null;
  textModel: string;
  brandId: string | null;
  characterIds: string[];
  transition: 'cut' | 'fade' | 'crossfade';
  /** Burn the voiceover in as subtitles. */
  subtitles: boolean;
  titleCard: FilmCard | null;
  endCard: FilmCard | null;
  /** Each character's name over the shot where they first speak. */
  lowerThirds: boolean;
  /** The talking avatar model that makes talking shots. */
  avatarModel: string;
}

export interface FilmTimeline {
  aspectRatio: string;
  resolution: string;
  transition: string;
  seconds: number;
  clips: {
    /** title_card and end_card open and close the film, when it has them. */
    kind?: 'shot' | 'title_card' | 'end_card';
    shotId: string | null;
    start: number;
    duration: number;
    url: string;
    /** Lip-synced to its voiceover and carrying it: use one of the two. */
    talking?: boolean;
  }[];
  voiceover: { shotId: string; start: number; url: string }[];
  music: { url: string } | null;
  howTo: string;
}

/**
 * `GET /films/{id}/edit-kit`: a finished film on one timeline (no line
 * overlaps the next), each voiceover's words and when each is heard, and
 * caption groups, for cutting it again. Times are film seconds.
 */
export interface FilmEditKit {
  filmId: string;
  title: string;
  aspectRatio: string;
  width: number;
  height: number;
  seconds: number;
  /** Each plays from its start for `seconds` at `playbackRate`; its last frame holds when the source runs out. */
  clips: {
    kind: 'shot' | 'title_card' | 'end_card';
    shotId: string | null;
    start: number;
    seconds: number;
    sourceSeconds: number;
    playbackRate: number;
    url: string;
    talking: boolean;
  }[];
  voiceover: {
    shotId: string;
    start: number;
    seconds: number;
    text: string;
    url: string;
    words: EditWord[];
  }[];
  captions: { start: number; end: number; words: EditWord[] }[];
  music: { url: string; volume: number } | null;
  transition: string;
  howTo: string;
}

export interface EditWord {
  text: string;
  start: number;
  end: number;
}

/** `GET /films/{id}`: a film project with signed links to its pieces. */
export interface Film {
  id: string;
  title: string;
  brief: string;
  stage: FilmStage;
  settings: FilmSettings;
  script: string | null;
  pausedReason: string | null;
  shots: FilmShot[];
  music: FilmPiece | null;
  titleCard?: FilmPiece | null;
  endCard?: FilmPiece | null;
  assembly: FilmPiece | null;
  /** A share link asked for on the website: reviewed before it goes live. */
  share?: { status: 'pending' | 'live' | 'rejected'; url: string | null } | null;
  /** Credits the next approval asks for (frames or film), 0 when none. */
  pendingCredits: number;
  next: FilmNext;
  seconds: number;
  /** The assembled film, signed for an hour. */
  filmUrl: string | null;
  /** Its SRT subtitles, when it has them. */
  subtitlesUrl?: string | null;
  /** Once every clip is made: everything needed to assemble it yourself. */
  timeline: FilmTimeline | null;
  webUrl: string;
}

export interface FilmSummary {
  id: string;
  title: string;
  stage: FilmStage;
  shots: number;
  seconds: number;
  updatedAt: string;
  webUrl: string;
}

/** A shot as `PATCH /films/{id}` takes it; one without `id` is new. */
export interface FilmShotInput {
  id?: string;
  type?: FilmShotType;
  description?: string;
  prompt: string;
  camera?: string | null;
  duration: number;
  characterId?: string | null;
  voiceover?: string | null;
  assetIds?: string[];
}

export interface FilmUpdate {
  title?: string;
  brief?: string;
  script?: string;
  settings?: Partial<FilmSettings>;
  shots?: FilmShotInput[];
}

export interface Brand {
  id: string;
  name: string;
  isDefault: boolean;
  colors: { name?: string; hex: string; role: string }[];
  fonts: { name: string; role: string }[];
  tone: string | null;
  dos: string | null;
  donts: string | null;
  logos: { id: string }[];
  styleImages: { id: string }[];
  /** The brand as prompt text: what the server adds for it. */
  guidelines: string;
}

export interface Character {
  id: string;
  name: string;
  description: string | null;
  imageCount: number;
}

/** Where a character's image comes from: a local file or a generated image. */
export type CharacterImageSource =
  | { file: string }
  | { generationId: string; index?: number };

/** A real result with the model and the exact prompt that made it. */
export interface Example {
  id: string;
  kind: Kind;
  model: string;
  modelLabel: string;
  prompt: string;
  url: string;
  posterUrl?: string;
  lyrics?: string;
  voice?: { name: string; style: string };
}

export interface Asset {
  id: string;
  kind: 'image' | 'video' | 'audio';
  name: string;
  tags: string[];
  contentType: string;
  size: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  createdAt: string;
}

export interface AssetUsage {
  tier: string;
  bytes: number;
  limitBytes?: number;
  files?: number;
  [key: string]: unknown;
}

// ---------------------------------------------------------------- templates

export interface TemplateField {
  id: string;
  type: 'text' | 'color' | 'image' | 'choice';
  label: string;
  default?: string;
  maxLength?: number;
  multiline?: boolean;
  options?: string[];
  /** What a brand fills it with: a color role, or "logo". */
  brand?: string;
  /** Built-in photos an image field takes as background:<id>. */
  backgrounds?: string[];
}

/** `GET /templates`: a built-in template, or one you saved. */
export interface Template {
  id: string;
  name: string;
  description: string;
  category: string;
  sizes: { id: string; width: number; height: number }[];
  transparent: boolean;
  /** Set when it also renders as a video. */
  video: {
    defaultSeconds: number;
    minSeconds: number;
    maxSeconds: number;
    formats: ('mp4' | 'mov')[];
    creditsPerSeconds: number;
  } | null;
  fields: TemplateField[];
  saved?: boolean;
  canvas?: { width: number; height: number };
  /** A saved template's page. */
  html?: string;
  css?: string;
}

export interface TemplateQuota {
  freePerDay: number;
  usedToday: number;
  freeLeft: number;
  creditsPerImage: number;
}

/** A template field's value: text, or an image reference; null clears it. */
export type TemplateValue =
  | string
  | { assetId: string }
  | { generationId: string; index: number }
  | { brandImageId: string }
  | { backgroundId: string }
  | null;

/** `POST /renders` and `/video-renders`: a template, or your own page. */
export interface RenderInput {
  templateId?: string;
  values?: Record<string, TemplateValue>;
  /** An id, null for none, left out for the default brand. */
  brandId?: string | null;
  html?: string;
  css?: string;
  transparent?: boolean;
  size?: string;
  width?: number;
  height?: number;
  /** Images: 1 or 2 (pixel density). */
  scale?: 1 | 2;
  /** Images: png or webp; videos: mp4 or mov. */
  format?: string;
  /** Videos: 2 to 15 seconds. */
  seconds?: number;
  /** Videos: the color behind a transparent page in an MP4. */
  matte?: string;
}

export interface RenderResult {
  generation: Generation;
  credits: number;
  quota?: TemplateQuota;
}

/** `POST /templates`: your own page, kept with fill-in fields. */
export interface SavedTemplateInput {
  name?: string;
  description?: string;
  html?: string;
  css?: string;
  width?: number;
  height?: number;
  transparent?: boolean;
  fields?: unknown[];
}

export type MediaUploadKind = 'audio' | 'video' | 'voice' | 'separation' | 'dub';

interface RequestOptions {
  method?: string;
  json?: unknown;
  form?: FormData;
  /** A raw request body, sent with `headers` (Content-Type and the like). */
  body?: Uint8Array<ArrayBuffer>;
  headers?: Record<string, string>;
  query?: Record<string, string | number | undefined>;
}

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** What audio- and video-uploads accept, by file extension. */
const VIDEO_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
};
const AUDIO_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
  ...VIDEO_TYPES,
};
/** Talking avatar voice tracks, and audio to split. */
const VOICE_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
};

/** What the asset library keeps, by file extension. */
const ASSET_TYPES: Record<string, string> = {
  ...CONTENT_TYPES,
  ...AUDIO_TYPES,
};

const MEDIA_UPLOADS: Record<
  MediaUploadKind,
  { path: string; types: Record<string, string>; what: string }
> = {
  audio: {
    path: '/audio-uploads',
    types: AUDIO_TYPES,
    what: 'MP3, WAV, M4A, AAC, FLAC, OGG, Opus, WEBM, MP4 or MOV',
  },
  video: { path: '/video-uploads', types: VIDEO_TYPES, what: 'MP4 or MOV' },
  voice: {
    path: '/voice-uploads',
    types: VOICE_TYPES,
    what: 'MP3, WAV, M4A, AAC or OGG',
  },
  separation: {
    path: '/separation-uploads',
    types: VOICE_TYPES,
    what: 'MP3, WAV, M4A, AAC or OGG',
  },
  dub: { path: '/dub-uploads', types: VIDEO_TYPES, what: 'MP4 or MOV' },
};

const isUrl = (source: string) => /^https?:\/\//i.test(source);

/** Waits before asking again for a generation whose answer was lost. */
export const GENERATE_RETRY_MS = [2000, 5000, 10000];

/**
 * Errors after which the same request, with the same Idempotency-Key, can
 * be sent again without a second charge: no answer, a server error, or the
 * first attempt still starting.
 */
function retriesSafely(error: unknown): boolean {
  return (
    error instanceof CliError &&
    (error.exitCode === EXIT.NETWORK || error.code === 'idempotency_in_progress')
  );
}

export class Api {
  readonly baseUrl: string;
  /** Overridable in tests. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);
  /** Overridable in tests. */
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private async send(
    path: string,
    opts: RequestOptions,
    forceRefresh: boolean
  ): Promise<Response> {
    const url = new URL(`${this.baseUrl}/api/v1${path}`);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const token = await accessToken(this.baseUrl, forceRefresh);
    try {
      return await this.fetchImpl(url, {
        method: opts.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'User-Agent': USER_AGENT,
          ...(opts.json !== undefined
            ? { 'Content-Type': 'application/json' }
            : {}),
          ...opts.headers,
        },
        body:
          opts.form ??
          opts.body ??
          (opts.json !== undefined ? JSON.stringify(opts.json) : undefined),
      });
    } catch (error) {
      throw new CliError(
        `Can't reach ${this.baseUrl}: ${(error as Error).message}`,
        EXIT.NETWORK,
        'NETWORK'
      );
    }
  }

  /** The raw response; API errors are thrown as CliError. */
  async request(path: string, opts: RequestOptions = {}): Promise<Response> {
    let res = await this.send(path, opts, false);
    // The token may have been revoked or expired early: refresh once.
    if (res.status === 401 && !envCredential() && !opts.form) {
      res = await this.send(path, opts, true);
    }
    if (res.ok) return res;
    let code = 'http_error';
    let message = `${res.status} ${res.statusText}`;
    let credits: number | undefined;
    const details: ErrorDetails = {};
    try {
      const body = (await res.json()) as {
        error?: {
          code?: string;
          message?: string;
          credits?: number;
        } & ErrorDetails;
      };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
      credits = body.error?.credits;
      if (typeof body.error?.retryable === 'boolean') {
        details.retryable = body.error.retryable;
      }
      if (typeof body.error?.requiresPromptRevision === 'boolean') {
        details.requiresPromptRevision = body.error.requiresPromptRevision;
      }
      if (typeof body.error?.suggestedModel === 'string') {
        details.suggestedModel = body.error.suggestedModel;
      }
      for (const key of ['required', 'balance'] as const) {
        if (typeof body.error?.[key] === 'number') {
          details[key] = body.error[key];
        }
      }
      if (typeof body.error?.topupUrl === 'string') {
        details.topupUrl = body.error.topupUrl;
      }
    } catch {}
    if (code === 'price_changed' && credits !== undefined) {
      message = `The price is now ${credits} credits; nothing was charged. Run again with --quoted-credits ${credits}.`;
    }
    throw new CliError(message, exitCodeFor(code, res.status), code, details);
  }

  async json<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    return (await (await this.request(path, opts)).json()) as T;
  }

  me() {
    return this.json<{
      id: string;
      email: string;
      plan: string | null;
      paid: boolean;
      via: string;
    }>('/me');
  }

  credits() {
    return this.json<Credits>('/credits');
  }

  async models(kind?: Kind, use?: string): Promise<Model[]> {
    return (
      await this.json<{ models: Model[] }>('/models', { query: { kind, use } })
    ).models;
  }

  /** Real results with their model and prompt; free. */
  async examples(query: {
    query?: string;
    kind?: string;
    model?: string;
    limit?: number;
  }): Promise<Example[]> {
    return (await this.json<{ examples: Example[] }>('/examples', { query }))
      .examples;
  }

  /** One model; ids hold a slash, which is sent encoded. */
  modelDetails(id: string) {
    return this.json<ModelDetails>(`/models/${encodeURIComponent(id)}`);
  }

  async brands(): Promise<Brand[]> {
    return (await this.json<{ brands: Brand[] }>('/brands')).brands;
  }

  /** One brand; `default` is the default brand (or the only one). */
  brand(id: string) {
    return this.json<Brand>(`/brands/${encodeURIComponent(id)}`);
  }

  async characters(): Promise<Character[]> {
    return (await this.json<{ characters: Character[] }>('/characters')).characters;
  }

  /** The request body for a character image: multipart file or JSON. */
  private async characterBody(
    source: CharacterImageSource,
    fields: Record<string, string>
  ): Promise<RequestOptions> {
    if ('generationId' in source) {
      return {
        method: 'POST',
        json: {
          ...fields,
          generationId: source.generationId,
          index: source.index ?? 0,
        },
      };
    }
    const type = CONTENT_TYPES[extname(source.file).toLowerCase()];
    if (!type) {
      throw new CliError(
        `${source.file}: a character image is a JPG, PNG or WebP file.`,
        EXIT.USAGE,
        'invalid_file'
      );
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(await readFile(source.file));
    } catch {
      throw new CliError(`Can't read ${source.file}`, EXIT.USAGE, 'invalid_file');
    }
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('file', new Blob([bytes], { type }), basename(source.file));
    return { method: 'POST', form };
  }

  /** Save a new character from one image (up to 20 characters). */
  async createCharacter(
    name: string,
    source: CharacterImageSource,
    description?: string
  ): Promise<Character> {
    const body = await this.characterBody(source, {
      name,
      ...(description ? { description } : {}),
    });
    return (await this.json<{ character: Character }>('/characters', body))
      .character;
  }

  /** Add one image to a character (up to 10). */
  async addCharacterImage(
    id: string,
    source: CharacterImageSource
  ): Promise<Character> {
    const body = await this.characterBody(source, {});
    return (
      await this.json<{ character: Character }>(
        `/characters/${encodeURIComponent(id)}/images`,
        body
      )
    ).character;
  }

  /** A page of the asset library, newest first. */
  assets(query: { q?: string; kind?: string; limit?: number }) {
    return this.json<{ assets: Asset[]; nextCursor: string | null }>('/assets', {
      query,
    });
  }

  /**
   * Upload a local image (or one downloaded from a URL) as a reference;
   * `asset:<id>` uses a file from the asset library.
   */
  async upload(source: string): Promise<string> {
    if (source.startsWith('asset:')) {
      const { id } = await this.json<{ id: string }>('/uploads', {
        method: 'POST',
        json: { assetId: source.slice('asset:'.length) },
      });
      return id;
    }
    let bytes: Uint8Array<ArrayBuffer>;
    let type: string | undefined;
    let name: string;
    if (isUrl(source)) {
      const res = await this.fetchImpl(source).catch(() => null);
      if (!res?.ok) {
        throw new CliError(`Could not download ${source}`, EXIT.USAGE, 'invalid_file');
      }
      bytes = new Uint8Array(await res.arrayBuffer());
      type = res.headers.get('content-type')?.split(';')[0].trim();
      name = basename(new URL(source).pathname) || 'image';
    } else {
      try {
        bytes = new Uint8Array(await readFile(source));
      } catch {
        throw new CliError(`Can't read ${source}`, EXIT.USAGE, 'invalid_file');
      }
      type = CONTENT_TYPES[extname(source).toLowerCase()];
      name = basename(source);
    }
    if (!type || !Object.values(CONTENT_TYPES).includes(type)) {
      throw new CliError(
        `${source}: reference images must be JPG, PNG or WebP.`,
        EXIT.USAGE,
        'invalid_file'
      );
    }
    const form = new FormData();
    form.append('file', new Blob([bytes], { type }), name);
    const { id } = await this.json<{ id: string }>('/uploads', {
      method: 'POST',
      form,
    });
    return id;
  }

  /**
   * Upload audio or video to transcribe (`audio`), a video to upscale
   * (`video`) or a talking avatar's voice track (`voice`): a local file goes
   * as the raw body, a link as `{ url }` for the server to download.
   */
  async mediaUpload(kind: MediaUploadKind, source: string): Promise<MediaUpload> {
    const { path, types, what } = MEDIA_UPLOADS[kind];
    if (isUrl(source)) {
      return this.json<MediaUpload>(path, {
        method: 'POST',
        json: { url: source },
      });
    }
    const type = types[extname(source).toLowerCase()];
    if (!type) {
      throw new CliError(
        `${source}: upload ${what} files.`,
        EXIT.USAGE,
        'invalid_file'
      );
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(await readFile(source));
    } catch {
      throw new CliError(`Can't read ${source}`, EXIT.USAGE, 'invalid_file');
    }
    return this.json<MediaUpload>(path, {
      method: 'POST',
      body: bytes,
      headers: {
        'Content-Type': type,
        'Content-Length': String(bytes.byteLength),
        'X-File-Name': encodeURIComponent(basename(source)),
      },
    });
  }

  /**
   * Start a generation. Every attempt sends the same Idempotency-Key, so
   * when the answer is lost (a dropped connection, a server error) asking
   * again answers the generation the first attempt started instead of
   * starting, and charging for, another.
   */
  /**
   * POST a request that spends credits with an Idempotency-Key, and send it
   * again with the same key when the answer is lost, so the server answers
   * what the first one made instead of charging twice. `lookup` says where
   * to look when every try failed.
   */
  private async postOnce<T>(
    path: string,
    json: unknown,
    key: string,
    lookup: string
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.json<T>(path, {
          method: 'POST',
          json,
          headers: { 'Idempotency-Key': key },
        });
      } catch (error) {
        if (!retriesSafely(error)) throw error;
        const delay = GENERATE_RETRY_MS[attempt];
        if (delay === undefined) {
          const last = error as CliError;
          throw new CliError(
            `${last.message}. It may have started anyway: ${lookup} before running this again.`,
            last.exitCode,
            last.code,
            last.details
          );
        }
        log(
          `No answer yet (${(error as CliError).message}); asking again in ${delay / 1000} s with the same request key, so nothing is charged twice…`
        );
        await this.sleep(delay);
      }
    }
  }

  generate(input: GenerationInput, key: string = randomUUID()) {
    return this.postOnce<Generation>(
      '/generations',
      input,
      key,
      'look for it with `makemidas list`'
    );
  }

  /** Price a request without charging or creating anything. */
  estimate(input: GenerationInput) {
    return this.json<Estimate>('/generations/estimate', {
      method: 'POST',
      json: input,
    });
  }

  generation(id: string, waitSeconds = 0) {
    return this.json<Generation>(`/generations/${encodeURIComponent(id)}`, {
      query: { wait: waitSeconds || undefined },
    });
  }

  /** Run one prompt on 2-4 image models at once. */
  compare(input: CompareInput, key: string = randomUUID()) {
    return this.postOnce<Comparison>(
      '/generations/compare',
      input,
      key,
      'look for them with `makemidas list`'
    );
  }

  /** Delete a finished or failed generation and its files. */
  deleteGeneration(id: string) {
    return this.json<{ id: string; deleted: true }>(
      `/generations/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  }

  feedback(input: FeedbackInput) {
    return this.json<{ received: true }>('/feedback', {
      method: 'POST',
      json: input,
    });
  }

  /** Grants, charges and refunds, newest first. */
  creditActivity(query: { before?: string; limit?: number }) {
    return this.json<CreditActivity>('/credits/activity', { query });
  }

  purchaseLink() {
    return this.json<PurchaseLink>('/credits/purchase-link');
  }

  async list(query: { limit?: number; before?: string }) {
    return (
      await this.json<{ generations: Generation[] }>('/generations', { query })
    ).generations;
  }

  // ---------------------------------------------------------------- assets

  /**
   * Keep a local file or a public link in the asset library; answers the
   * asset (`deduped` when the same file was already kept).
   */
  async uploadAsset(
    source: string,
    opts: { name?: string; tags?: string[] } = {}
  ): Promise<{ asset: Asset; deduped: boolean; usage: AssetUsage }> {
    if (isUrl(source)) {
      return this.json('/assets', {
        method: 'POST',
        json: {
          url: source,
          ...(opts.name ? { name: opts.name } : {}),
          ...(opts.tags?.length ? { tags: opts.tags } : {}),
        },
      });
    }
    const type = ASSET_TYPES[extname(source).toLowerCase()];
    if (!type) {
      throw new CliError(
        `${source}: the asset library keeps JPG, PNG or WebP images, audio, and MP4 or MOV video.`,
        EXIT.USAGE,
        'invalid_file'
      );
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(await readFile(source));
    } catch {
      throw new CliError(`Can't read ${source}`, EXIT.USAGE, 'invalid_file');
    }
    const form = new FormData();
    form.append('file', new Blob([bytes], { type }), opts.name ?? basename(source));
    const saved = await this.json<{
      asset: Asset;
      deduped: boolean;
      usage: AssetUsage;
    }>('/assets', { method: 'POST', form });
    if (opts.tags?.length) {
      // PATCH answers { asset }, not the asset itself.
      const patched = await this.json<{ asset: Asset }>(
        `/assets/${encodeURIComponent(saved.asset.id)}`,
        { method: 'PATCH', json: { tags: opts.tags } }
      );
      saved.asset = patched.asset;
    }
    return saved;
  }

  /**
   * Keep one finished output of your own generation in the asset library:
   * copied on MakeMidas, nothing is uploaded or charged.
   */
  keepGeneration(
    generationId: string,
    index: number,
    opts: { name?: string; tags?: string[] } = {}
  ): Promise<{ asset: Asset; deduped: boolean; usage: AssetUsage }> {
    return this.json('/assets', {
      method: 'POST',
      json: {
        generationId,
        index,
        ...(opts.name ? { name: opts.name } : {}),
        ...(opts.tags?.length ? { tags: opts.tags } : {}),
      },
    });
  }

  async deleteAsset(id: string): Promise<void> {
    await this.request(`/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---------------------------------------------------------------- templates

  templates(category?: string) {
    return this.json<{ templates: Template[]; quota: TemplateQuota }>(
      '/templates',
      { query: { category } }
    );
  }

  template(id: string) {
    return this.json<Template>(`/templates/${encodeURIComponent(id)}`);
  }

  saveTemplate(input: SavedTemplateInput) {
    return this.json<Template>('/templates', { method: 'POST', json: input });
  }

  updateTemplate(id: string, input: SavedTemplateInput) {
    return this.json<Template>(`/templates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: input,
    });
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.request(`/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  /** An image, done within the request. */
  render(input: RenderInput) {
    return this.json<RenderResult>('/renders', { method: 'POST', json: input });
  }

  /** A video; it answers while rendering, so read the generation until done. */
  videoRender(input: RenderInput, key: string = randomUUID()) {
    return this.postOnce<RenderResult>(
      '/video-renders',
      input,
      key,
      'look for it with `makemidas list`'
    );
  }

  // ---------------------------------------------------------------- films

  async films(): Promise<FilmSummary[]> {
    return (await this.json<{ films: FilmSummary[] }>('/films')).films;
  }

  film(id: string) {
    return this.json<Film>(`/films/${encodeURIComponent(id)}`);
  }

  /** A finished film's edit kit; 409 until every piece is made. */
  filmEditKit(id: string) {
    return this.json<FilmEditKit>(`/films/${encodeURIComponent(id)}/edit-kit`);
  }

  /** A new project from a brief; nothing is charged. */
  createFilm(input: {
    brief: string;
    title?: string;
    settings?: Partial<FilmSettings>;
  }) {
    return this.json<Film>('/films', { method: 'POST', json: input });
  }

  updateFilm(id: string, input: FilmUpdate) {
    return this.json<Film>(`/films/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: input,
    });
  }

  async deleteFilm(id: string): Promise<void> {
    await this.request(`/films/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /** The most writing the storyboard can cost. */
  storyboardQuote(id: string, targetSeconds?: number) {
    return this.json<{ credits: number; model: string }>(
      `/films/${encodeURIComponent(id)}/storyboard`,
      { query: { targetSeconds } }
    );
  }

  writeStoryboard(
    id: string,
    input: { targetSeconds?: number; brief?: string; quotedCredits?: number }
  ) {
    return this.json<Film>(`/films/${encodeURIComponent(id)}/storyboard`, {
      method: 'POST',
      json: input,
    });
  }

  approveFilm(
    id: string,
    input: { stage: 'frames' | 'film'; quotedCredits: number },
    key: string = randomUUID()
  ) {
    return this.postOnce<Film>(
      `/films/${encodeURIComponent(id)}/approve`,
      input,
      key,
      `check it with \`makemidas film get ${id}\``
    );
  }

  redoShot(
    id: string,
    shotId: string,
    input: { part: FilmPart; quotedCredits: number },
    key: string = randomUUID()
  ) {
    return this.postOnce<Film>(
      `/films/${encodeURIComponent(id)}/shots/${encodeURIComponent(shotId)}/redo`,
      input,
      key,
      `check it with \`makemidas film get ${id}\``
    );
  }

  resumeFilm(id: string) {
    return this.json<Film>(`/films/${encodeURIComponent(id)}/resume`, {
      method: 'POST',
    });
  }

  assembleFilm(id: string) {
    return this.json<Film>(`/films/${encodeURIComponent(id)}/assemble`, {
      method: 'POST',
    });
  }

  /** Download a signed output link. */
  async download(url: string): Promise<{ bytes: Uint8Array; type: string }> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, { headers: { 'User-Agent': USER_AGENT } });
    } catch (error) {
      throw new CliError(
        `Download failed: ${(error as Error).message}`,
        EXIT.NETWORK,
        'NETWORK'
      );
    }
    if (!res.ok) {
      throw new CliError(
        `Download failed (${res.status}); links last an hour, run \`makemidas get <id>\` for fresh ones.`,
        EXIT.NETWORK,
        'NETWORK'
      );
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      type: res.headers.get('content-type') ?? 'application/octet-stream',
    };
  }
}
