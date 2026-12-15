#!/usr/bin/env node
import {
  Api,
  type AudioTask,
  type CharacterImageSource,
  type EditTask,
  KINDS,
  type Kind,
  MODEL_USES,
} from './api.ts';
import {
  audioInput,
  captionPosition,
  compareModels,
  compareOptions,
  editInput,
  filmSeconds,
  filmSettings,
  feedbackKind,
  generationInput,
  intOption,
  numberOption,
  type Parsed,
  parse,
  renderBrand,
  renderOptions,
  sourceArg,
  templateValues,
  transcriptArg,
  transcriptionInput,
  usageError,
} from './args.ts';
import * as commands from './commands.ts';
import { captions } from './captions.ts';
import { cut } from './cut.ts';
import { filmEdit } from './film-edit.ts';
import { FRAME_DEFAULTS, frames } from './frames.ts';
import * as films from './films.ts';
import * as templates from './templates.ts';
import { resolveBaseUrl, VERSION } from './config.ts';
import { CliError, EXIT, formatError } from './errors.ts';
import { setQuiet } from './output.ts';

const HELP = `makemidas ${VERSION}: AI images, videos, audio, transcripts, edits, templates and short films from the terminal, with your MakeMidas credits

Usage:
  makemidas auth login [--no-browser]   Sign in (opens the browser)
  makemidas auth logout                 Sign out and revoke the token
  makemidas auth status                 Show the signed-in account
  makemidas image "<prompt>"            Generate images and save them
  makemidas video "<prompt>"            Generate a video and save it
  makemidas music "<prompt>"            Generate a song or track and save it
  makemidas sfx "<prompt>"              Generate a sound effect and save it
  makemidas speech "<text>"             Turn text into a voiceover (alias: voiceover)
  makemidas transcribe <file|url>       Transcribe audio or video, save the transcript
  makemidas remove-bg <image>           Remove the background (transparent WebP)
  makemidas upscale <image>             Upscale an image (--scale 1|2|4|8)
  makemidas upscale-video <video>       Upscale a clip (--resolution 1080P|2K|4K)
  makemidas avatar <photo> <voice>      Lip-sync a portrait to a voice track (a talking
                                        avatar); --character <id> in place of the photo
  makemidas separate <audio>            Split audio into a voice track and a background
                                        track (music, effects)
  makemidas dub <video> --language <code>
                                        Dub a video into another language, keeping the
                                        voices, music and effects
  makemidas compare "<prompt>" --models a,b[,c,d]
                                        One prompt on 2-4 image models
  makemidas get <id>                    Fetch a generation (and save its files)
  makemidas list                        Recent generations
  makemidas delete <id> [--yes]         Delete a generation and its files
  makemidas brands [<id>|default]       Saved brands, or one brand's guidelines
  makemidas characters                  Saved characters
  makemidas characters create "<name>" <image>
                                        Save a character from a JPG, PNG or WebP, or
                                        --from <generationId> [--image n] for a
                                        generated one (--description "notes")
  makemidas characters add <id> <image> Add an image (or --from <generationId>)
  makemidas examples [words]            Real results with their model and prompt
                                        (--kind, -m <model>, --limit 1-20); free
  makemidas assets [--q words] [--kind image|video|audio]
                                        Search the asset library
  makemidas assets upload <file|url>…   Keep files in the asset library (--name, --tag)
  makemidas assets keep <id>[/<n>]…     Keep generated results in the library
                                        (all finished outputs without /n; --name, --tag)
  makemidas assets delete <id> [--yes]  Remove a file from the library
  makemidas credits                     Credit balance and plan
  makemidas credits activity            Grants, charges and refunds, newest first
                                        (--generation <id> for one generation's,
                                        --limit, --before)
  makemidas credits buy                 Links and prices for plans and credit packs
  makemidas estimate <command> "<prompt>|<file>"
                                        Price a request without charging: image,
                                        video, music, sfx, speech, transcribe,
                                        remove-bg, upscale, upscale-video, avatar,
                                        separate or dub
  makemidas models [<kind>]             Models, options and credit prices; kind is
                                        image, video, audio, transcription or edit;
                                        --for draft|final|edit|text|references|
                                        first-last|sound picks image and video models
                                        by the job
  makemidas models <id>                 One model: options, defaults, prices
  makemidas captions <video> --transcript <t.json>
                                        Burn word-by-word captions in, made here with
                                        HyperFrames and FFmpeg; free (--max-words,
                                        --position auto|bottom|middle|top,
                                        --no-render keeps the project only)
  makemidas cut <video|audio> --transcript <t.json>
                                        Cut on words, here with FFmpeg; free:
                                        --list numbers the words, --remove 3,12-18,
                                        --fillers (um, uh), --gaps <s> shortens pauses;
                                        writes the cut and its re-timed transcript
  makemidas frames <video|url>          Stills and a contact sheet of a clip, made
                                        here with FFmpeg; free (--count 1-16,
                                        default 6; --width 120-1920, default 480)
  makemidas feedback "<message>"        Send feedback (--kind bug|quality|feature|praise|other,
                                        --generation <id>)

HTML templates (exact text: OG images, quote cards, lower thirds, title cards;
the first renders each day are free, then 1 credit an image; videos cost
1 credit per started 5 seconds):
  makemidas templates [<category>]      Built-in and saved templates (social, web,
                                        promo, video, custom) and free renders left
  makemidas template <id>               One template: sizes, video, its --set fields
  makemidas render <id> --set f=v…      Fill a template and save the image (--video
                                        for an animated one)
  makemidas html <page.html|->          Render your own HTML and CSS to an image, or
                                        with --video its CSS animations to a video
  makemidas template save <page.html> --name <name> [--fields fields.json]
                                        Keep a page as a template with fill-in fields
  makemidas template update <id> [<page.html>]
                                        Change a saved template
  makemidas template delete <id> [--yes]

Film projects (a brief → script and storyboard → frames → clips, voiceover
and music → one film; each paid stage is approved at the credits shown):
  makemidas film new "<brief>"          Create a project and write its storyboard
  makemidas film list                   Your film projects
  makemidas film get <id> [--wait]      Storyboard, progress, prices, what's next;
                                        saves the film once assembled
  makemidas film write <id>             Write (or rewrite) the storyboard
  makemidas film update <id>            Change --title, --brief, settings, or the
                                        storyboard from --file shots.json
  makemidas film approve <id> frames|film
                                        Approve the next stage at its price
  makemidas film redo <id> <shot> frame|clip|voice
                                        Make one piece of a shot again
  makemidas film resume <id>            Carry on after a top-up
  makemidas film assemble <id>          Assemble the film (free; it starts on its
                                        own once every piece is made)
  makemidas film download <id> [--pieces]
                                        The film, or every clip, voiceover and the
                                        music with timeline.json to cut it yourself
  makemidas film edit <id>              A HyperFrames project of the finished film
                                        (word-by-word captions, slow push-ins) to
                                        render and edit on this computer, free
  makemidas film delete <id> [--yes]    Delete the project (its generations stay)

Generation options (image, video, estimate):
  -m, --model <id>        Model id from \`makemidas models\` (default: cheapest)
  -a, --aspect <ratio>    e.g. 1:1, 16:9, 9:16
  -r, --resolution <r>    image: 1K | 2K | 4K; video: 480p | 720p | 1080p
  -n, --count <n>         Outputs, 1-4 (default 1)
  --ref <file|url|asset:<id>>
                          Reference image; repeat for more. For videos: one is
                          the first frame, two are first and last frame
  --style <id>            photo, cinematic, film, anime, …
  --enhance               Let MakeMidas expand a short prompt
  --brand <id>            A saved brand: its look and tone join the prompt
                          (\`makemidas brands\`); --brand-logo also sends its logo
  --character <id>        A saved character as the reference (\`makemidas characters\`)
  --quoted-credits <n>    Refuse to charge anything else
  --max-credits <n>       Price it first, stop if it costs more, else run it
                          at exactly the quoted price (every generating command)
  -d, --duration <s>      video: seconds; music: track length (models that
                          list durations)
  --audio                 video: with sound (models that support it)
  --frame-mode <mode>     video: none | first | first_last | reference
  --no-wait               Print the id and exit instead of waiting (everything
                          but image and compare); fetch later with get

Audio options:
  --lyrics <text>         music: lyrics to sing; the prompt gives the style
  --title <title>         music: track title; transcribe: transcript name
  --instrumental          music: no vocals (models that offer it)
  --loop, --bpm <n>       sfx: a seamless loop, its tempo (40-240)
  --voice <id>            speech: a voice of the model (\`makemidas models <id>\`)
  --delivery <words>      speech, Gemini TTS: how to read it, e.g. "warm, unhurried"
  --speed <0.7-1.2>       speech, ElevenLabs: speaking speed
  --stability <0-1>       speech, ElevenLabs: varied (0) to even (1)
  --language <code>       speech, models with a language choice: auto, en, …

Transcribe and edit options:
  -m, --model <id>        transcribe: default openai/whisper-large-v2; cheapest
                          openai/whisper-large-v3-turbo (no speaker labels)
  --format <f>            transcribe: txt (default), srt, vtt or json (json
                          times every word)
  --scale <n>             upscale: 1 (sharpen), 2 (default), 4 or 8
  -r, --resolution <r>    upscale-video: 1080P, 2K (default) or 4K
  --language <code>       dub (required): en, zh, es-MX, pt-BR, fr, de, ja, …
                          (all: \`makemidas models bytedance/seed-audio-1.5-dub\`)
  separate takes MP3, WAV, M4A, AAC or OGG, dub MP4 or MOV, up to 50 MB and
  5 minutes; both are billed per minute of the file, by the second

Avatar options:
  -m, --model <id>        kie/infinitetalk or kwaivgi/kling-ai-avatar (default:
                          the first on sale; see \`makemidas models edit\`)
  -r, --resolution <r>    480p or 720p (default: the model's smallest)
  --direction <words>     Expression and movement, e.g. "smiles, nods once"
  --character <id>        A saved character's portrait instead of a photo
  The voice track (MP3, WAV, M4A, AAC or OGG, up to 5 minutes) is spoken as
  given; make one first with \`makemidas speech\`. Billed per second of it.

Template and HTML options (render, html):
  --set <field>=<value>   Repeat per field. Text as written; images as
                          asset:<id>, generation:<id>[/<n>], background:<id>,
                          brand-image:<id>, or a local JPG/PNG/WebP (kept in
                          the asset library); empty clears the field
  --size <id>             square, portrait, story, landscape or og
  --width, --height <px>  A custom size, 200-2048 (videos: even, up to 1920)
  --scale 1|2             Image pixel density
  --format <f>            png or webp; with --video, mp4 or mov (mov keeps
                          a transparent template's alpha)
  --brand <id|none>       render: the brand's colors, fonts and logo
                          (default: your default brand)
  --css <file>            html: a stylesheet; --transparent keeps unpainted
                          areas transparent
  --video                 Render a video; --seconds 2-15, --matte #rrggbb
                          behind a transparent page in an MP4
  Saved templates: --name, --description, --fields fields.json (text, color,
  image or choice fields that fill data-var-text, data-var-src, --<id> CSS
  variables and data-<id> attributes), --width and --height (the canvas)

Compare options:
  --models <a,b,…>        2-4 different image model ids
  -a, --aspect, --ref, --max-credits, --quoted-credits as for image

Output options (generating commands, get):
  -o, --out <dir>         Where to save files (default .); transcribe: \`-\`
                          prints the transcript itself
  --no-download           Print signed links (valid 1 hour) instead
  --force                 Overwrite existing files
  --keep                  Also keep each finished result in the asset library
                          (copied there, no extra credits); --tag <t>, repeat
                          for more, labels them
  --wait                  get: wait until it is done
  --timeout <min>         How long to wait (default 15)

Delete options:
  -y, --yes               Don't ask; required when stdin is not a terminal

List options:
  --limit <n>             How many (default 20, max 50)
  --before <ISO time>     Older than this

Film options:
  --seconds <n>           About how long, 10-120 (default 30)
  --title, --brief        Name it; a new brief for \`write\` or \`update\`
  -a, --aspect <ratio>    16:9, 9:16 or 1:1
  --text-model <id>       Writes the script (see \`makemidas models\`)
  --video-model <id>, -r <res>, --frame-model <id>
  --speech-model <id>, --voice <id|default>
  --music-model <id|none>, --music-prompt <words>
  --transition cut|fade|crossfade, --clip-audio, --brand <id|none>
  --style film|social     social: a short vertical video written to stop the
                          scroll (9:16, about 15 s, subtitles on by default)
  --subtitles on|off      Burn the voiceover in as subtitles
  --title-card, --end-card on|off|"<title>"
                          Open or close with an animated template card
  --lower-thirds on|off   Each speaker's name the first time they speak
  --characters <id,…|none>
                          Cast (up to 4 saved characters); a shot with
                          "type": "talking" in --file has its character say
                          the line to camera, lip-synced
  --avatar-model <id>     The talking avatar model for talking shots
  --no-write              film new: create it without writing the storyboard
  --file <shots.json>     film update: the whole storyboard, in order
  --max-credits <n>       Charge the step's price only if it is at most n
  --quoted-credits <n>    Charge exactly n (the price shown), or nothing
  --wait, --timeout <min> Wait for the frames, the film or the assembly
  -o, --out <dir>         Where the film (or pieces) go (default .)

Global:
  --json                  Machine-readable output on stdout
  --quiet                 No progress on stderr
  --base-url <url>        Server (default https://makemidas.com, or MAKEMIDAS_BASE_URL)
  -v, --version           Print the version
  -h, --help              This help

Examples:
  makemidas estimate video "the waves roll in" -d 5 --audio
  makemidas video "the waves roll in" -d 5 --audio --max-credits 60
  makemidas speech "Welcome back." --voice Kore --delivery "warm and unhurried"
  makemidas transcribe interview.m4a --format srt
  makemidas frames clip.mp4 --count 9
  makemidas compare "a red fox in snow" --models a/one,b/two --max-credits 40
  makemidas models google/gemini-omni-flash
  makemidas film new "A 20-second ad for our cold brew" --max-credits 40
  makemidas film new "Why our mugs never chip" --style social --max-credits 30
  makemidas avatar host.png line.mp3 -r 720p --max-credits 40
  makemidas separate interview.mp3 --max-credits 20
  makemidas dub demo.mp4 --language es-MX --max-credits 100
  makemidas render quote-card --set quote="Make it simple." --set author=Ada
  makemidas html card.html --css card.css --size og
  makemidas html intro.html --video --seconds 6
  makemidas film approve <id> frames --quoted-credits 10 --wait

Credentials: \`auth login\`, or MAKEMIDAS_API_KEY (Settings → API keys).

Exit codes: 0 ok, 2 bad input, 3 not signed in, 4 not enough credits or plan
limit, 5 generation failed, 6 network or server error, 7 not ready yet.
`;

