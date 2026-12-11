const SHORTCUT_GLYPHS = {
  general: '<rect x="10" y="20" width="44" height="26" rx="4"/><path d="M18 28h4M28 28h4M38 28h4M18 37h28"/>',
  audio:
    '<path d="M14 26h8l10-8v28l-10-8h-8z"/><path d="M40 24a12 12 0 0 1 0 16M46 18a20 20 0 0 1 0 28"/>',
  transition:
    '<path d="M12 22h34M38 16l8 6-8 6"/><path d="M52 42H18M26 36l-8 6 8 6"/>',
  output:
    '<rect x="10" y="16" width="32" height="24" rx="3"/><path d="M18 48h16M26 40v8M46 28h8M50 24l6 4-6 4"/>',
  title: '<path d="M16 18h32M32 18v24M22 46h20"/>',
  input: '<path d="M10 24h20v16H10zM30 28l12-6v20l-12-6"/><path d="M14 46h36"/>',
  overlay:
    '<rect x="10" y="24" width="26" height="18" rx="2"/><rect x="28" y="14" width="26" height="18" rx="2"/>',
  playlist: '<path d="M14 20h6M28 20h22M14 32h6M28 32h22M14 44h6M28 44h22"/>',
  scripting:
    '<path d="M22 20L10 32l12 12M42 20l12 12-12 12M36 14l-8 36"/>',
  replay:
    '<path d="M16 32a16 16 0 1 0 5-11M16 14v10h10"/><circle cx="32" cy="32" r="4"/>',
  ndi: '<circle cx="20" cy="20" r="6"/><circle cx="44" cy="20" r="6"/><circle cx="32" cy="44" r="6"/><path d="M24 26l6 12M40 26l-6 12M26 20h12"/>',
  omt: '<path d="M32 12v40M20 18l24 28M44 18L20 46"/>',
  ptz: '<rect x="18" y="24" width="20" height="16" rx="3"/><path d="M38 28l8-4v16l-8-4M10 18l6 6-6 6"/>',
  preset: '<path d="M20 12h24v40l-12-8-12 8z"/>',
  datasources:
    '<ellipse cx="32" cy="18" rx="14" ry="6"/><path d="M18 18v28c0 3 6 6 14 6s14-3 14-6V18M18 32c0 3 6 6 14 6s14-3 14-6"/>',
  browser:
    '<circle cx="32" cy="32" r="16"/><path d="M16 32h32M32 16c8 8 8 24 0 32M32 16c-8 8-8 24 0 32"/>'
};
// Generates the Stream Deck icon set from the glyphs the plugin already draws on keys.
//
//   node tools/marketplace/build-icons.mjs
//
// The glyph paths are parsed from crates/vmix-plugin/src/render.rs, so the action list
// icons, the key faces and what the plugin paints at runtime can never drift apart.
//
// Outputs into plugin/dev.mikanseilaboratory.vmix.sdPlugin/images:
//   plugin.png / plugin@2x.png        256 / 512  coloured, plugin icon
//   category.png / category@2x.png     28 /  56  monochrome, category icon
//   actions/<slug>.png / @2x.png       20 /  40  monochrome, action list icon
//   keys/<slug>.svg                    144       default key face
//
// Requires `sharp` (see tools/marketplace/package.json).

import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { imagesDir, parseActionKinds, parseGlyphs, root, slug } from "./lib.mjs";

const STROKE = "#FFFFFF";
const KEY_BG = "#1b1f27";

function glyphMarkup(glyph, { strokeWidth = 6, scale = 1, x = 0, y = 0 } = {}) {
  return `<g fill="none" stroke="${STROKE}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" transform="translate(${x} ${y}) scale(${scale})">${glyph}</g>`;
}

// Action list icon: 64×64 glyph box, monochrome white, transparent background.
function actionIconSvg(glyph) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${glyphMarkup(glyph)}</svg>`;
}

// Default key face: matches what render::key_image paints, minus the live colour bars.
function keyFaceSvg(glyph) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="${KEY_BG}"/>${glyphMarkup(glyph, { x: 40, y: 40 })}</svg>`;
}

