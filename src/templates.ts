import { readFile } from 'node:fs/promises';
import type { Api, RenderInput, SavedTemplateInput, Template, TemplateValue } from './api.ts';
import {
  type DeleteOptions,
  type Globals,
  type SaveOptions,
  type WaitOptions,
  askYesNo,
  report,
  keepOutputs,
  saveOutputs,
  waitFor,
} from './commands.ts';
import { CliError, EXIT } from './errors.ts';
import { formatBytes, log, print, printJson } from './output.ts';

/*
 * HTML templates (quote cards, OG images, lower thirds, title cards…), your
 * own HTML and CSS rendered to an image or a CSS-animated video, templates
 * you save with fill-in fields, and the asset library's uploads.
 */

const CATEGORIES = ['social', 'web', 'promo', 'video', 'custom'];

function need(value: string | undefined, usage: string): string {
  if (!value?.trim()) {
    throw new CliError(`Give ${usage}.`, EXIT.USAGE, 'usage');
  }
  return value.trim();
}

/** A file's text; `-` reads stdin. */
export async function readText(path: string, what: string): Promise<string> {
  if (path === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }
  try {
    return await readFile(path, 'utf8');
  } catch {
    throw new CliError(`Can't read ${what} ${path}`, EXIT.USAGE, 'invalid_file');
  }
}

function fieldLine(field: Template['fields'][number]): string {
  const extra = [
    field.type,
    field.options?.length ? `one of ${field.options.join('|')}` : '',
    field.maxLength ? `max ${field.maxLength}` : '',
    field.backgrounds?.length ? `or background:${field.backgrounds.join('|')}` : '',
    field.brand ? `brand: ${field.brand}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const fallback = field.default ? `  default: ${JSON.stringify(field.default)}` : '';
  return `  --set ${field.id}=…  ${field.label} (${extra})${fallback}`;
}

// ---------------------------------------------------------------- listing

export async function templatesList(
  api: Api,
  g: Globals,
  category?: string
): Promise<void> {
  if (category && !CATEGORIES.includes(category)) {
    throw new CliError(
      `The category must be ${CATEGORIES.join(', ')}.`,
      EXIT.USAGE,
      'usage'
    );
  }
  const { templates, quota } = await api.templates(category);
  if (g.json) return printJson({ templates, quota });
  for (const t of templates) {
    const sizes = t.saved && t.canvas
      ? `${t.canvas.width}x${t.canvas.height}`
      : t.sizes.map((s) => s.id).join(',');
    const video = t.video ? ` · video ${t.video.formats.join('/')}` : '';
    print(`${t.id.padEnd(24)} ${t.category.padEnd(7)} ${sizes}${video}  ${t.name}`);
  }
  log(
    `${quota.freeLeft} of ${quota.freePerDay} free images left today (UTC), then ${quota.creditsPerImage} credit each. Fields: makemidas template <id>`
  );
}

export async function templateShow(
  api: Api,
  g: Globals,
  id: string | undefined
): Promise<void> {
  const template = await api.template(need(id, 'a template id: `makemidas template <id>`'));
  if (g.json) return printJson(template);
  print(`${template.name} (${template.id}) · ${template.category}`);
  if (template.description) print(template.description);
  const sizes = template.saved && template.canvas
    ? `${template.canvas.width}x${template.canvas.height} (any --width/--height)`
    : template.sizes.map((s) => `${s.id} ${s.width}x${s.height}`).join(', ');
  print(`Sizes: ${sizes}${template.transparent ? ' · transparent' : ''}`);
  if (template.video) {
    print(
      `Video: ${template.video.minSeconds}-${template.video.maxSeconds} s (default ${template.video.defaultSeconds}), ${template.video.formats.join(' or ')}, 1 credit per started ${template.video.creditsPerSeconds} s`
    );
  }
  print('Fields:');
  for (const field of template.fields) print(fieldLine(field));
  print(
    `Render: makemidas render ${template.id} --set <field>=<value>${template.video ? ' [--video]' : ''}`
  );
}

// ---------------------------------------------------------------- render

/** Upload local images named in `--set` to the asset library. */
async function uploadFieldFiles(
  api: Api,
  files: Record<string, string>
): Promise<Record<string, TemplateValue>> {
  const values: Record<string, TemplateValue> = {};
  for (const [field, path] of Object.entries(files)) {
    log(`Uploading ${path} to your asset library…`);
    const { asset } = await api.uploadAsset(path);
    values[field] = { assetId: asset.id };
  }
  return values;
}

export interface RenderRequest {
  input: RenderInput;
  /** Local images to upload for image fields. */
  files?: Record<string, string>;
  video: boolean;
}

/** Render a template or a page; save the image or video and report it. */
export async function render(
  api: Api,
  g: Globals,
  request: RenderRequest,
  save: SaveOptions,
  wait: WaitOptions
): Promise<void> {
  const uploaded = request.files ? await uploadFieldFiles(api, request.files) : {};
  const input: RenderInput = Object.keys(uploaded).length
    ? { ...request.input, values: { ...request.input.values, ...uploaded } }
    : request.input;
  log(request.video ? 'Rendering the video…' : 'Rendering…');
  const result = request.video ? await api.videoRender(input) : await api.render(input);
  let generation = result.generation;
  if (generation.status === 'running' && wait.wait) {
    generation = await waitFor(api, generation, wait.timeoutMin);
  }
  const files = await saveOutputs(api, generation, save);
  const kept = save.keep ? await keepOutputs(api, generation, save) : undefined;
  if (!g.json && result.quota) {
    log(
      result.credits
        ? `${result.credits} credit (no free renders left today).`
        : `Free: ${result.quota.freeLeft} of ${result.quota.freePerDay} free renders left today.`
    );
  }
  report(g, generation, files, undefined, kept);
}

/** `makemidas render <templateId> --set …`. */
export function templateRender(
  templateId: string | undefined,
  values: Record<string, TemplateValue>,
  options: Omit<RenderInput, 'templateId' | 'values' | 'html'>,
  brandId: string | null | undefined
): RenderInput {
  return {
    templateId: need(templateId, 'a template id: `makemidas render quote-card --set quote="…"`'),
    ...(Object.keys(values).length ? { values } : {}),
    ...(brandId !== undefined ? { brandId } : {}),
    ...options,
  };
}

/** `makemidas html <page.html>`: your own page, no template. */
export async function htmlRender(
  file: string | undefined,
  css: string | undefined,
  transparent: boolean,
  options: Omit<RenderInput, 'templateId' | 'values' | 'html'>
): Promise<RenderInput> {
  const html = await readText(
    need(file, 'an HTML file (or - for stdin): `makemidas html page.html`'),
    'the page'
  );
  if (!html.trim()) throw new CliError('The page is empty.', EXIT.USAGE, 'usage');
  return {
    html,
    ...(css ? { css: await readText(css, 'the stylesheet') } : {}),
    ...(transparent ? { transparent: true } : {}),
    ...options,
  };
}

// ---------------------------------------------------------------- saved templates

/** Ask before deleting, as `makemidas delete` does. */
async function confirmDelete(
  opts: DeleteOptions,
  what: string,
  note: string
): Promise<void> {
  if (opts.yes) return;
  if (!opts.interactive) {
    throw new CliError(
      `Deleting ${what} can't be undone. Run again with --yes to confirm.`,
      EXIT.USAGE,
      'confirmation_required'
    );
  }
  const confirm = opts.confirm ?? askYesNo;
  if (!(await confirm(`Delete ${what} for good? ${note}`))) {
    throw new CliError('Not deleted.', EXIT.USAGE, 'cancelled');
  }
}