function maxCredits(v: Parsed['values']): number | undefined {
  const max = intOption(v['max-credits'], 'max-credits', 0, 1_000_000);
  if (max !== undefined && v['quoted-credits'] !== undefined) {
    throw usageError('Use --max-credits or --quoted-credits, not both.');
  }
  return max;
}

const isKind = (value: string): value is Kind =>
  (KINDS as readonly string[]).includes(value);

function audioTask(command: string): AudioTask {
  return command === 'voiceover' ? 'speech' : (command as AudioTask);
}

function editTask(command: string): EditTask {
  if (command === 'remove-bg') return 'remove-background';
  if (command === 'upscale') return 'upscale-image';
  return 'upscale-video';
}

/** The commands that edit one uploaded recording: its task, upload and file. */
const RECORDING_EDITS = {
  separate: { task: 'separate-audio', kind: 'separation', what: 'audio file' },
  dub: { task: 'dub-video', kind: 'dub', what: 'video' },
} as const;

/** `avatar <photo> <voice>`, or `avatar <voice> --character <id>`. */
function avatarSources(
  rest: string[],
  character: boolean,
  command: string
): [string | undefined, string] {
  if (character) {
    if (rest.length !== 1) {
      throw usageError(
        `With --character, give only the voice track: \`makemidas ${command} line.mp3 --character <id>\`.`
      );
    }
    return [undefined, rest[0]];
  }
  if (rest.length !== 2) {
    throw usageError(
      `Give a portrait and a voice track: \`makemidas ${command} face.png line.mp3\` (make the track with \`makemidas speech\`).`
    );
  }
  return [rest[0], rest[1]];
}

