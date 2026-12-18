<h1 align="center">MakeMidas CLI</h1>

<p align="center"><strong>Anuncios UGC, fotos de producto y videos cortos con IA desde tu terminal o tu agente de programación.</strong><br>
Un solo comando llega a Nano Banana, GPT Image, Seedream, FLUX, Seedance, Kling, Veo, Wan, Suno, Gemini TTS, Whisper y más, pagando con un único saldo de créditos de <a href="https://makemidas.com/?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_es">MakeMidas</a>.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@makemidas/cli"><img src="https://img.shields.io/npm/v/@makemidas/cli?label=npm&color=cb3837" alt="Versión en npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="Licencia MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933" alt="Node.js 20 o superior">
</p>

<p align="center"><a href="README.md">English</a> · <strong>Español</strong> · <a href="README.pt-BR.md">Português (Brasil)</a></p>

<p align="center">
  <a href="https://makemidas.com/showcase/ugc-ad-mug-v2.mp4"><img src="https://makemidas.com/showcase/ugc-ad-mug-v2-poster.webp" width="260" alt="Una joven sostiene un termo verde salvia frente a la cámara del teléfono y habla de él: un anuncio UGC vertical 9:16 hecho con MakeMidas"></a><br>
  <sub>Un anuncio UGC vertical hecho con tres comandos, <a href="#un-anuncio-ugc-en-tres-comandos">abajo</a> (clic para verlo).</sub>
</p>

> La referencia completa de comandos está en el [README en inglés](README.md#command-reference). La web de MakeMidas está en inglés y chino.

```bash
npm i -g @makemidas/cli       # o: npx @makemidas/cli …
makemidas auth login          # abre el navegador una vez
makemidas image "a lighthouse at dawn, film photo" --aspect 16:9
makemidas video "the waves roll in" --ref lighthouse.png --duration 5
```

## Por qué MakeMidas

- **Un saldo, muchos modelos.** Imagen, video, música, efectos de sonido, voz en off, transcripción y edición comparten un solo saldo de créditos. Sin una cuenta ni una clave por cada empresa de modelos.
- **Hecho para agentes.** Salida JSON (`--json`), códigos de salida con un solo significado cada uno y un `Idempotency-Key` en cada petición de pago, para que un agente pueda reintentar sin pagar dos veces.
- **El precio antes del gasto.** `makemidas estimate` cotiza cualquier petición gratis. `--max-credits <n>` se niega a gastar más de `n`. Si una generación falla, se devuelven sus créditos.
- **Los archivos quedan en tu proyecto**, listos para tu editor o tu propio corte con FFmpeg.
- **Lo gratuito se queda en tu equipo.** `frames`, `cut` y `captions` funcionan en local con FFmpeg y HyperFrames, sin coste.

## Un anuncio UGC en tres comandos

Trae una foto de la persona que presenta y una foto del producto. Los prompts van en inglés porque así los reciben los modelos:

```bash
# 1. La imagen fija: la persona sostiene tu producto, plano vertical de teléfono
makemidas image "Casual selfie-style photo for a UGC ad: the person from the first image holds the product from the second image up near her face and smiles at the camera. Bright, airy kitchen in soft daylight, vertical phone shot. Photorealistic." \
  --ref presenter.jpg --ref mug.jpg -m black-forest-labs/flux-3-image-klein --aspect 9:16 -o ugc

# 2. La frase, dicha como una creadora hablando a la cámara
makemidas speech "This mug kept my coffee hot all morning. Honestly? Game changer." \
  -m google/gemini-3.8-flash-lite-tts --voice Kore \
  --delivery "Casual and upbeat, like a creator talking to their phone camera" -o ugc

# 3. Sincroniza los labios de la imagen con la frase
makemidas avatar ugc/makemidas-<id>-1.png ugc/makemidas-<id>-1.wav \
  -m kwaivgi/kling-ai-avatar -r 720p --max-credits 60 \
  --direction "Talks to the camera like a creator filming a quick product review" -o ugc
```

Lo que costó el anuncio de arriba el 13-12-2026:

| Paso | Modelo | Créditos |
|---|---|---|
| Imagen fija (9:16) | FLUX 3 Klein | 5 |
| Voz en off (4,5 s) | Gemini 3.8 Flash Lite TTS | 1 |
| Video hablado (720p) | Kling AI Avatar | 50 |
| **Total** | | **56 créditos, unos 0,45–0,56 US$** |

Los paquetes dan entre 100 y 125 créditos por dólar. Los precios cambian con los modelos: ejecuta `makemidas estimate avatar <foto> <voz>` para ver el de hoy.

## Úsalo desde tu agente

| Dónde trabajas | Cómo conectarlo |
|---|---|
| Claude Code | `/plugin marketplace add makemidas-ai/skills` y luego `/plugin install makemidas@makemidas-skills` |
| Codex, Cursor, Gemini CLI y otros agentes que leen skills | `npx skills add makemidas-ai/skills` |
| OpenClaw | [`makemidas` en ClawHub](https://clawhub.ai/hypercube67-formal/makemidas) |
| ChatGPT | [Plugin de MakeMidas para ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6aee9d8fc1ec81919f9929fcdf6f24b8) |
| Claude, VS Code y cualquier cliente MCP | Servidor MCP remoto `https://makemidas.com/api/mcp` ([configuración por app](https://makemidas.com/developers?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_es)) |

Luego pídeselo en tu idioma:

```text
Usa MakeMidas para crear un anuncio UGC vertical 9:16 del producto en ./mug.jpg: una creadora joven lo sostiene y dice una frase sobre cómo mantiene el café caliente. Muéstrame el precio antes de gastar.
```

## Precios en breve

- Los paquetes empiezan en 10 US$ por 1.000 créditos; los planes mensuales dan más créditos por dólar ([precios](https://makemidas.com/pricing?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_es)).
- Una cuenta que aún no ha pagado recibe 10 créditos gratis cada día que entra en la web, para imágenes de Midas Lite.
- `makemidas models` lista el precio de cada modelo; `makemidas estimate …` cotiza una petición.

Licencia: MIT
