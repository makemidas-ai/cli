<h1 align="center">MakeMidas CLI</h1>

<p align="center"><strong>Anúncios UGC, fotos de produto e vídeos curtos com IA direto do seu terminal ou do seu agente de programação.</strong><br>
Um só comando chega ao Nano Banana, GPT Image, Seedream, FLUX, Seedance, Kling, Veo, Wan, Suno, Gemini TTS, Whisper e outros, pagando com um único saldo de créditos da <a href="https://makemidas.com/?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_pt-br">MakeMidas</a>.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@makemidas/cli"><img src="https://img.shields.io/npm/v/@makemidas/cli?label=npm&color=cb3837" alt="Versão no npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933" alt="Node.js 20 ou mais recente">
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.es.md">Español</a> · <strong>Português (Brasil)</strong></p>

<p align="center">
  <a href="https://makemidas.com/showcase/ugc-ad-mug-v2.mp4"><img src="https://makemidas.com/showcase/ugc-ad-mug-v2-poster.webp" width="260" alt="Uma jovem segura uma caneca térmica verde-sálvia diante da câmera do celular e fala sobre ela: um anúncio UGC vertical 9:16 feito com MakeMidas"></a><br>
  <sub>Um anúncio UGC vertical feito com três comandos, <a href="#um-anúncio-ugc-em-três-comandos">abaixo</a> (clique para assistir).</sub>
</p>

> A referência completa de comandos está no [README em inglês](README.md#command-reference). O site da MakeMidas está em inglês e chinês.

```bash
npm i -g @makemidas/cli       # ou: npx @makemidas/cli …
makemidas auth login          # abre o navegador uma vez
makemidas image "a lighthouse at dawn, film photo" --aspect 16:9
makemidas video "the waves roll in" --ref lighthouse.png --duration 5
```

## Por que MakeMidas

- **Um saldo, muitos modelos.** Imagem, vídeo, música, efeitos sonoros, locução, transcrição e edição usam o mesmo saldo de créditos. Nada de uma conta ou chave para cada empresa de modelos.
- **Feito para agentes.** Saída em JSON (`--json`), códigos de saída com um único significado cada e um `Idempotency-Key` em toda requisição paga, para o agente poder tentar de novo sem pagar duas vezes.
- **O preço antes do gasto.** `makemidas estimate` orça qualquer requisição de graça. `--max-credits <n>` se recusa a gastar mais que `n`. Se uma geração falhar, os créditos voltam.
- **Os arquivos ficam no seu projeto**, prontos para o seu editor ou o seu próprio corte no FFmpeg.
- **O que é gratuito roda no seu computador.** `frames`, `cut` e `captions` funcionam localmente com FFmpeg e HyperFrames, sem custo.

## Um anúncio UGC em três comandos

Traga uma foto de quem apresenta e uma foto do produto. Os prompts ficam em inglês, que é como os modelos os recebem:

```bash
# 1. A imagem: a pessoa segurando seu produto, enquadramento vertical de celular
makemidas image "Casual selfie-style photo for a UGC ad: the person from the first image holds the product from the second image up near her face and smiles at the camera. Bright, airy kitchen in soft daylight, vertical phone shot. Photorealistic." \
  --ref presenter.jpg --ref mug.jpg -m black-forest-labs/flux-3-image-klein --aspect 9:16 -o ugc

# 2. A fala, como uma criadora conversando com a câmera
makemidas speech "This mug kept my coffee hot all morning. Honestly? Game changer." \
  -m google/gemini-3.8-flash-lite-tts --voice Kore \
  --delivery "Casual and upbeat, like a creator talking to their phone camera" -o ugc

# 3. Sincroniza os lábios da imagem com a fala
makemidas avatar ugc/makemidas-<id>-1.png ugc/makemidas-<id>-1.wav \
  -m kwaivgi/kling-ai-avatar -r 720p --max-credits 60 \
  --direction "Talks to the camera like a creator filming a quick product review" -o ugc
```

Quanto custou o anúncio acima em 13/12/2026:

| Etapa | Modelo | Créditos |
|---|---|---|
| Imagem (9:16) | FLUX 3 Klein | 5 |
| Locução (4,5 s) | Gemini 3.8 Flash Lite TTS | 1 |
| Vídeo falado (720p) | Kling AI Avatar | 50 |
| **Total** | | **56 créditos, cerca de US$ 0,45–0,56** |

Os pacotes dão de 100 a 125 créditos por dólar. Os preços mudam com os modelos: rode `makemidas estimate avatar <foto> <voz>` para ver o de hoje.

## Use pelo seu agente

| Onde você trabalha | Como conectar |
|---|---|
| Claude Code | `/plugin marketplace add makemidas-ai/skills` e depois `/plugin install makemidas@makemidas-skills` |
| Codex, Cursor, Gemini CLI e outros agentes que leem skills | `npx skills add makemidas-ai/skills` |
| OpenClaw | [`makemidas` no ClawHub](https://clawhub.ai/hypercube67-formal/makemidas) |
| ChatGPT | [Plugin da MakeMidas para o ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6aee9d8fc1ec81919f9929fcdf6f24b8) |
| Claude, VS Code e qualquer cliente MCP | Servidor MCP remoto `https://makemidas.com/api/mcp` ([configuração por app](https://makemidas.com/developers?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_pt-br)) |

Depois é só pedir em português:

```text
Use a MakeMidas para criar um anúncio UGC vertical 9:16 do produto em ./mug.jpg: uma criadora jovem segura a caneca e diz uma frase sobre manter o café quente. Mostre o preço antes de gastar.
```

## Preços em resumo

- Os pacotes começam em US$ 10 por 1.000 créditos; os planos mensais dão mais créditos por dólar ([preços](https://makemidas.com/pricing?utm_source=github&utm_medium=readme&utm_campaign=cli&utm_content=readme_pt-br)).
- Uma conta que ainda não pagou ganha 10 créditos grátis a cada dia em que entra no site, para imagens do Midas Lite.
- `makemidas models` lista o preço de cada modelo; `makemidas estimate …` orça uma requisição.

Licença: MIT
