// Manual deterministic phase derivatives; normal builds use committed media.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { ffmpeg: { type: 'string' } } });
const ffmpeg = values.ffmpeg || process.env.PORTALINK_STARTUP_FFMPEG;
if (!ffmpeg || !existsSync(ffmpeg)) throw new Error('Pass --ffmpeg with the existing trusted FFmpeg executable. No tool is downloaded.');
const directory = new URL('../public/splash-mobile-hq/', import.meta.url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = { light: 'd7ee9aaa', dark: '9742ce75' };
const media = {};
for (const theme of ['light', 'dark']) {
  const input = new URL(`${theme}.mp4`, directory), bytes = readFileSync(input);
  if (!hash(bytes).startsWith(sources[theme])) throw new Error(`Unexpected ${theme} HQ source. Review source changes before deriving phases.`);
  media[theme] = {};
  for (const [phase, first, end] of [['hold', 0, 16], ['throw', 16, 30]]) {
    const temporary = new URL(`${theme}-${phase}-phase.tmp.mp4`, directory);
    const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', fileURLToPath(input), '-an',
      '-vf', `trim=start_frame=${first}:end_frame=${end},setpts=PTS-STARTPTS`, '-c:v', 'libx264', '-crf', '17', '-preset', 'medium',
      '-r', '30', '-fps_mode', 'cfr', '-enc_time_base', '1:30', '-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-movflags', '+faststart', fileURLToPath(temporary)], { windowsHide: true, encoding: 'utf8', maxBuffer: 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error(`Unable to derive ${theme} ${phase}: ${result.stderr || result.error?.message}`);
    const output = readFileSync(temporary), filename = `${theme}-${phase}-phase-${hash(output).slice(0, 8)}.mp4`;
    renameSync(temporary, new URL(filename, directory));
    media[theme][phase] = `/splash-mobile-hq/${filename}`;
    process.stdout.write(`${theme} ${phase}: ${end - first} frames, ${output.length} bytes, ${hash(output)}\n`);
  }
}
writeFileSync(new URL('../src/components/ui/mobileAboutSplashMedia.ts', import.meta.url),
  '// Generated manually by scripts/generate-mobile-about-splash.mjs from the unchanged HQ clips.\n'
  + 'export const MOBILE_ABOUT_HOLD_FRAMES = 16;\nexport const MOBILE_ABOUT_THROW_FRAMES = 14;\nexport const MOBILE_ABOUT_FPS = 30;\n'
  + `export const MOBILE_ABOUT_PHASE_MEDIA = ${JSON.stringify(media, null, 2)} as const;\n`);