/** A character image: a local file, or `--from <generationId> [--image n]`. */
function characterSource(
  file: string | undefined,
  v: Parsed['values']
): CharacterImageSource {
  if (v.from) {
    if (file) throw usageError('Give a file or --from, not both.');
    const image = intOption(v.image, 'image', 1, 16) ?? 1;
    return { generationId: v.from, index: image - 1 };
  }
  if (v.image !== undefined) throw usageError('--image goes with --from.');
  if (!file) throw usageError('Give an image file or --from <generationId>.');
  return { file };
}

/** Name, description and canvas of a saved template, from the options. */
function savedTemplateRest(v: Parsed['values']) {
  const width = intOption(v.width, 'width', 200, 2048);
  const height = intOption(v.height, 'height', 200, 2048);
  if ((width === undefined) !== (height === undefined)) {
    throw usageError('Give --width and --height together.');
  }
  return {
    ...(v.name ? { name: v.name } : {}),
    ...(v.description !== undefined ? { description: v.description } : {}),
    ...(width !== undefined ? { width, height } : {}),
    ...(v.transparent ? { transparent: true } : {}),
  };
}

async function main(argv: string[]): Promise<void> {
  const { values: v, positionals } = parse(argv);
  setQuiet(v.quiet);
  if (v.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const [command, ...rest] = positionals;
  if (v.help || !command || command === 'help') {
    process.stdout.write(HELP);
    return;
  }

  const api = new Api(resolveBaseUrl(v['base-url']));
  const g = { json: v.json };
  const save = {
    out: v['no-download'] ? null : v.out,
    force: v.force,
    keep: v.keep ? v.tag : null,
  };
  if (v.tag.length && !v.keep && command !== 'assets') {
    throw usageError('--tag goes with --keep, or with `assets upload` and `assets keep`.');
  }
  const timeoutMin = intOption(v.timeout, 'timeout', 1, 120) ?? 15;

  const wait = { wait: !v['no-wait'], timeoutMin };

  switch (command) {
    case 'auth': {
      const [sub] = rest;
      if (sub === 'login') {
        return commands.authLogin(api, g, { browser: !v['no-browser'] });
      }
      if (sub === 'logout') return commands.authLogout(api, g);
      if (sub === 'status') return commands.authStatus(api, g);
      throw usageError('Use `auth login`, `auth logout` or `auth status`.');
    }
    case 'image':
    case 'video':
      return commands.generate(
        api,
        g,
        generationInput(command, rest.join(' '), v),
        v.ref,
        save,
        wait,
        maxCredits(v)
      );
    case 'music':
    case 'sfx':
    case 'speech':
    case 'voiceover':
      return commands.generate(
        api,
        g,
        audioInput(audioTask(command), rest.join(' '), v),
        [],
        save,
        wait,
        maxCredits(v)
      );
    case 'transcribe': {
      if (v.keep) {
        throw usageError('--keep keeps images, clips and tracks; transcripts stay in `makemidas list`.');
      }
      const source = sourceArg(rest, command, 'audio or video file');
      const { input, format } = transcriptionInput(v);
      return commands.transcribe(
        api,
        g,
        input,
        source,
        format,
        save,
        wait,
        maxCredits(v)
      );
    }
    case 'captions':
      return captions(g, sourceArg(rest, 'captions', 'video file'), {
        transcript: transcriptArg(v.transcript, 'captions'),
        maxWords: intOption(v['max-words'], 'max-words', 1, 8),
        position: captionPosition(v.position),
        render: !v['no-render'],
        out: v.out,
        force: v.force,
      });
    case 'cut':
      return cut(g, sourceArg(rest, 'cut', 'video or audio file'), {
        transcript: transcriptArg(v.transcript, 'cut'),
        list: v.list,
        remove: v.remove,
        fillers: v.fillers,
        gaps: numberOption(v.gaps, 'gaps', 0, 10),
        out: v.out,
        force: v.force,
      });
    case 'frames':
      return frames(g, sourceArg(rest, 'frames', 'video file or link'), {
        count: intOption(v.count, 'count', 1, 16) ?? FRAME_DEFAULTS.count,
        width: intOption(v.width, 'width', 120, 1920) ?? FRAME_DEFAULTS.width,
        out: v.out,
        force: v.force,
      });
    case 'avatar':
    case 'talking-avatar': {
      const input = editInput('talking-avatar', v);
      const [photo, voice] = avatarSources(rest, Boolean(v.character), command);
      return commands.generate(
        api,
        g,
        input,
        photo ? [photo] : [],
        save,
        wait,
        maxCredits(v),
        { kind: 'voice', source: voice }
      );
    }
    case 'templates':
      if (rest.length > 1) throw usageError('Use `templates [<category>]`.');
      return templates.templatesList(api, g, rest[0] ?? v.kind);
    case 'template': {
      const [sub, ...args] = rest;
      const deleteOpts = { yes: v.yes, interactive: Boolean(process.stdin.isTTY) };
      switch (sub) {
        case 'save':
        case 'new':
          return templates.templateSave(
            api,
            g,
            await templates.savedTemplateInput(
              { html: args[0], css: v.css, fields: v.fields },
              savedTemplateRest(v)
            )
          );
        case 'update':
          return templates.templateUpdate(
            api,
            g,
            args[0],
            await templates.savedTemplateInput(
              { html: args[1], css: v.css, fields: v.fields },
              savedTemplateRest(v)
            )
          );
        case 'delete':
          return templates.templateDelete(api, g, args[0], deleteOpts);
        case 'list':
        case undefined:
          return templates.templatesList(api, g, args[0]);
        default:
          return templates.templateShow(api, g, sub);
      }
    }
    case 'render': {
      if (rest.length !== 1) {
        throw usageError('Give one template id: `makemidas render quote-card --set quote="…"`.');
      }
      const { values, files } = templateValues(v.set);
      return templates.render(
        api,
        g,
        {
          input: templates.templateRender(rest[0], values, renderOptions(v), renderBrand(v.brand)),
          files,
          video: v.video,
        },
        save,
        wait
      );
    }
    case 'html': {
      if (rest.length !== 1) {
        throw usageError('Give one HTML file (or - for stdin): `makemidas html page.html`.');
      }
      if (v.set.length || v.brand) {
        throw usageError('--set and --brand are for templates; your own page renders as written.');
      }
      return templates.render(
        api,
        g,
        {
          input: await templates.htmlRender(rest[0], v.css, v.transparent, renderOptions(v)),
          video: v.video,
        },
        save,
        wait
      );
    }
    case 'remove-bg':
    case 'upscale':
    case 'upscale-video': {
      const task = editTask(command);
      const source = sourceArg(rest, command, task === 'upscale-video' ? 'video' : 'image');
      const input = editInput(task, v);
      return task === 'upscale-video'
        ? commands.generate(api, g, input, [], save, wait, maxCredits(v), {
            kind: 'video',
            source,
          })
        : commands.generate(api, g, input, [source], save, wait, maxCredits(v));
    }
    case 'separate':
    case 'dub': {
      const { task, kind, what } = RECORDING_EDITS[command];
      const source = sourceArg(rest, command, what);
      return commands.generate(
        api,
        g,
        editInput(task, v),
        [],
        save,
        wait,
        maxCredits(v),
        { kind, source }
      );
    }
    case 'compare': {
      compareOptions(v);
      const prompt = rest.join(' ').trim();
      if (!prompt) {
        throw usageError('Give a prompt: `makemidas compare "a fox" --models a,b`.');
      }
      const quoted = intOption(v['quoted-credits'], 'quoted-credits', 0, 1_000_000);
      return commands.compare(
        api,
        g,
        {
          prompt,
          models: compareModels(v.models),
          ...(v.aspect ? { aspectRatio: v.aspect } : {}),
          ...(quoted !== undefined ? { quotedCredits: quoted } : {}),
        },
        v.ref,
        save,
        maxCredits(v)
      );
    }
    case 'delete':
      if (rest.length > 1) throw usageError('Delete one generation at a time.');
      return commands.deleteGeneration(api, g, rest[0], {
        yes: v.yes,
        interactive: Boolean(process.stdin.isTTY),
      });
    case 'feedback':
      return commands.feedback(api, g, {
        kind: feedbackKind(v.kind),
        message: rest.join(' '),
        ...(v.generation ? { generationId: v.generation } : {}),
      });
    case 'get':
      return commands.get(api, g, rest[0], save, { wait: v.wait, timeoutMin });
    case 'list':
      return commands.list(api, g, {
        limit: intOption(v.limit, 'limit', 1, 50) ?? 20,
        before: v.before,
      });
    case 'brands':
    case 'brand':
      return commands.brands(api, g, rest[0]);
    case 'characters':
    case 'character': {
      const [sub, ...args] = rest;
      if (sub === 'create' || sub === 'new') {
        const [name, file] = args;
        if (!name?.trim() || args.length > 2) {
          throw usageError(
            'Give a name and one image: `makemidas characters create "Mia" mia.png`, or `--from <generationId>`.'
          );
        }
        return commands.characterCreate(
          api,
          g,
          name,
          characterSource(file, v),
          v.description
        );
      }
      if (sub === 'add') {
        const [id, file] = args;
        if (!id || args.length > 2) {
          throw usageError(
            'Give the character id and one image: `makemidas characters add <id> pose.png`, or `--from <generationId>`.'
          );
        }
        return commands.characterAdd(api, g, id, characterSource(file, v));
      }
      if (sub) {
        throw usageError('Use `characters`, `characters create` or `characters add`.');
      }
      return commands.characters(api, g);
    }
    case 'examples':
      return commands.examples(api, g, {
        query: rest.join(' ').trim() || undefined,
        kind: v.kind,
        model: v.model,
        limit: intOption(v.limit, 'limit', 1, 20),
      });
    case 'assets':
      if (rest[0] === 'upload' || rest[0] === 'add') {
        return templates.assetUpload(api, g, rest.slice(1), {
          ...(v.name ? { name: v.name } : {}),
          tags: v.tag,
        });
      }
      if (rest[0] === 'keep') {
        return templates.assetKeep(api, g, rest.slice(1), {
          ...(v.name ? { name: v.name } : {}),
          tags: v.tag,
        });
      }
      if (rest[0] === 'delete' || rest[0] === 'rm') {
        if (rest.length > 2) throw usageError('Delete one asset at a time.');
        return templates.assetDelete(api, g, rest[1], {
          yes: v.yes,
          interactive: Boolean(process.stdin.isTTY),
        });
      }
      return commands.assets(api, g, {
        q: v.q ?? (rest.join(' ') || undefined),
        kind: v.kind,
        limit: intOption(v.limit, 'limit', 1, 60) ?? 20,
      });
    case 'credits': {
      const [sub] = rest;
      if (!sub) return commands.credits(api, g);
      if (sub === 'buy' || sub === 'link') return commands.creditsLink(api, g);
      if (sub === 'activity' || sub === 'history') {
        return commands.creditActivity(api, g, {
          limit:
            intOption(v.limit === '20' ? undefined : v.limit, 'limit', 1, 100) ??
            20,
          ...(v.before ? { before: v.before } : {}),
          ...(v.generation ? { generationId: v.generation } : {}),
        });
      }
      throw usageError('Use `credits`, `credits activity` or `credits buy`.');
    }
    case 'estimate': {
      const [kind, ...args] = rest;
      switch (kind) {
        case 'image':
        case 'video':
          return commands.estimate(
            api,
            g,
            generationInput(kind, args.join(' '), v),
            v.ref
          );
        case 'music':
        case 'sfx':
        case 'speech':
        case 'voiceover':
          return commands.estimate(
            api,
            g,
            audioInput(audioTask(kind), args.join(' '), v),
            [],
            kind
          );
        case 'transcribe':
        case 'transcription': {
          const source = sourceArg(args, 'estimate transcribe', 'audio or video file');
          return commands.estimate(api, g, transcriptionInput(v).input, [], 'transcribe', {
            kind: 'audio',
            source,
          });
        }
        case 'avatar':
        case 'talking-avatar': {
          const [photo, voice] = avatarSources(args, Boolean(v.character), `estimate ${kind}`);
          return commands.estimate(
            api,
            g,
            editInput('talking-avatar', v),
            photo ? [photo] : [],
            'avatar',
            { kind: 'voice', source: voice }
          );
        }
        case 'remove-bg':
        case 'upscale':
        case 'upscale-video': {
          const task = editTask(kind);
          const source = sourceArg(
            args,
            `estimate ${kind}`,
            task === 'upscale-video' ? 'video' : 'image'
          );
          const input = editInput(task, v);
          return task === 'upscale-video'
            ? commands.estimate(api, g, input, [], kind, { kind: 'video', source })
            : commands.estimate(api, g, input, [source], kind);
        }
        case 'separate':
        case 'dub': {
          const { task, kind: upload, what } = RECORDING_EDITS[kind];
          const source = sourceArg(args, `estimate ${kind}`, what);
          return commands.estimate(api, g, editInput(task, v), [], kind, {
            kind: upload,
            source,
          });
        }
        default:
          throw usageError(
            'Use `estimate <command> …` with image, video, music, sfx, speech, transcribe, remove-bg, upscale, upscale-video, avatar, separate or dub.'
          );
      }
    }
    case 'models': {
      const [arg] = rest;
      if (arg && !isKind(arg)) {
        return commands.modelDetails(api, g, arg);
      }
      const kind = v.kind ?? arg;
      if (kind && !isKind(kind)) {
        throw usageError(`--kind must be ${KINDS.join(', ')}.`);
      }
      if (v.for && !(MODEL_USES as readonly string[]).includes(v.for)) {
        throw usageError(`--for must be ${MODEL_USES.join(', ')}.`);
      }
      return commands.models(api, g, kind as Kind | undefined, v.for);
    }
    case 'film':
    case 'films': {
      const [sub, id, ...args] = rest;
      const price = {
        maxCredits: maxCredits(v),
        quotedCredits: intOption(v['quoted-credits'], 'quoted-credits', 0, 1_000_000),
      };
      const filmWait = { wait: v.wait, timeoutMin };
      switch (sub) {
        case 'list':
        case undefined:
          return films.filmList(api, g);
        case 'new':
        case 'create':
          return films.filmNew(
            api,
            g,
            {
              brief: [id, ...args].filter(Boolean).join(' '),
              ...(v.title ? { title: v.title } : {}),
              settings: filmSettings(v),
              write: !v['no-write'],
              targetSeconds: filmSeconds(v),
            },
            price
          );
        case 'get':
        case 'show':
          return films.filmGet(api, g, id, save, filmWait);
        case 'write':
          return films.filmWrite(
            api,
            g,
            id,
            {
              ...(filmSeconds(v) !== undefined ? { targetSeconds: filmSeconds(v) } : {}),
              ...(v.brief ? { brief: v.brief } : {}),
            },
            price
          );
        case 'update': {
          const settings = filmSettings(v);
          return films.filmUpdate(api, g, id, {
            ...(v.title ? { title: v.title } : {}),
            ...(v.brief ? { brief: v.brief } : {}),
            ...(Object.keys(settings).length ? { settings } : {}),
            ...(v.file ? { shots: await films.readStoryboard(v.file) } : {}),
          });
        }
        case 'approve':
          return films.filmApprove(api, g, id, args[0], price, save, filmWait);
        case 'redo':
          return films.filmRedo(api, g, id, args[0], args[1], price, filmWait);
        case 'resume':
          return films.filmResume(api, g, id, filmWait);
        case 'assemble':
          return films.filmAssemble(api, g, id, save, filmWait);
        case 'download':
          return films.filmDownload(api, g, id, save, { pieces: v.pieces });
        case 'edit':
          return filmEdit(
            api,
            g,
            films.need(id, 'a film id: `makemidas film edit <id>`'),
            { ...save, out: save.out ?? '.' }
          );
        case 'delete':
          return films.filmDelete(api, g, id, {
            yes: v.yes,
            interactive: Boolean(process.stdin.isTTY),
          });
        default:
          throw usageError(
            'Use `film new`, `list`, `get`, `write`, `update`, `approve`, `redo`, `resume`, `assemble`, `download`, `edit` or `delete`.'
          );
      }
    }
    default:
      throw usageError(`Unknown command "${command}".`);
  }
}

main(process.argv.slice(2)).then(
  () => process.exit(EXIT.OK),
  (error: unknown) => {
    const cli =
      error instanceof CliError
        ? error
        : new CliError(
            (error as Error)?.message ?? String(error),
            EXIT.NETWORK,
            'internal'
          );
    process.stderr.write(
      `${formatError(cli, process.argv.includes('--json'))}\n`
    );
    process.exit(cli.exitCode);
  }
);
