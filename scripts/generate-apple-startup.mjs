// Manual OS launch-image regeneration from the approved Portalink Networks first frame.
// Normal app builds consume checked-in PNGs and never require a canvas runtime/font.
// Default regeneration revises the existing HTML startup links; --assets-only preserves HTML.
// A JSON receipt records the revised links, font identity and geometry in both modes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import process from 'node:process';

const { values } = parseArgs({ options: {
  font: { type: 'string' }, 'assets-only': { type: 'boolean', default: false },
  receipt: { type: 'string', default: 'logs/apple-startup-pn.json' },
} });
const repository = fileURLToPath(new URL('../', import.meta.url));
const fontPath = values.font || process.env.PORTALINK_STARTUP_FONT
  || (process.platform === 'win32' ? resolve(process.env.WINDIR || 'C:/Windows', 'Fonts/ariblk.ttf') : '');
if (!fontPath || !existsSync(fontPath)) throw new Error('Arial Black font unavailable. Pass --font <existing font file> or PORTALINK_STARTUP_FONT. Fonts are never copied or installed.');
const require = createRequire(import.meta.url);
let runtime;
try { runtime = require('@napi-rs/canvas'); }
catch {
  try { runtime = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas'); }
  catch { throw new Error('Existing optional PDF.js @napi-rs/canvas runtime unavailable. Manual regeneration requires that existing runtime; normal builds do not.'); }
}
const { createCanvas, GlobalFonts, loadImage } = runtime;
const fontFamily = 'Portalink Startup Black';
if (!GlobalFonts.registerFromPath(fontPath, fontFamily)) throw new Error('Could not register the supplied existing Arial Black font.');
const posterPath = fileURLToPath(new URL('../public/desktop-splash/poster-light.webp', import.meta.url));
const posterBytes = readFileSync(posterPath), poster = await loadImage(posterBytes);
if (poster.width !== 576 || poster.height !== 852) throw new Error('Expected the unchanged transparent 576x852 PN character first frame.');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// CSS device width/height and DPR; preserve the existing installed iPhone coverage.
const devices = [
  [320, 568, 2], [375, 667, 2], [414, 736, 3], [360, 780, 3],
  [375, 812, 3], [414, 896, 2], [414, 896, 3], [390, 844, 3],
  [428, 926, 3], [393, 852, 3], [430, 932, 3], [402, 874, 3],
  [420, 912, 3], [440, 956, 3],
];
function stageGeometry(viewportWidth, viewportHeight) {
  // Match the canonical 639px presentation boundary, including phone rotation.
  const mobile = viewportWidth <= 639;
  const width = mobile
    ? Math.max(0, Math.min(viewportWidth - 76, 344, viewportHeight * .86 * .676))
    : Math.min(viewportWidth * (viewportWidth <= 900 ? .6 : .38), viewportHeight * .68 * .676, 520);
  const height = width * 852 / 576;
  return { presentation: mobile ? 'mobile' : 'web', left: (viewportWidth - width) / 2, top: (viewportHeight - height) / 2, width, height };
}
function render(viewportWidth, viewportHeight, dpr) {
  const width = viewportWidth * dpr, height = viewportHeight * dpr;
  const canvas = createCanvas(width, height), context = canvas.getContext('2d');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height);
  context.scale(dpr, dpr); context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
  const stage = stageGeometry(viewportWidth, viewportHeight);
  const fontSize = stage.width * .162, lineHeight = fontSize * .98;
  const wordmark = { left: stage.left + stage.width * .075, top: stage.top + stage.height * .224, width: stage.width * .86 };
  const lineGap = wordmark.width * .01, wordmarkHeight = lineHeight * 2 + lineGap;
  context.font = `italic 900 ${fontSize}px "${fontFamily}"`;
  if (!('letterSpacing' in context) || !('fontKerning' in context)) throw new Error('Existing canvas runtime must support letterSpacing and fontKerning for the approved wordmark.');
  context.letterSpacing = `${-fontSize * .065}px`; context.fontKerning = 'normal';
  const metrics = context.measureText('Portalink');
  const ascent = metrics.fontBoundingBoxAscent, descent = metrics.fontBoundingBoxDescent;
  if (![ascent, descent].every(Number.isFinite)) throw new Error('Existing canvas runtime does not expose the required font metrics.');
  const baseline = (lineHeight - ascent - descent) / 2 + ascent;
  context.save();
  context.translate(wordmark.left + wordmark.width / 2, wordmark.top + wordmarkHeight / 2);
  context.rotate(-3 * Math.PI / 180); context.translate(-wordmark.width / 2, -wordmarkHeight / 2);
  context.fillStyle = '#101012'; context.textBaseline = 'alphabetic'; context.textAlign = 'left';
  context.fillText('Portalink', 0, baseline);
  context.textAlign = 'right'; context.fillText('Networks', wordmark.width, baseline + lineHeight + lineGap);
  context.restore();
  // The transparent character is above the wordmark in the production scene.
  context.drawImage(poster, stage.left, stage.top, stage.width, stage.height);
  const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  if (!corners.every(pixel => pixel.every(value => value === 255))) throw new Error('OS launch images require a clean opaque white viewport perimeter.');
  return { bytes: canvas.toBuffer('image/png'), geometry: { viewportWidth, viewportHeight, dpr, stage, wordmark: { ...wordmark, height: wordmarkHeight, fontSize, lineHeight, lineGap, letterSpacing: -fontSize * .065, rotationDegrees: -3, baseline }, corners } };
}
const directory = new URL('../public/startup/', import.meta.url);
mkdirSync(directory, { recursive: true });
const links = [], assets = [];
for (const [deviceWidth, deviceHeight, dpr] of devices) {
  for (const orientation of ['portrait', 'landscape']) {
    const [viewportWidth, viewportHeight] = orientation === 'portrait' ? [deviceWidth, deviceHeight] : [deviceHeight, deviceWidth];
    const width = viewportWidth * dpr, height = viewportHeight * dpr, filename = `apple-startup-${width}x${height}.png`;
    const { bytes, geometry } = render(viewportWidth, viewportHeight, dpr), hash = sha256(bytes);
    writeFileSync(new URL(filename, directory), bytes);
    const media = `screen and (device-width: ${deviceWidth}px) and (device-height: ${deviceHeight}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: ${orientation})`;
    links.push(`    <link rel="apple-touch-startup-image" href="/startup/${filename}?v=${hash.slice(0, 12)}" media="${media}" />`);
    assets.push({ filename, width, height, bytes: bytes.length, sha256: hash, media, orientation, ...geometry });
  }
}
if (!values['assets-only']) {
  const html = new URL('../index.html', import.meta.url);
  const source = readFileSync(html, 'utf8');
  const start = '<!-- Apple startup backgrounds: generated by scripts/generate-apple-startup.mjs -->';
  const end = '    <!-- End Apple startup backgrounds -->';
  if (!source.includes(start) || !source.includes(end)) throw new Error('Missing startup-image insertion markers');
  writeFileSync(html, source.slice(0, source.indexOf(start)) + start + '\n' + links.join('\n') + '\n' + source.slice(source.indexOf(end)));
}
const receiptPath = resolve(repository, values.receipt);
const receiptRelative = relative(resolve(repository, 'logs'), receiptPath);
if (!receiptRelative || receiptRelative === '..' || receiptRelative.startsWith(`..${sep}`) || isAbsolute(receiptRelative) || !receiptRelative.endsWith('.json')) throw new Error('Keep manual startup JSON receipts under this checkout\'s ignored logs directory.');
mkdirSync(dirname(receiptPath), { recursive: true });
writeFileSync(receiptPath, JSON.stringify({
  renderer: 'existing optional @napi-rs/canvas', assetsOnly: values['assets-only'], htmlUpdated: !values['assets-only'],
  sourcePoster: { path: 'public/desktop-splash/poster-light.webp', width: poster.width, height: poster.height, sha256: sha256(posterBytes) },
  font: { path: resolve(fontPath), family: fontFamily, sha256: sha256(readFileSync(fontPath)) },
  background: '#ffffff', ink: '#101012', assets, links,
  limits: ['Manual PNG typography uses the same installed Arial Black and CSS metrics; final browser visual comparison is required for subtle text rasterization/line-box differences.', 'OS startup images retain the existing light-only media-link coverage and cannot read saved in-app appearance. No public/account HQ artwork is changed.'],
}, null, 2) + '\n');
process.stdout.write(`Rendered ${assets.length} opaque Portalink Networks OS launch images${values['assets-only'] ? '; HTML unchanged' : '; startup URLs revised'}; revised links/font/hash/geometry receipt: ${receiptPath}.\n`);