export interface TemplateFiles {
  html?: string;
  css?: string;
  fields?: string;
}

/** The body of `template save|update`, read from the files given. */
export async function savedTemplateInput(
  files: TemplateFiles,
  rest: Omit<SavedTemplateInput, 'html' | 'css' | 'fields'>
): Promise<SavedTemplateInput> {
  const input: SavedTemplateInput = { ...rest };
  if (files.html) input.html = await readText(files.html, 'the page');
  if (files.css) input.css = await readText(files.css, 'the stylesheet');
  if (files.fields) {
    let fields: unknown;
    try {
      fields = JSON.parse(await readText(files.fields, 'the fields file'));
    } catch (error) {
      if (error instanceof CliError) throw error;
      throw new CliError(`${files.fields} is not valid JSON.`, EXIT.USAGE, 'invalid_file');
    }
    const list = Array.isArray(fields) ? fields : (fields as { fields?: unknown })?.fields;
    if (!Array.isArray(list)) {
      throw new CliError(
        `${files.fields} must hold a list of fields (or { "fields": [...] }).`,
        EXIT.USAGE,
        'invalid_file'
      );
    }
    input.fields = list;
  }
  return input;
}

function showSaved(g: Globals, template: Template, verb: string): void {
  if (g.json) return printJson(template);
  print(`${verb} ${template.name} (${template.id}), ${template.fields.length} field${template.fields.length === 1 ? '' : 's'}.`);
  print(`Render: makemidas render ${template.id}${template.fields.map((f) => ` --set ${f.id}=…`).join('')}`);
}

export async function templateSave(
  api: Api,
  g: Globals,
  input: SavedTemplateInput
): Promise<void> {
  if (!input.html) {
    throw new CliError(
      'Give the page: `makemidas template save page.html --name "Launch card"`.',
      EXIT.USAGE,
      'usage'
    );
  }
  if (!input.name) {
    throw new CliError('Name it with --name.', EXIT.USAGE, 'usage');
  }
  showSaved(g, await api.saveTemplate(input), 'Saved');
}

