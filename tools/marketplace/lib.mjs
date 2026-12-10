// Shared parsing and artwork helpers for the Marketplace asset scripts.
//
// Glyph paths are read from crates/vmix-plugin/src/render.rs so that every generated
// icon comes from the same source as what the plugin paints on a key at runtime.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const pluginDir = path.join(root, "plugin/dev.mikanseilaboratory.vmix.sdPlugin");
export const imagesDir = path.join(pluginDir, "images");

export const PALETTE = {
  ink: "#0b0c10",
  panel: "#14161c",
  key: "#1b1f27",
  text: "#f4f6fb",
  muted: "#b9c0cf",
  accent: "#8b6cff",
  program: "#e23b3b",
  preview: "#3cbe6c",
  amber: "#f0a33a",
  blue: "#4aa8ff",
};

export const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const slug = (kind) => kind.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

export function parseGlyphs() {
  const source = readFileSync(path.join(root, "crates/vmix-plugin/src/render.rs"), "utf8");
  const start = source.indexOf("fn icon_path");
  if (start < 0) throw new Error("icon_path not found in render.rs");
  const rest = source.slice(start);
  const end = rest.indexOf("\n}\n");
  const block = rest.slice(0, end < 0 ? undefined : end);
  const re = /ActionKind::(\w+)(?:\s*\|\s*ActionKind::(\w+))?\s*=>\s*\{?\s*r#"([\s\S]*?)"#/g;
  const glyphs = new Map();
  for (const match of block.matchAll(re)) {
    for (const kind of [match[1], match[2]]) if (kind) glyphs.set(kind, match[3].trim());
  }
  if (!glyphs.size) throw new Error("no glyphs parsed from render.rs");
  return glyphs;
}

export function parseActionKinds() {
  const source = readFileSync(path.join(root, "crates/vmix-plugin/src/actions.rs"), "utf8");
  const re =
    /vmix_(?:key|dial)!\(\s*\w+,\s*"(dev\.mikanseilaboratory\.vmix\.[\w-]+)",\s*ActionKind::(\w+)\s*\)/g;
  const map = new Map();
  for (const match of source.matchAll(re)) map.set(match[1], match[2]);
  if (!map.size) throw new Error("no actions parsed from actions.rs");
  return map;
}

export function glyphMarkup(glyph, { stroke = "#FFFFFF", strokeWidth = 6, x = 0, y = 0, scale = 1 } = {}) {
  return `<g fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" transform="translate(${x} ${y}) scale(${scale})">${glyph}</g>`;
}

// One Stream Deck key as the plugin draws it: dark face, white glyph, coloured bottom bar.
export function keyFace({
  glyph,
  x = 0,
  y = 0,
  size = 96,
  bar = null,
  barHeight = 22,
  label = null,
  labelColor = "#FFFFFF",
  glyphScale = 1,
}) {
  const radius = size * 0.14;
  const inset = size * 0.19;
  const glyphSize = size - inset * 2;
  const scale = (glyphSize / 64) * glyphScale;
  const parts = [
    `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="${PALETTE.key}"/>`,
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${radius}" fill="none" stroke="#ffffff" stroke-opacity="0.06"/>`,
  ];
  if (glyph) parts.push(glyphMarkup(glyph, { x: x + inset, y: y + inset, scale }));
  if (bar) {
    const by = y + size - barHeight;
    parts.push(
      `<path d="M${x} ${by} H${x + size} V${y + size - radius} A${radius} ${radius} 0 0 1 ${x + size - radius} ${y + size} H${x + radius} A${radius} ${radius} 0 0 1 ${x} ${y + size - radius} Z" fill="${bar}"/>`,
    );
  }
  if (label) {
    parts.push(
      `<text x="${x + size / 2}" y="${y + size - barHeight / 2 + 6}" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="${Math.round(size * 0.15)}" font-weight="700" fill="${labelColor}">${label}</text>`,
    );
  }
  return parts.join("");
}

// Stream Deck XL shell: 8 x 4 keys.
export function streamDeckXl(keys, { x = 0, y = 0, key = 96, gap = 14, bezel = 34 } = {}) {
  const cols = 8;
  const rows = 4;
  const width = cols * key + (cols - 1) * gap + bezel * 2;
  const height = rows * key + (rows - 1) * gap + bezel * 2;
  const radius = 30;
  const parts = [
    `<rect x="${x}" y="${y + 10}" width="${width}" height="${height}" rx="${radius}" fill="#05060a" opacity="0.55"/>`,
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="url(#deckBody)"/>`,
    `<rect x="${x + 0.75}" y="${y + 0.75}" width="${width - 1.5}" height="${height - 1.5}" rx="${radius - 0.75}" fill="none" stroke="#ffffff" stroke-opacity="0.10"/>`,
  ];
  keys.forEach((face, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    parts.push(
      keyFace({
        ...face,
        x: x + bezel + col * (key + gap),
        y: y + bezel + row * (key + gap),
        size: key,
      }),
    );
  });
  return { markup: parts.join(""), width, height };
}

// Defs shared by the device artwork.
export const deckDefs = `<defs>
  <linearGradient id="deckBody" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#20242c"/><stop offset="0.5" stop-color="#15181e"/><stop offset="1" stop-color="#0d0f14"/>
  </linearGradient>
</defs>`;

// Text helpers.
export const type = {
  eyebrow: (x, y, text, color = PALETTE.accent) =>
    `<text x="${x}" y="${y}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="7" fill="${color}">${esc(text)}</text>`,
  h1: (x, y, text, size = 104, color = PALETTE.text) =>
    `<text x="${x}" y="${y}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="${size}" font-weight="700" fill="${color}">${esc(text)}</text>`,
  h2: (x, y, text, size = 46, color = PALETTE.text) =>
    `<text x="${x}" y="${y}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="${size}" font-weight="600" fill="${color}">${esc(text)}</text>`,
  body: (x, y, text, size = 30, color = PALETTE.muted) =>
    `<text x="${x}" y="${y}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="${size}" font-weight="400" fill="${color}">${esc(text)}</text>`,
  bullet: (x, y, text, size = 30) =>
    `<circle cx="${x}" cy="${y - 10}" r="5" fill="${PALETTE.accent}"/>` +
    `<text x="${x + 26}" y="${y}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="${size}" font-weight="400" fill="${PALETTE.muted}">${esc(text)}</text>`,
};

export function frame(width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${deckDefs}${body}</svg>`;
}