// Stream Deck mark: a T-bar with preview on the left and program on the right.
function swatchMark({ bar = "#FFFFFF", preview = "#3cbe6c", program = "#e23b3b" } = {}) {
  return [
    `<polygon points="52,80 96,108 52,136" fill="${preview}"/>`,
    `<polygon points="192,80 148,108 192,136" fill="${program}"/>`,
    `<rect x="116" y="52" width="20" height="112" rx="10" fill="${bar}"/>`,
  ].join("");
}

function pluginIconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#252b36"/><stop offset="1" stop-color="#0c0e13"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8b6cff"/><stop offset="1" stop-color="#5b3dd6"/>
    </linearGradient>
    <clipPath id="tile"><rect width="256" height="256" rx="56"/></clipPath>
  </defs>
  <g clip-path="url(#tile)">
    <rect width="256" height="256" fill="url(#bg)"/>
    <rect y="228" width="256" height="28" fill="url(#accent)"/>
  </g>
  <rect x="0.75" y="0.75" width="254.5" height="254.5" rx="55.25" fill="none" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="1.5"/>
  ${swatchMark()}
</svg>`;
}

function categoryIconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <polygon points="10,20 26,32 10,44" fill="${STROKE}"/>
  <polygon points="54,20 38,32 54,44" fill="${STROKE}"/>
  <rect x="29" y="12" width="6" height="40" rx="3" fill="${STROKE}"/>
</svg>`;
}

async function writePng(svg, file, size) {
  await sharp(Buffer.from(svg), { density: 384 }).resize(size, size, { fit: "contain" }).png({ compressionLevel: 9 }).toFile(file);
}

async function main() {
  const glyphs = parseGlyphs();
  const actionKinds = parseActionKinds();
  if (!glyphs.size) throw new Error("no glyphs parsed from render.rs");
  if (!actionKinds.size) throw new Error("no actions parsed from actions.rs");

  const actionsDir = path.join(imagesDir, "actions");
  const keysDir = path.join(imagesDir, "keys");
  rmSync(actionsDir, { recursive: true, force: true });
  rmSync(keysDir, { recursive: true, force: true });
  mkdirSync(actionsDir, { recursive: true });
  mkdirSync(keysDir, { recursive: true });

  const written = new Set();
  for (const [uuid, kind] of actionKinds) {
    const glyph = glyphs.get(kind);
    if (!glyph) throw new Error(`no glyph for ActionKind::${kind} (${uuid})`);
    const name = slug(kind);
    if (written.has(name)) continue;
    written.add(name);
    await writePng(actionIconSvg(glyph), path.join(actionsDir, `${name}.png`), 20);
    await writePng(actionIconSvg(glyph), path.join(actionsDir, `${name}@2x.png`), 40);
    writeFileSync(path.join(keysDir, `${name}.svg`), keyFaceSvg(glyph));
    process.stdout.write(`  ${name}\n`);
  }
  for (const [category, glyph] of Object.entries(SHORTCUT_GLYPHS)) {
    const name = `shortcut-${category}`;
    await writePng(actionIconSvg(glyph), path.join(actionsDir, `${name}.png`), 20);
    await writePng(actionIconSvg(glyph), path.join(actionsDir, `${name}@2x.png`), 40);
    writeFileSync(path.join(keysDir, `${name}.svg`), keyFaceSvg(glyph));
  }

  await writePng(categoryIconSvg(), path.join(imagesDir, "category.png"), 28);
  await writePng(categoryIconSvg(), path.join(imagesDir, "category@2x.png"), 56);
  await writePng(pluginIconSvg(), path.join(imagesDir, "plugin.png"), 256);
  await writePng(pluginIconSvg(), path.join(imagesDir, "plugin@2x.png"), 512);

  console.log(`\n${written.size} action icons, category icon and plugin icon written to ${path.relative(root, imagesDir)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});


