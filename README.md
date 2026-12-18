<h1 align="center">MakeMidas CLI</h1>

<p align="center"><strong>AI UGC ads, product photos and short videos from your terminal or your coding agent.</strong><br>
One command reaches Nano Banana, GPT Image, Seedream, FLUX, Seedance, Kling, Veo, Wan, Suno, Gemini TTS, Whisper and more, paid with one balance of <a href="https://makemidas.com/?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en">MakeMidas</a> credits.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@makemidas/cli"><img src="https://img.shields.io/npm/v/@makemidas/cli?label=npm&color=cb3837" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933" alt="Node.js 20 or newer">
  <a href="https://github.com/makemidas-ai/skills"><img src="https://img.shields.io/badge/agent%20skills-makemidas--ai%2Fskills-7c3aed" alt="Agent skills"></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.es.md">Español</a> · <a href="README.pt-BR.md">Português (Brasil)</a></p>

<p align="center">
  <a href="https://makemidas.com/showcase/ugc-ad-mug-v2.mp4"><img src="https://makemidas.com/showcase/ugc-ad-mug-v2-poster.webp" width="260" alt="A young woman holds a sage-green travel mug up to her phone camera and talks about it, a 9:16 UGC-style ad made with MakeMidas"></a><br>
  <sub>A 9:16 talking UGC ad made with three commands, <a href="#make-a-ugc-ad-in-three-commands">below</a> (click to play).</sub>
</p>

```bash
npm i -g @makemidas/cli       # or: npx @makemidas/cli …
makemidas auth login          # opens the browser once
makemidas image "a lighthouse at dawn, film photo" --aspect 16:9
makemidas video "the waves roll in" --ref lighthouse.png --duration 5
makemidas film new "a 15-second social video for our mugs" --style social --max-credits 30
```

## Why MakeMidas

- **One balance, many models.** Image, video, music, sound effects, voiceover, transcription and editing models share one credit balance. No separate account or key per model company.
- **Built for agents.** JSON output (`--json`), exit codes that mean one thing each, and an `Idempotency-Key` on every paid request, so an agent can retry without paying twice.
- **The price before the spend.** `makemidas estimate` prices any request for free. `--max-credits <n>` refuses to spend more than `n`. A generation that fails gives its credits back.
- **Files land in your project.** Results are saved where you run the command, ready for your editor, your repo or your own FFmpeg cut.
- **Free work stays on your computer.** `frames`, `cut` and `captions` run locally with FFmpeg and HyperFrames and cost nothing.

## Make a UGC ad in three commands

Bring a photo of the presenter and a photo of the product. Then make a selfie-style still of the two together, the line they say, and a lip-synced video:

```bash
# 1. The still: the presenter holding your product, vertical phone shot
makemidas image "Casual selfie-style photo for a UGC ad: the person from the first image holds the product from the second image up near her face and smiles at the camera. Bright, airy kitchen in soft daylight, vertical phone shot. Photorealistic." \
  --ref presenter.jpg --ref mug.jpg -m black-forest-labs/flux-3-image-klein --aspect 9:16 -o ugc

# 2. The line, read like a creator talking to the camera
makemidas speech "This mug kept my coffee hot all morning. Honestly? Game changer." \
  -m google/gemini-3.8-flash-lite-tts --voice Kore \
  --delivery "Casual and upbeat, like a creator talking to their phone camera" -o ugc

# 3. Lip-sync the still to the line
makemidas avatar ugc/makemidas-<id>-1.png ugc/makemidas-<id>-1.wav \
  -m kwaivgi/kling-ai-avatar -r 720p --max-credits 60 \
  --direction "Talks to the camera like a creator filming a quick product review" -o ugc
```

What the ad above cost when it was made on 2026-12-13:

| Step | Model | Credits |
|---|---|---|
| Still (9:16) | FLUX 3 Klein | 5 |
| Voiceover (4.5 s) | Gemini 3.8 Flash Lite TTS | 1 |
| Talking video (720p) | Kling AI Avatar | 50 |
| **Total** | | **56 credits, about $0.45–$0.56** |

