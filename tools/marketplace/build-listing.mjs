// Generates the Marketplace listing images.
//
//   node tools/marketplace/build-listing.mjs
//
// Writes into marketplace/:
//   app-icon-288.png              product icon for the listing
//   thumbnail-1920x960.png        listing thumbnail
//   gallery-1..3-1920x960.png     listing gallery
//
// The device and key artwork is drawn here from the same glyphs the plugin uses at runtime,
// so a listing never shows a key the plugin cannot draw. The photographic backdrops come
// from tools/marketplace/backdrop and are combined, never replaced, by that artwork.
//
// Requires `sharp` (see tools/marketplace/package.json).

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  PALETTE,
  frame,
  glyphMarkup,
  keyFace,
  parseActionKinds,
  parseGlyphs,
  root,
  slug,
  streamDeckXl,
  type,
} from "./lib.mjs";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const outDir = path.join(root, "marketplace");

const W = 1920;
const H = 960;

const glyphs = parseGlyphs();
const kinds = parseActionKinds();
const bySlug = new Map([...kinds.values()].map((kind) => [slug(kind), kind]));
const glyphFor = (name) => {
  const kind = bySlug.get(name);
  if (!kind) throw new Error(`unknown action ${name}`);
  return glyphs.get(kind);
};

// A believable vMix show layout, keyed to actions the plugin really has.
const DECK = [
  { name: "program", label: "PGM", bar: PALETTE.program },
  { name: "preview", label: "PVW", bar: PALETTE.preview },
  { name: "transition", label: "CUT", bar: PALETTE.amber },
  { name: "fade-to-black", label: "FTB", bar: PALETTE.amber },
  { name: "recording", label: "REC", bar: PALETTE.program },
  { name: "streaming", label: "LIVE", bar: PALETTE.program },
  { name: "snapshot", label: "SNAP", bar: null },
  { name: "overlay", label: "OVL", bar: PALETTE.blue },

  { name: "title", label: "TITLE", bar: null },
  { name: "playlist", label: "LIST", bar: null },
  { name: "browser", label: "WEB", bar: null },
  { name: "script", label: "SCRIPT", bar: null },
  { name: "preset", label: "PRESET", bar: null },
  { name: "ptz", label: "PTZ", bar: null },
  { name: "replay", label: "REPLAY", bar: PALETTE.amber },
  { name: "replay-event", label: "EVENT", bar: null },

  { name: "mute", label: "MUTE", bar: PALETTE.program },
  { name: "solo", label: "SOLO", bar: PALETTE.preview },
  { name: "gain", label: "GAIN", bar: null },
  { name: "headphones", label: "PHONES", bar: null },
  { name: "mixer", label: "MIX", bar: null },
  { name: "rate", label: "RATE", bar: null },
  { name: "position", label: "POS", bar: null },
  { name: "go", label: "GO", bar: PALETTE.preview },

  { name: "countdown", label: "COUNT", bar: null },
  { name: "quick-play", label: "QP", bar: null },
  { name: "restart", label: "REST", bar: null },
  { name: "loop", label: "LOOP", bar: null },
  { name: "data-source", label: "DATA", bar: null },
  { name: "shortcut", label: "FUNC", bar: null },
  { name: "raw", label: "RAW", bar: null },
  { name: "volume", label: "VOL", bar: PALETTE.accent },
];

const faces = DECK.map(({ name, label, bar }) => ({
  glyph: glyphFor(name),
  bar,
  label,
  labelColor: "#FFFFFF",
}));