export async function templateUpdate(
  api: Api,
  g: Globals,
  id: string | undefined,
  input: SavedTemplateInput
): Promise<void> {
  const templateId = need(id, 'a saved template id: `makemidas template update <id> page.html`');
  if (!Object.keys(input).length) {
    throw new CliError(
      'Say what to change: a page file, --css, --fields, --name, --description, --width and --height.',
      EXIT.USAGE,
      'usage'
    );
  }
  showSaved(g, await api.updateTemplate(templateId, input), 'Updated');
}

export async function templateDelete(
  api: Api,
  g: Globals,
  id: string | undefined,
  opts: DeleteOptions
): Promise<void> {
  const templateId = need(id, 'a saved template id: `makemidas template delete <id>`');
  await confirmDelete(opts, `the template ${templateId}`, 'Images made from it stay.');
  await api.deleteTemplate(templateId);
  if (g.json) printJson({ id: templateId, deleted: true });
  else print(`Deleted template ${templateId}.`);
}

// ---------------------------------------------------------------- assets

export async function assetUpload(
  api: Api,
  g: Globals,
  sources: string[],
  opts: { name?: string; tags: string[] }
): Promise<void> {
  if (!sources.length) {
    throw new CliError(
      'Give one or more files or links: `makemidas assets upload logo.png`.',
      EXIT.USAGE,
      'usage'
    );
  }
  if (opts.name && sources.length > 1) {
    throw new CliError('--name goes with one file.', EXIT.USAGE, 'usage');
  }
  const saved = [];
  for (const source of sources) {
    log(`Uploading ${source}…`);
    const result = await api.uploadAsset(source, opts);
    saved.push(result);
    if (!g.json) {
      print(
        `${result.asset.id}  ${result.asset.kind.padEnd(5)}  ${formatBytes(result.asset.size).padStart(8)}  ${result.asset.name}${result.deduped ? '  (already kept)' : ''}`
      );
    }
  }
  if (g.json) printJson({ assets: saved.map((s) => ({ ...s.asset, deduped: s.deduped })) });
  else log('Use one with --ref asset:<id>, or in a template with --set <field>=asset:<id>.');
}

/**
 * `assets keep <id>[/<n>]…`: keep finished outputs of your generations in
 * the library (every finished output of a generation without `/<n>`; `n`
 * counts from 1 like the saved file names).
 */
export async function assetKeep(
  api: Api,
  g: Globals,
  refs: string[],
  opts: { name?: string; tags: string[] }
): Promise<void> {
  if (!refs.length) {
    throw new CliError(
      'Give one or more generation ids: `makemidas assets keep <id>[/<n>]`.',
      EXIT.USAGE,
      'usage'
    );
  }
  const picks: { id: string; index: number }[] = [];
  for (const ref of refs) {
    const match = /^(?:generation:)?([^/\s]+?)(?:[/.](\d+))?$/.exec(ref);
    if (!match) {
      throw new CliError(`Not a generation id: ${ref}`, EXIT.USAGE, 'usage');
    }
    const [, id, n] = match;
    if (n !== undefined) {
      if (Number(n) < 1) {
        throw new CliError(`Outputs count from 1: ${ref}`, EXIT.USAGE, 'usage');
      }
      picks.push({ id, index: Number(n) - 1 });
      continue;
    }
    const generation = await api.generation(id);
    const done = generation.outputs.flatMap((output, index) =>
      output.status === 'done' ? [{ id, index }] : []
    );
    if (!done.length) {
      throw new CliError(
        `${id} has no finished output to keep (${generation.status}).`,
        EXIT.NOT_READY,
        'not_ready'
      );
    }
    picks.push(...done);
  }
  if (opts.name && picks.length > 1) {
    throw new CliError('--name goes with one output.', EXIT.USAGE, 'usage');
  }
  const saved = [];
  for (const pick of picks) {
    const result = await api.keepGeneration(pick.id, pick.index, opts);
    saved.push({ ...pick, ...result });
    if (!g.json) {
      print(
        `${result.asset.id}  ${result.asset.kind.padEnd(5)}  ${formatBytes(result.asset.size).padStart(8)}  ${result.asset.name}${result.deduped ? '  (already kept)' : ''}`
      );
    }
  }
  if (g.json) {
    printJson({
      assets: saved.map((s) => ({
        ...s.asset,
        deduped: s.deduped,
        generationId: s.id,
        index: s.index,
      })),
    });
  } else {
    log('Use one with --ref asset:<id>, or in a template with --set <field>=asset:<id>.');
  }
}

export async function assetDelete(
  api: Api,
  g: Globals,
  id: string | undefined,
  opts: DeleteOptions
): Promise<void> {
  const assetId = need(id, 'an asset id: `makemidas assets delete <id>`');
  await confirmDelete(opts, `the asset ${assetId}`, 'Generations made with it stay.');
  await api.deleteAsset(assetId);
  if (g.json) printJson({ id: assetId, deleted: true });
  else print(`Deleted asset ${assetId}.`);
}