Credit packs give 100–125 credits per US dollar. Prices change with the models, so run `makemidas estimate avatar <photo> <voice>` for today's price. For a scripted multi-shot ad with a storyboard, subtitles and music, use [film projects](#film-projects).

## Use it from your agent

| Where you work | How to connect |
|---|---|
| Claude Code | `/plugin marketplace add makemidas-ai/skills`, then `/plugin install makemidas@makemidas-skills` (skills plus the MCP server) |
| Codex, Cursor, Gemini CLI and other agents that read skills | `npx skills add makemidas-ai/skills` |
| OpenClaw | [`makemidas` on ClawHub](https://clawhub.ai/hypercube67-formal/makemidas) |
| ChatGPT | [MakeMidas plugin for ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6aee9d8fc1ec81919f9929fcdf6f24b8) |
| Claude, VS Code and any MCP client | Remote MCP server `https://makemidas.com/api/mcp` ([setup for each app](https://makemidas.com/developers?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en)) |
| Scripts and CI | `MAKEMIDAS_API_KEY` with this CLI, or the [REST API](https://makemidas.com/developers?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en) |

The [agent skills](https://github.com/makemidas-ai/skills) teach the agent each command, how to price it first and what each exit code means. Then try prompts like these:

```text
Use MakeMidas to make a 9:16 UGC ad for the product in ./mug.jpg. A young creator holds it and says one line about keeping coffee hot. Show me the price before you spend.
```

```text
Make a set of Amazon images for ./serum.png with MakeMidas: a white-background main image, a lifestyle shot and a detail shot, all with the same look.
```

```text
Transcribe ./talk.mp4 with MakeMidas, cut the ums and long pauses, and burn in word-by-word captions on my computer.
```

## Pricing in short

- Credit packs start at $10 for 1,000 credits. Monthly plans add more credits per dollar ([pricing](https://makemidas.com/pricing?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en)).
- An account that hasn't paid gets 10 free credits each day it signs in on the website, for Midas Lite images ([details](#credits)).
- `makemidas models` lists every model's credit price; `makemidas estimate …` prices one request.

Coming from another tool? See how MakeMidas compares with [HeyGen](https://makemidas.com/alternatives/heygen?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en), [Higgsfield](https://makemidas.com/alternatives/higgsfield?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en) and [OpenArt](https://makemidas.com/alternatives/openart?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_en).

## What it does not do

- Generation runs on MakeMidas, not on your GPU, so you need an account and credits for anything except `frames`, `cut` and `captions`.
- The CLI has no local MCP server mode. Agents that speak MCP connect to the remote server above.
- Uploaded files are deleted after 7 days. Keep results in your project, or in the asset library with `--keep`.

# Command reference

## Commands

| Command | |
|---|---|
| `auth login [--no-browser]` | Sign in with your MakeMidas account (OAuth in the browser) |
| `auth logout` | Revoke the token and forget it |
| `auth status` | Show the signed-in account |
| `image "<prompt>"` | Generate 1–4 images and save them (`./makemidas-<id>-<n>.png`) |
| `video "<prompt>"` | Generate a clip, wait for it and save it |
| `music "<prompt>"` | Generate a song or track (`--lyrics`, `--title`, `--instrumental`, `--duration`) |
| `sfx "<prompt>"` | Generate a sound effect (`--loop`, `--bpm`; the model sets the length) |
| `speech "<text>"` (alias `voiceover`) | Turn text into a voiceover (`--voice`; `--delivery` on Gemini TTS, `--speed`/`--stability` on ElevenLabs) |
| `transcribe <file\|url\|fileId>` | Upload audio or video, transcribe it and save the transcript (`--format txt\|srt\|vtt\|json`, `--title`); the JSON also times every word (`words: [{ word, start, end, speaker? }]`) |
| `remove-bg <image>` | Remove the background; saves a transparent WebP |
| `upscale <image> [--scale 1\|2\|4\|8]` | Upscale an image (1 sharpens at the same size; default 2) |
| `upscale-video <video> [--resolution 1080P\|2K\|4K]` | Upscale an MP4 or MOV clip of up to 60 s (default 2K) |
| `avatar <photo> <voice>` | Lip-sync a portrait to a voice track (a talking avatar video); `--character <id>` in place of the photo ([below](#talking-avatars)) |
| `separate <audio>` | Split audio into a voice track and a background track (music, effects, ambience) ([below](#split-audio-and-dub-videos)) |
| `dub <video> --language <code>` | Dub a video into another language, keeping the voices, music and effects ([below](#split-audio-and-dub-videos)) |
| `compare "<prompt>" --models a,b[,c,d]` | One prompt on 2–4 image models, one image each |
| `templates [<category>]`, `template <id>` | HTML templates (built-in and saved), their fields and today's free renders |
| `render <id> --set f=v…` | Fill a template and save the image, or `--video` for an animated one ([below](#templates-and-your-own-html)) |
| `html <page.html\|->` | Render your own HTML and CSS to an image, or `--video` to play its CSS animations |
| `template save\|update\|delete …` | Keep your own page as a template with fill-in fields |
| `film new "<brief>"`, `film get/approve/redo/download …` | Film projects: script and storyboard, approved frames and clips, an assembled film ([below](#film-projects)) |
| `brands [<id>\|default]`, `characters`, `assets [--q] [--kind]` | Saved brands (with their guidelines), characters and asset-library files to build on |
| `characters create "<name>" <image>` (or `--from <generationId> [--image n]`), `characters add <id> <image>` | Save a character from a JPG, PNG or WebP or one of your generated images (`--description` for its notes); up to 20 characters, 10 images each. Use it with `--character <id>` |
| `examples [words] [--kind] [-m <model>] [--limit 1-20]` | Real results with the model and the exact prompt that made each; free |
| `assets upload <file\|url>… [--name] [--tag t]`, `assets delete <id>` | Keep files in the asset library, or remove one |
| `assets keep <generationId>[/<n>]… [--name] [--tag t]` | Keep generated results in the asset library (every finished output without `/<n>`); copied on MakeMidas, no extra credits |
| `get <id> [--wait]` | Fetch a generation and save its files |
| `list [--limit n] [--before t]` | Recent generations |
| `delete <id> [--yes]` | Delete a finished or failed generation and its files (no refund) |
| `credits` | Balance, plan, expiring credits |
| `credits activity [--generation <id>] [--limit n] [--before t]` | Grants, charges and refunds, newest first; with `--generation`, what one generation charged and refunded |
| `credits buy` (or `credits link`) | Links to buy a plan or credit pack, with prices; opens nothing |
| `models [image\|video\|audio\|transcription\|edit] [--for <use>]` | Model ids, options and credit prices; `--for draft\|final\|edit\|text\|references\|first-last\|sound` lists the image and video models good for that job |
| `models <id>` | One model: options, defaults, voices, prices and an example request |
| `estimate <command> "<prompt>"\|<file>` | Price a request without charging; `<command>` is `image`, `video`, `music`, `sfx`, `speech`, `transcribe`, `remove-bg`, `upscale`, `upscale-video`, `avatar`, `separate` or `dub`, with that command's options |
| `captions <video> --transcript <t.json> [--max-words n] [--position auto\|bottom\|middle\|top] [--no-render]` | Word-by-word captions burned into a video on your computer (HyperFrames and FFmpeg), the spoken word lit; free ([below](#captions-and-cuts-on-your-computer)) |
| `cut <video\|audio> --transcript <t.json> --list \| --remove 3,12-18 \| --fillers \| --gaps <s>` | Cut a recording on its words with FFmpeg and write the cut's transcript; free |
| `frames <video\|url> [--count 1-16] [--width 120-1920]` | Stills evenly spread over a clip and one contact sheet (`<name>-frames/sheet.jpg`), made on your computer with FFmpeg; free, nothing is sent |
| `feedback "<message>" [--kind bug\|quality\|feature\|praise\|other] [--generation <id>]` | Send feedback to the MakeMidas team (`quality`: a result clearly short of the request) |

Common options: `--model`, `--aspect`, `--resolution`, `--count`, `--ref`
(file or URL, repeatable), `--style`, `--enhance`, `--duration`, `--audio`,
`--frame-mode`, `--out <dir>`, `--no-download`, `--no-wait`, `--keep` (with
`--tag`), `--json`. Run
`makemidas --help` for all of them. An option that belongs to another
command (say `--lyrics` on `sfx`) is a usage error.

```bash
makemidas music "lo-fi beat for studying" --instrumental
makemidas sfx "a wooden door creaks open"
makemidas voiceover "Thanks for watching." --voice Charon
makemidas transcribe https://example.com/talk.mp3 -o -     # print the text
makemidas remove-bg product.jpg
makemidas upscale photo.png --scale 4
makemidas upscale-video clip.mp4 --resolution 4K
makemidas separate interview.mp3
makemidas dub demo.mp4 --language fr
makemidas compare "a red fox in the snow" --models <id-a>,<id-b>
makemidas delete <id> --yes
makemidas feedback "The upscale kept the noise" --kind bug --generation <id>
```

Videos, audio, transcripts and edits run in the background: the CLI waits
for them (`--timeout <min>`, default 15) unless you pass `--no-wait`, which
prints the id and exits 7; fetch it later with `makemidas get <id> --wait`.

`transcribe` sends a local file as the upload body (MP3, WAV, M4A, AAC,
FLAC, OGG, Opus, WEBM, MP4 or MOV, up to 100 MB and 60 minutes) or passes a
link for the server to download, then saves the transcript in `--format`
(default `txt`); `-o -` prints it on stdout and `--no-download` prints its
link. The model defaults to `openai/whisper-large-v2`; `-m
nvidia/nemotron-3.5-transcribe` is faster and cheaper, and `-m
openai/whisper-large-v3-turbo` the cheapest (MP3, M4A, WAV, FLAC or OGG up
to 25 MB, no speaker labels). `upscale-video`, `separate` and `dub`
upload the same way. Uploaded files are deleted after 7 days; the `fileId`
an upload printed in `--json` can be passed instead of the file.

`compare` saves each model's image and prints `<model>  <file>` per line.
Models that could not start are listed as warnings and cost nothing; it
exits 5 only when no model made an image.

`delete` asks before deleting on a terminal; in scripts and agents (stdin
not a terminal) it refuses with exit 2 unless you pass `--yes`.

Results go to stdout (file paths, or links with `--no-download`), progress to
stderr; `--json` gives the full generation as JSON.

Exit codes: 0 ok, 2 bad input (including `delete` without `--yes` when
stdin is not a terminal), 3 not signed in, 4 not enough credits, a plan
limit or busy (also over `--max-credits`), 5 generation failed (credits
refunded), 6 network or server error, 7 still rendering.

Every request that spends credits carries an `Idempotency-Key`: generating,
`compare`, template videos (`render --video`, `html --video`) and film
`approve` and `redo`. When its answer is lost (a dropped connection, a
server error), the CLI asks again with the same key after 2, 5 and 10
seconds; MakeMidas answers what the first attempt made, so nothing is made
or charged twice. Exit 6 after that means it still had no answer: look for
it with `makemidas list` (or `makemidas film get <id>`) before running the
command again.

## Captions and cuts on your computer

`captions` and `cut` work on a local file with its transcript, and send
nothing to MakeMidas. The transcript is the JSON `transcribe` saves
(`--format json`), where every word has its own time with every model. A
Whisper transcript made before 2026-12-05 has sentence times only, so its
word times are estimated; transcribe it again for exact ones.

```bash
makemidas transcribe talk.mp4 --format json           # talk.json (paid)
makemidas cut talk.mp4 --transcript talk.json --list   # numbered words
makemidas cut talk.mp4 --transcript talk.json --remove 41-58 --fillers --gaps 0.4
makemidas captions talk-cut.mp4 --transcript talk-cut.json
```

- `cut` drops words by number (`--remove`), filler words (`--fillers`: um,
  uh, 嗯, 呃 …) and shortens pauses to at most `--gaps` seconds. It writes
  `<name>-cut.mp4` (or `.m4a` for audio) and `<name>-cut.json`, the
  transcript with the kept words at their new times.
- `captions` makes `<name>-captions/`, a HyperFrames project of the captions
  layer, renders it and lays it over the video into `<name>-captions.mp4`; the
  picture and sound are otherwise untouched. A few words show at a time and
  the spoken one lights up gold; `--max-words` sets how many. `--position`
  places them: `auto` (default: on tall video clear of the buttons TikTok,
  Reels and Shorts draw, on wide video near the bottom), `bottom`, `middle`
  or `top`, for when they cover the product or a face. Edit the look in
  the project's `index.html` and run `npm run render` there to make it again.
  Needs Node.js 22+ and FFmpeg; the first render downloads a headless Chrome,
  and rendering takes a few seconds per second of video.

## Talking avatars

`avatar` turns one portrait photo and a voice track into a lip-synced video
as long as the track, billed per second of it:

```bash
makemidas speech "Hi, I'm Ada. Let me show you around." --voice Kore -o .
makemidas avatar ada.png makemidas-<id>-1.wav -r 720p --direction "smiles, nods once"
makemidas avatar line.mp3 --character <id> --max-credits 60
```

The voice track (MP3, WAV, M4A, AAC or OGG, up to 50 MB and 5 minutes, a
file or a link) is spoken exactly as given; make it with `makemidas speech`
when you have only a script. `-m kie/infinitetalk` takes up to 15 seconds at
480p or 720p, `-m kwaivgi/kling-ai-avatar` up to 5 minutes at 720p; left
out, the first model on sale is used (`makemidas models edit`).
`--direction` describes expression and movement. `makemidas estimate avatar
<photo> <voice>` prices it first.

## Split audio and dub videos

`separate` splits a recording into two MP3s: the voices (speech and
singing) and the background (music, effects and ambience). `dub` translates
the speech in a video into another language, on the original timing, and
keeps each speaker's voice, the music and the effects:

```bash
makemidas estimate separate interview.mp3
makemidas separate interview.mp3 --max-credits 20   # …-voice.mp3, …-background.mp3
makemidas models bytedance/seed-audio-1.5-dub       # its languages and price
makemidas dub demo.mp4 --language fr --max-credits 100
```

Both take a file or a link up to 50 MB and 5 minutes (`separate`: MP3, WAV,
M4A, AAC or OGG; `dub`: MP4 or MOV) and are billed per minute of it, by the
second, with a small minimum. Use recordings you have the rights to: a
copyrighted song is refused, and its credits come back.

## Templates and your own HTML

Image models get text wrong; templates don't. Built-in templates make quote
cards, announcement posts, link preview (OG) images, product promos, title
cards, transparent lower thirds and stat cards, filled with your default
brand's colors, fonts and logo:

```bash
makemidas templates                        # ids, sizes, free renders left today
makemidas template quote-card              # its fields, as --set lines
makemidas render quote-card --set quote="Make it simple." --set author=Ada --size portrait
makemidas render og-image --set title="Launch week" --brand none --format webp
makemidas render lower-third --set name=Ada --video --format mov   # keeps transparency
```

`--set field=value` takes text as written; image fields take
`asset:<id>`, `generation:<id>[/<n>]`, `background:<id>` (built-in photos a
field lists), `brand-image:<id>`, or a local JPG, PNG or WebP, which is
kept in your asset library first. An empty value clears a field.

Your own page renders the same way: no JavaScript runs, images are data
URLs or your files as `asset:<id>` / `generation:<id>`, fonts come from
Google Fonts, and every other URL is removed.

```bash
makemidas html card.html --css card.css --size og
makemidas html intro.html --video --seconds 6 --size landscape    # CSS animations
makemidas template save card.html --name "Launch card" --fields fields.json --width 1200 --height 630
makemidas render <saved-id> --set title="Spring sale"
```

A saved template's fields fill its placeholders: a text field the element
with `data-var-text="<id>"`, an image field `<img data-var-src="<id>">`, a
color field the CSS variable `--<id>`, a choice `data-<id>` on `<html>`.
`fields.json` is a list (or `{ "fields": [...] }`) of `{ "id", "type":
"text"|"color"|"image"|"choice", "label", "default", … }`; text fields
need `maxLength`, choices `options`.

The first image renders each UTC day are free (10, or 100 on a paid plan),
templates and HTML together, then 1 credit each. Videos (2–15 seconds, MP4,
or MOV for transparent templates; `--matte #rrggbb` sets what sits behind a
transparent page in an MP4) cost 1 credit per started 5 seconds.

## Brands, characters and the asset library

Images and videos can follow a saved brand and reuse saved characters and
library files:

```bash
makemidas brands default                       # the brand's look and tone as text
makemidas image "our cold brew on a desk" --brand default --brand-logo
makemidas video "she waves at the camera" --character <id> -d 5
makemidas assets --q "product shot" --kind image
makemidas image "the same bottle on a beach" --ref asset:<id>
makemidas assets upload logo.png bottle.jpg --tag brand
makemidas image "our bottle, studio shot" --keep --tag product
makemidas assets keep <generationId>/2 --name "hero shot"
makemidas assets delete <id> --yes
```

`--brand <id|default>` adds the brand's guidelines to the prompt (and, for
images, its style pictures as references; `--brand-logo` also sends its
logo). `--character <id>` sends the character's pictures as references.
`--ref asset:<id>` uses a file from the asset library like a local one.
`--keep` on any generating command (and `get`, `render`, `compare`) also
keeps each finished result in the library, labeled with `--tag`; a full
library is a warning, not a failed command, since the result is paid for.

## Film projects

A film project turns a brief into a short film: a text model you choose
writes the script and a storyboard of shots, an image model draws each
shot's first frame, a video model animates it, a voiceover model reads the
narration and a music model scores it, and MakeMidas assembles the film.
Each paid stage runs only at a price you approve, so an agent can show the
price and ask before it spends.

```bash
# 1. Create it and write the storyboard (charged by the tokens it writes)
makemidas film new "A 20-second ad for our cold brew: a sleepy office wakes up" \
  --seconds 20 --aspect 9:16 --max-credits 40

# 2. Read the storyboard, change it if you like, then approve the frames
makemidas film get <id>
makemidas film update <id> --file shots.json      # optional
makemidas film approve <id> frames --quoted-credits <n> --wait

# 3. Check the frames, approve the clips, voiceover and music; it assembles
makemidas film approve <id> film --quoted-credits <n> --wait -o .

# Redo one piece, or take the pieces and cut it yourself
makemidas film redo <id> 2 clip --max-credits 40
makemidas film download <id> --pieces -o ./cut      # clips, audio, timeline.json

# Re-cut a finished film on this computer: word-by-word captions, slow push-ins
makemidas film edit <id> -o .                        # a HyperFrames project
cd film-<id8>-edit && npm run render                 # renders/film.mp4, free
```

- `approve`, `write` and `redo` need `--quoted-credits <n>` (the price `film
  get` shows) or `--max-credits <n>`; without either they print the price
  and exit 2. A changed price is refused (`price_changed`) and nothing is
  charged.
- Settings: `--text-model`, `--video-model`, `-r`, `--frame-model`,
  `--speech-model`, `--voice`, `--music-model <id|none>`, `--music-prompt`,
  `--transition cut|fade|crossfade`, `--clip-audio`, `--brand <id|none>`. After
  the film is approved only the voiceover model and voice can change.
- `--style social` writes a short vertical video to stop the scroll on
  TikTok, Reels or Shorts (9:16, about 15 seconds and subtitles on by
  default). `--subtitles on|off` burns the voiceover in as subtitles;
  `--title-card` and `--end-card` take `on`, `off` or a title for an
  animated card (1 credit per started 5 seconds, approved with the film);
  `--lower-thirds on` shows each speaker's name the first time they speak.
- Cast: `--characters <id,…>` (up to 4 saved characters). A shot with
  `"type": "talking"` and a `characterId` in the storyboard file has that
  character say its voiceover to camera, lip-synced by `--avatar-model`
  (priced per second of the line).
- With each storyboard the script model adds a self-check (the question the
  opening raises, the shot that pays it off, the one surprise); read it with
  `film get <id> --json` under `settings.storyboardCheck`.
- `--wait` follows the frames, the film and the assembly (`--timeout`,
  default 15 minutes); it polls the assembly every 8 seconds, which keeps the
  render moving. A paused project (out of credits) exits 4: top up, then
  `makemidas film resume <id>`.
- `film download` saves the film and, when it has subtitles, its `.srt`.
  `--pieces` saves every clip (`title-card`, `clip-<n>`, `end-card`),
  voiceover and the music with a `timeline.json` (start, duration and local
  file of each piece) for your own ffmpeg cut or an agent's. A talking clip
  already carries its line: use its sound or the voiceover, not both.
- `film edit` writes `film-<id8>-edit/`, a [HyperFrames](https://hyperframes.heygen.com)
  project of a finished film: the pieces under `assets/`, `kit.json` (the
  timeline, each voiceover's words and when each is heard) and an
  `index.html` that plays each shot with a slow push-in (a shot whose line
  runs long plays slower and holds its last frame instead of freezing),
  captions that pop in a few words at a time with the spoken word in gold,
  and the music under the voice. `npm run render` makes `renders/film.mp4`
  on your computer (Node.js 22+ and FFmpeg; nothing is charged); edit
  `index.html`, or ask your agent, to change captions, timing or the mix.
- The storyboard file for `film update --file` is a JSON list of shots (or
  `{ "shots": [...] }`), each with `prompt` and `duration`, and optionally
  `id` (keep a shot and its frame), `type` (`normal` or `talking`),
  `description`, `camera`, `voiceover`, `characterId` and `assetIds`.

## Credits

Every generation spends credits at the same prices as the website. Credits
come from a monthly plan or a one-time credit pack (`makemidas credits buy`
prints the links and prices). `makemidas models` shows the prices;
`--quoted-credits <n>` refuses to charge anything else.

An account that hasn't paid also gets 10 free credits on each day it signs in
on the website; no command claims them. They pay for Midas Lite images only
(1 credit each at 1K, no watermark) and are gone at midnight UTC.
`makemidas credits` shows what is left of them apart from the balance:

```bash
makemidas image "a paper boat on a pond" --resolution 1K \
  --model black-forest-labs/flux-2-klein-4b
```

Check a price before spending, with the same options as the real command
(nothing is charged, and it exits 0 even when the balance is short):

```bash
makemidas estimate video "the waves roll in" --duration 5 --audio
makemidas models google/gemini-omni-flash   # options, defaults, prices
```

```bash
makemidas estimate speech "Welcome back." --voice Kore
makemidas estimate transcribe interview.m4a
makemidas estimate upscale-video clip.mp4 --resolution 4K
```

Or price and run in one step: `--max-credits <n>` on any generating command
(`image`, `video`, `music`, `sfx`, `speech`, `transcribe`, `remove-bg`,
`upscale`, `upscale-video`, `avatar`, `compare`) estimates first and stops (exit 4, nothing charged) when the request costs
more than `n` or more than your balance. Otherwise it sends the estimated
request back at exactly the quoted price, with reference images and files
uploaded once. `compare` prices each model and quotes the total:

```bash
makemidas video "the waves roll in" --duration 5 --audio --max-credits 60
```

When the server can tell, errors end with a hint: try again later, change
the prompt (a safety filter refused it), or a cheaper `--model` that fits
your balance. With `--json` the same fields (`retryable`,
`requiresPromptRevision`, `suggestedModel`) stay in the error object.

## Sign-in and credentials

`auth login` opens MakeMidas in your browser, where you sign in and allow
"MakeMidas CLI" (OAuth with PKCE; the browser hands the result back to the
CLI on your own machine). Tokens are stored in
`~/.config/makemidas/credentials.json` (mode 0600; `%APPDATA%\makemidas` on
Windows). The access token lasts an hour and is refreshed automatically.
Disconnect the CLI any time in Settings → Connections.

For scripts and CI, create an API key in Settings → API keys and set
`MAKEMIDAS_API_KEY`.

Environment: `MAKEMIDAS_API_KEY`, `MAKEMIDAS_TOKEN` (an OAuth access token),
`MAKEMIDAS_BASE_URL` (server), `MAKEMIDAS_CONFIG_DIR`.

## Development

```bash
npm install
npm test          # node:test, runs the TypeScript sources directly
npm run build     # dist/cli.js
MAKEMIDAS_BASE_URL=http://localhost:4000 node dist/cli.js auth login
```

Node 20+ runs the built CLI; the tests need Node 23.6+ (type stripping).

License: MIT