// Backgrounds are drawn here rather than loaded from an image file: the listing media has to be
// produced by this repository, so nothing in it comes from an outside source.
function backdropSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#141a24"/>
      <stop offset="0.55" stop-color="#0f141c"/>
      <stop offset="1" stop-color="#090c11"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.74" cy="0.34" r="0.58">
      <stop offset="0" stop-color="${PALETTE.accent}" stop-opacity="0.26"/>
      <stop offset="1" stop-color="${PALETTE.accent}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M48 0H0V48" fill="none" stroke="#ffffff" stroke-opacity="0.05" stroke-width="1"/>
    </pattern>
    <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000000" stop-opacity="0.30"/>
      <stop offset="0.55" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.55"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#grid)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <rect width="${W}" height="${H}" fill="url(#vignette)"/>
</svg>`;
}

async function backdrop(_name) {
  return sharp(Buffer.from(backdropSvg())).resize(W, H).png().toBuffer();
}

function shade(opacity = 0.35) {
  return `<rect width="${W}" height="${H}" fill="${PALETTE.ink}" opacity="${opacity}"/>`;
}

function leftScrim() {
  return `<defs><linearGradient id="scrim" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${PALETTE.ink}" stop-opacity="0.97"/>
    <stop offset="0.55" stop-color="${PALETTE.ink}" stop-opacity="0.86"/>
    <stop offset="1" stop-color="${PALETTE.ink}" stop-opacity="0"/>
  </linearGradient></defs><rect width="${W}" height="${H}" fill="url(#scrim)"/>`;
}

function chips(x, y, items) {
  let cursor = x;
  const parts = [];
  for (const item of items) {
    const width = item.length * 15 + 44;
    parts.push(
      `<rect x="${cursor}" y="${y}" width="${width}" height="52" rx="26" fill="#ffffff" fill-opacity="0.08" stroke="#ffffff" stroke-opacity="0.14"/>`,
    );
    parts.push(
      `<text x="${cursor + width / 2}" y="${y + 34}" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="24" font-weight="600" fill="${PALETTE.muted}">${item}</text>`,
    );
    cursor += width + 14;
  }
  return parts.join("");
}


function vignette() {
  return `<defs><radialGradient id="vig" cx="0.5" cy="0.5" r="0.78">
    <stop offset="0.55" stop-color="#000000" stop-opacity="0"/>
    <stop offset="1" stop-color="#000000" stop-opacity="0.55"/>
  </radialGradient></defs><rect width="${W}" height="${H}" fill="url(#vig)"/>`;
}

function device(x, y, keySize, gap, bezel) {
  const deck = streamDeckXl(faces, { x, y, key: keySize, gap, bezel });
  return deck.markup;
}

// ---------------------------------------------------------------- thumbnail

function thumbnailOverlay() {
  return frame(
    W,
    H,
    [
      leftScrim(),
      `<rect x="0" y="0" width="${W}" height="10" fill="url(#topLine)"/>`,
      type.eyebrow(112, 236, "STREAM DECK PLUGIN"),
      type.h1(108, 372, "vMix Remote", 116),
      type.body(112, 448, "Control any vMix instance from your Stream Deck.", 38),
      type.bullet(114, 556, "Any number of vMix servers on one deck"),
      type.bullet(114, 612, "Keys light up with live program, preview and overlay state"),
      type.bullet(114, 668, "Dials for volume, gain, mixer, replay and playback speed", 30),
      chips(112, 726, ["Windows", "macOS", "Stream Deck XL", "Stream Deck +"]),
      device(1000, 268, 86, 12, 32),
      vignette(),
    ].join(""),
  );
}

// ---------------------------------------------------------------- gallery 1

function galleryProgramOverlay() {
  return frame(
    W,
    H,
    [
      shade(0.42),
      leftScrim(),
      type.eyebrow(112, 214, "PROGRAM & PREVIEW"),
      type.h1(108, 320, "Switch with confidence", 76),
      type.body(112, 392, "Every key shows what vMix is doing right now.", 34),
      type.bullet(114, 496, "Red bar: this input is on program"),
      type.bullet(114, 552, "Green bar: this input is on preview"),
      type.bullet(114, 608, "Amber and blue: transitions, replay, overlays"),
      type.body(112, 720, "State follows vMix, whichever deck or operator changed it.", 28, "#8f97a8"),
      device(980, 300, 78, 11, 30),
      vignette(),
    ].join(""),
  );
}

// ---------------------------------------------------------------- gallery 2

function dialCells() {
  const cells = [
    { glyph: "volume", label: "Master volume", value: "-6.0 dB", fill: 0.72 },
    { glyph: "headphones", label: "Headphones", value: "-12.0 dB", fill: 0.48 },
    { glyph: "gain", label: "Input gain", value: "+3.0 dB", fill: 0.63 },
    { glyph: "replay-speed", label: "Replay speed", value: "0.50x", fill: 0.35 },
  ];
  const x0 = 128;
  const y0 = 430;
  const cellW = 396;
  const parts = [];
  cells.forEach((cell, index) => {
    const x = x0 + index * cellW;
    parts.push(`<rect x="${x}" y="${y0}" width="${cellW - 18}" height="300" rx="26" fill="#101218" stroke="#ffffff" stroke-opacity="0.10"/>`);
    parts.push(glyphMarkup(glyphFor(cell.glyph), { x: x + 28, y: y0 + 30, scale: 0.9 }));
    parts.push(
      `<text x="${x + 118}" y="${y0 + 74}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="28" font-weight="600" fill="${PALETTE.text}">${cell.label}</text>`,
    );
    parts.push(
      `<text x="${x + 118}" y="${y0 + 122}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="40" font-weight="700" fill="${PALETTE.accent}">${cell.value}</text>`,
    );
    const barY = y0 + 210;
    parts.push(`<rect x="${x + 28}" y="${barY}" width="${cellW - 74}" height="16" rx="8" fill="#ffffff" fill-opacity="0.10"/>`);
    parts.push(`<rect x="${x + 28}" y="${barY}" width="${(cellW - 74) * cell.fill}" height="16" rx="8" fill="${PALETTE.accent}"/>`);
    parts.push(`<circle cx="${x + 28 + (cellW - 74) * cell.fill}" cy="${barY + 8}" r="16" fill="#ffffff"/>`);
  });
  return parts.join("");
}

function galleryDialsOverlay() {
  return frame(
    W,
    H,
    [
      shade(0.55),
      `<defs><linearGradient id="dialScrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${PALETTE.ink}" stop-opacity="0.85"/>
        <stop offset="0.62" stop-color="${PALETTE.ink}" stop-opacity="0.35"/>
        <stop offset="1" stop-color="${PALETTE.ink}" stop-opacity="0.9"/>
      </linearGradient></defs>`,
      `<rect width="${W}" height="${H}" fill="url(#dialScrim)"/>`,
      type.eyebrow(112, 214, "STREAM DECK +"),
      type.h1(108, 320, "Dials that read back", 76),
      type.body(112, 388, "Turn a knob, see the exact value on the strip.", 34),
      dialCells(),
      type.body(112, 856, "Volume, headphones, gain, mixer sends, rate, replay speed and position.", 28, "#8f97a8"),
      vignette(),
    ].join(""),
  );
}

// ---------------------------------------------------------------- gallery 3

function functionGrid() {
  const names = [
    "program",
    "preview",
    "transition",
    "overlay",
    "recording",
    "streaming",
    "replay",
    "replay-event",
    "title",
    "playlist",
    "mute",
    "solo",
    "mixer",
    "countdown",
    "preset",
    "shortcut",
  ];
  const labels = ["PGM", "PVW", "CUT", "OVL", "REC", "LIVE", "RPL", "EVNT", "TITLE", "LIST", "MUTE", "SOLO", "MIX", "COUNT", "SAVE", "FUNC"];
  const parts = [];
  const x0 = 1054;
  const y0 = 226;
  const size = 108;
  const gap = 18;
  names.forEach((name, index) => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    parts.push(
      keyFace({
        glyph: glyphFor(name),
        x: x0 + col * (size + gap),
        y: y0 + row * (size + gap),
        size,
        label: labels[index],
        bar: row === 0 ? [PALETTE.program, PALETTE.preview, PALETTE.amber, PALETTE.blue][col] : null,
      }),
    );
  });
  return parts.join("");
}

function galleryFunctionsOverlay() {
  return frame(
    W,
    H,
    [
      shade(0.62),
      leftScrim(),
      type.eyebrow(112, 214, "EVERY FUNCTION"),
      type.h1(108, 320, "Built for a live show", 76),
      type.bullet(114, 424, "45 actions: switching, replay, audio, titles, PTZ", 28),
      type.bullet(114, 480, "Any vMix shortcut function, plus a raw function", 28),
      type.bullet(114, 536, "Several vMix instances on one deck", 28),
      type.bullet(114, 592, "Keys, Stream Deck + dials and touch strip layouts", 28),
      functionGrid(),
      vignette(),
    ].join(""),
  );
}

// ---------------------------------------------------------------- app icon

function appIcon() {
  // Transparent overlay for the 288 x 288 product icon: the photographic glow shows through
  // the tile, and only the wordmark, edge and accent bar are drawn on top.
  const size = 288;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 288 288">
    <defs>
      <linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#8b6cff"/><stop offset="1" stop-color="#5b3dd6"/>
      </linearGradient>
      <clipPath id="tile"><rect width="288" height="288" rx="64"/></clipPath>
    </defs>
    <g clip-path="url(#tile)">
      <rect y="270" width="288" height="18" fill="url(#bar)"/>
    </g>
    <rect x="0.75" y="0.75" width="286.5" height="286.5" rx="63.25" fill="none" stroke="#ffffff" stroke-opacity="0.10" stroke-width="1.5"/>
    <text x="144" y="140" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="82" font-weight="700" fill="#ffffff">vMix</text>
    <text x="144" y="186" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="8" fill="#b3a6ff">REMOTE</text>
  </svg>`;
  return svg;
}

// ---------------------------------------------------------------- run

async function main() {
  mkdirSync(outDir, { recursive: true });

  const shots = [
    {
      file: "thumbnail-1920x960.png",
      backdrop: "hero-studio.png",
      overlay: thumbnailOverlay(),
      shade: 0,
    },
    {
      file: "gallery-1-program-preview-1920x960.png",
      backdrop: "hero-studio.png",
      overlay: galleryProgramOverlay(),
    },
    {
      file: "gallery-2-dials-1920x960.png",
      backdrop: "audio-macro.png",
      overlay: galleryDialsOverlay(),
    },
    {
      file: "gallery-3-functions-1920x960.png",
      backdrop: "hero-studio.png",
      overlay: galleryFunctionsOverlay(),
    },
  ];

  for (const shot of shots) {
    const base = await backdrop(shot.backdrop);
    await sharp(base)
      .composite([{ input: Buffer.from(shot.overlay), top: 0, left: 0 }])
      .png({ compressionLevel: 9 })
      .toFile(path.join(outDir, shot.file));
    console.log(`  ${shot.file}`);
  }

  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="288" height="288" viewBox="0 0 288 288">
    <defs>
      <linearGradient id="tileBg" x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0" stop-color="#1b2231"/>
        <stop offset="1" stop-color="#0a0d13"/>
      </linearGradient>
      <radialGradient id="tileLight" cx="0.5" cy="0.18" r="0.85">
        <stop offset="0" stop-color="${PALETTE.accent}" stop-opacity="0.34"/>
        <stop offset="1" stop-color="${PALETTE.accent}" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="round"><rect width="288" height="288" rx="64"/></clipPath>
    </defs>
    <g clip-path="url(#round)">
      <rect width="288" height="288" fill="url(#tileBg)"/>
      <rect width="288" height="288" fill="url(#tileLight)"/>
    </g>
  </svg>`;
  const glow = await sharp(Buffer.from(tile)).png().toBuffer();
  await sharp(glow)
    .composite([{ input: Buffer.from(appIcon()), top: 0, left: 0 }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, "app-icon-288.png"));
  console.log("  app-icon-288.png");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
