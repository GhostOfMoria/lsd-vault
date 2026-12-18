// Background work, one job at a time: read length and waveform, make phone-friendly
// listening copies, video posters, fan previews and clips.
// WAV files work without extra software. Everything else gets more from ffmpeg
// (install on the studio PC with:  winget install Gyan.FFmpeg).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { readWavInfo, wavPeaks, wavCut, encodeWave, summarizePeaks, WAVE_POINTS, absPath, relPath } from './media.js';
import { extOf } from './util.js';

const LOSSLESS = new Set(['.wav', '.wave', '.flac', '.aif', '.aiff']);
const BROWSER_AUDIO = new Set(['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.wave', '.flac']);
const SCALE_720 = "scale=w='if(gt(iw,ih),-2,min(720,iw))':h='if(gt(iw,ih),min(720,ih),-2)'";

export function createJobs({ db, P, config }) {
  const tools = { ffmpeg: null, ffprobe: null };
  const queue = [];
  let running = null;

  const getItem = id => db.data.items.find(i => i.id === id);
  const abs = rel => absPath(P.root, rel);
  const derivedDir = id => path.join(P.derived, id);
  const ref = (file, extra = {}) => ({ path: relPath(P.root, file), size: fs.statSync(file).size, ...extra });

  function setStatus(item, status, note = '') {
    item.status = status;
    item.statusNote = note;
    item.updatedAt = Date.now();
    db.save();
  }

  function runTool(cmd, args, capture = false) {
    return new Promise((resolve, reject) => {
      const p = spawn(cmd, args, { windowsHide: true });
      const out = [];
      let err = '';
      p.stdout.on('data', d => { if (capture) out.push(d); });
      p.stderr.on('data', d => { err = (err + d).slice(-4000); });
      p.on('error', reject);
      p.on('close', code => {
        if (code === 0) return resolve(Buffer.concat(out).toString('utf8'));
        const last = err.trim().split(/\r?\n/).pop();
        reject(new Error(last || `${path.basename(cmd)} stopped with code ${code}`));
      });
    });
  }

  async function findTool(cmd) {
    try {
      const out = await runTool(cmd, ['-version'], true);
      return { cmd, version: out.split(/\r?\n/)[0].replace(/ Copyright.*$/, '').trim() };
    } catch { return null; }
  }

  async function detect() {
    tools.ffmpeg = await findTool(config.ffmpegPath || 'ffmpeg');
    tools.ffprobe = await findTool(config.ffprobePath || 'ffprobe');
    return tools;
  }

  const ffmpeg = args => runTool(tools.ffmpeg.cmd, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args]);
  const ffprobe = src => runTool(tools.ffprobe.cmd, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', src], true).then(JSON.parse);

  // The same { peak, rms } as wavPeaks, for any file ffmpeg can read (40 values a second, then WAVE_POINTS).
  function ffmpegPeaks(src, buckets = WAVE_POINTS) {
    return new Promise((resolve, reject) => {
      const rate = 4000, per = 100;
      const p = spawn(tools.ffmpeg.cmd, ['-v', 'error', '-nostdin', '-i', src, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'], { windowsHide: true });
      const peaks = [], squares = [];
      let cur = 0, sq = 0, count = 0, carry = null;
      p.stdout.on('data', chunk => {
        if (carry) { chunk = Buffer.concat([carry, chunk]); carry = null; }
        const n = chunk.length >> 1;
        for (let i = 0; i < n; i++) {
          const v = Math.abs(chunk.readInt16LE(i * 2)) / 32768;
          if (v > cur) cur = v;
          sq += v * v;
          if (++count === per) { peaks.push(cur); squares.push(sq / per); cur = 0; sq = 0; count = 0; }
        }
        if (chunk.length & 1) carry = chunk.subarray(chunk.length - 1);
      });
      p.stderr.resume();
      p.on('error', reject);
      p.on('close', () => {
        if (count) { peaks.push(cur); squares.push(sq / count); }
        if (!peaks.length) return resolve(null);
        const peak = new Float32Array(buckets), rms = new Float32Array(buckets);
        for (let b = 0; b < buckets; b++) {
          const a = Math.floor((b * peaks.length) / buckets), z = Math.max(a + 1, Math.floor(((b + 1) * peaks.length) / buckets));
          let m = 0, s = 0, k = 0;
          for (let i = a; i < z && i < peaks.length; i++) { if (peaks[i] > m) m = peaks[i]; s += squares[i]; k++; }
          peak[b] = m;
          rms[b] = k ? Math.sqrt(s / k) : 0;
        }
        resolve({ peak, rms });
      });
    });
  }

  // Draws the waveform: the detailed one goes to wave.bin, the 200-value summary to item.peaks.
  // Returns false when this file can't be read without ffmpeg.
  async function drawWaveform(item, src, wav) {
    const w = wav?.supported ? await wavPeaks(src, wav) : tools.ffmpeg ? await ffmpegPeaks(src) : null;
    if (!w) return false;
    if (!getItem(item.id)) return true; // deleted meanwhile
    await fsp.mkdir(derivedDir(item.id), { recursive: true });
    await fsp.writeFile(path.join(derivedDir(item.id), 'wave.bin'), encodeWave(w.peak, w.rms));
    item.peaks = summarizePeaks(w.peak);
    item.waveAt = Date.now();
    return true;
  }

  // ---------- jobs ----------

  async function processItem(id) {
    const item = getItem(id);
    if (!item) return;
    const src = abs(item.files.original.path);
    if (!fs.existsSync(src)) return setStatus(item, 'error', 'The original file is missing from the library folder.');
    item.files.original.size = fs.statSync(src).size;
    setStatus(item, 'processing', 'Reading the file…');
    const ext = extOf(src);
    const notes = [];

    const wav = ext === '.wav' || ext === '.wave' ? await readWavInfo(src).catch(() => null) : null;
    const probe = tools.ffprobe ? await ffprobe(src).catch(() => null) : null;
    const duration = Number(probe?.format?.duration) || wav?.duration || item.duration || null;
    item.duration = duration ? Math.round(duration * 10) / 10 : null;
    const vs = probe?.streams?.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
    if (vs) item.video = { width: vs.width, height: vs.height, codec: vs.codec_name };

    setStatus(item, 'processing', 'Drawing the waveform…');
    await drawWaveform(item, src, wav).catch(e => console.error(`[jobs] waveform failed for ${id}: ${e.message}`));

    await fsp.mkdir(derivedDir(id), { recursive: true });
    for (const k of ['listen', 'hifi', 'poster']) {
      if (item.files[k]) { await fsp.rm(abs(item.files[k].path), { force: true }); delete item.files[k]; }
    }

    // Quality label shown to the band and, for published items, to fans.
    const as = probe?.streams?.find(s => s.codec_type === 'audio');
    const bits = wav?.bits || Number(as?.bits_per_raw_sample) || Number(as?.bits_per_sample) || null;
    const rate = wav?.sampleRate || Number(as?.sample_rate) || null;
    const lossless = LOSSLESS.has(ext) || /^(pcm_|flac|alac)/.test(as?.codec_name || '');
    item.quality = {
      audio: rate ? `${lossless ? 'Lossless' : 'Compressed'}${bits && lossless ? ` ${bits === 32 && wav?.format === 3 ? '32-bit float' : bits + '-bit'}` : ''} / ${+(rate / 1000).toFixed(1)} kHz` : null,
      video: vs ? `${Math.min(vs.width, vs.height)}p source` : null
    };
    const shortSide = vs ? Math.min(vs.width || 0, vs.height || 0) : 0;
    const h264 = vs && vs.codec_name === 'h264' && ['.mp4', '.m4v', '.mov'].includes(ext);
    item.files.original.playable = item.kind === 'audio' ? BROWSER_AUDIO.has(ext) : !!(h264 && shortSide <= 1080);

    if (tools.ffmpeg) {
      if (item.kind === 'audio') {
        // High fidelity: lossless FLAC at the original bit depth and sample rate (about half the size of WAV).
        if (LOSSLESS.has(ext) && ext !== '.flac') {
          setStatus(item, 'processing', 'Making the lossless hi-fi copy…');
          const out = path.join(derivedDir(id), 'hifi.flac');
          const fmtArgs = wav && (wav.format === 3 || wav.bits === 32) ? ['-sample_fmt', 's32', '-bits_per_raw_sample', '24'] : [];
          try {
            await ffmpeg(['-y', '-i', src, '-vn', '-c:a', 'flac', '-compression_level', '5', ...fmtArgs, out]);
            item.files.hifi = ref(out, { label: item.quality.audio });
          } catch (e) {
            console.error(`[jobs] FLAC copy failed for ${id}, the original WAV stays the hi-fi version: ${e.message}`);
          }
        }
        // Standard: AAC 256 kb/s for phones and slow connections.
        if (LOSSLESS.has(ext) || !BROWSER_AUDIO.has(ext)) {
          setStatus(item, 'processing', 'Making the standard copy for phones…');
          const out = path.join(derivedDir(id), 'listen.m4a');
          await ffmpeg(['-y', '-i', src, '-vn', '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out]);
          item.files.listen = ref(out, { label: 'AAC 256 kb/s' });
        }
      }
      if (item.kind === 'video') {
        // High fidelity: up to 1080p, visually near-lossless (CRF 18), AAC 320 kb/s audio.
        if (!h264 || shortSide > 1080) {
          setStatus(item, 'processing', 'Making the 1080p hi-fi copy (long videos take a while)…');
          const out = path.join(derivedDir(id), 'hifi.mp4');
          const scale1080 = "scale=w='if(gt(iw,ih),-2,min(1080,iw))':h='if(gt(iw,ih),min(1080,ih),-2)'";
          await ffmpeg(['-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-vf', scale1080,
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', out]);
          item.files.hifi = ref(out, { label: `${Math.min(1080, shortSide || 1080)}p HD` });
        }
        // Standard: 720p for phones, previews and slow connections.
        if (!h264 || shortSide > 720) {
          setStatus(item, 'processing', 'Making the standard 720p copy…');
          const out = path.join(derivedDir(id), 'listen.mp4');
          await ffmpeg(['-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-vf', SCALE_720,
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
          item.files.listen = ref(out, { label: '720p' });
        }
        setStatus(item, 'processing', 'Picking a poster frame…');
        const poster = path.join(derivedDir(id), 'poster.jpg');
        const at = Math.min(30, (duration || 0) * 0.1);
        await ffmpeg(['-y', '-ss', String(at), '-i', src, '-frames:v', '1', '-vf', 'scale=640:-2', poster]).catch(() => null);
        if (fs.existsSync(poster)) item.files.poster = ref(poster);
      }
    } else if (item.kind === 'video' || !BROWSER_AUDIO.has(ext)) {
      notes.push('Install ffmpeg on the studio PC to make a copy every browser and phone can play.');
    } else if (!item.peaks) {
      notes.push('Install ffmpeg on the studio PC to draw waveforms for this kind of file.');
    }

    setStatus(item, 'ready', notes.join(' '));
    if (['members', 'sale'].includes(item.fan.access)) await makePreview(id);
  }

  async function removePreview(item) {
    if (!item.files.preview) return;
    await fsp.rm(abs(item.files.preview.path), { force: true });
    delete item.files.preview;
    db.save();
  }

  async function makePreview(id) {
    const item = getItem(id);
    if (!item) return;
    await removePreview(item);
    if (!['members', 'sale'].includes(item.fan.access) || !(item.fan.previewSec > 0)) return;
    const src = abs((item.files.listen || item.files.original).path);
    const ext = extOf(src);
    const sec = item.duration ? Math.min(item.fan.previewSec, item.duration) : item.fan.previewSec;
    await fsp.mkdir(derivedDir(id), { recursive: true });
    if (item.kind === 'audio' && (ext === '.wav' || ext === '.wave')) {
      const info = await readWavInfo(src);
      if (info?.supported) {
        const out = path.join(derivedDir(id), 'preview.wav');
        await wavCut(src, info, 0, sec, out);
        item.files.preview = ref(out, { sec });
        return db.save();
      }
    }
    if (!tools.ffmpeg) return;
    const out = path.join(derivedDir(id), item.kind === 'video' ? 'preview.mp4' : 'preview.m4a');
    const args = item.kind === 'video'
      ? ['-y', '-i', src, '-t', String(sec), '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-vf', SCALE_720, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]
      : ['-y', '-i', src, '-t', String(sec), '-vn', '-c:a', 'aac', '-b:a', '160k', out];
    await ffmpeg(args);
    item.files.preview = ref(out, { sec });
    db.save();
  }

  async function makeClip(id) {
    const clip = getItem(id);
    if (!clip) return;
    const parent = getItem(clip.parentId);
    if (!parent) return setStatus(clip, 'error', 'The recording this clip came from is gone.');
    const { start, end, vertical } = clip.clip;
    const src = abs(parent.files.original.path);
    const dest = abs(clip.files.original.path);
    setStatus(clip, 'processing', 'Cutting the clip…');
    const ext = extOf(dest);
    if (ext === '.wav') {
      const info = await readWavInfo(src);
      if (!info?.supported) throw new Error('This WAV file uses a format the Vault cannot cut yet.');
      await wavCut(src, info, start, end, dest);
    } else {
      if (!tools.ffmpeg) throw new Error('Cutting this kind of file needs ffmpeg on the studio PC.');
      const len = String(end - start);
      const args = parent.kind === 'video'
        ? ['-y', '-ss', String(start), '-i', src, '-t', len, '-map', '0:v:0', '-map', '0:a:0?',
          ...(vertical ? ['-vf', "crop=w='trunc(min(iw,ih*9/16)/2)*2':h='trunc(ih/2)*2',scale=w=-2:h='min(1920,ih)'"] : []),
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', dest]
        : ['-y', '-ss', String(start), '-i', src, '-t', len, '-vn', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', dest];
      await ffmpeg(args);
    }
    clip.files.original.size = fs.statSync(dest).size;
    await processItem(id);
  }

  // A detailed waveform for a recording processed before the Vault drew them (background work).
  async function redrawWave(id) {
    const item = getItem(id);
    if (!item || item.status !== 'ready' || item.waveAt) return;
    const src = abs(item.files.original.path);
    const ext = extOf(src);
    const wav = ext === '.wav' || ext === '.wave' ? await readWavInfo(src).catch(() => null) : null;
    // -1: tried, and this file can't be read (missing, or needs ffmpeg). Processing it again retries.
    let ok = false;
    try { ok = fs.existsSync(src) && await drawWaveform(item, src, wav); } catch (e) { console.error(`[jobs] waveform for ${id}: ${e.message}`); }
    const it = getItem(id);
    if (!it) return;
    if (!ok) it.waveAt = -1;
    db.save();
  }

  const handlers = { process: processItem, clip: makeClip, preview: makePreview, wave: redrawWave };
  // Waveforms for older recordings are background work: they wait for everything else, they don't
  // mark the recording as busy, and they don't hold up an update (whatever is left runs after the restart).
  const BACKGROUND = new Set(['wave']);

  function enqueue(type, itemId) {
    if (queue.some(j => j.type === type && j.itemId === itemId)) return;
    queue.push({ type, itemId });
    const it = getItem(itemId);
    if (it && type !== 'preview' && !BACKGROUND.has(type) && it.status !== 'processing') setStatus(it, 'queued', 'Waiting its turn…');
    pump();
  }

  async function pump() {
    if (running) return;
    const first = queue.findIndex(j => !BACKGROUND.has(j.type));
    const job = queue.splice(first >= 0 ? first : 0, 1)[0];
    if (!job) return;
    running = job;
    try {
      await handlers[job.type](job.itemId);
    } catch (e) {
      const it = getItem(job.itemId);
      if (it && job.type !== 'preview' && !BACKGROUND.has(job.type)) setStatus(it, 'error', e.message.slice(0, 300));
      console.error(`[jobs] ${job.type} ${job.itemId}: ${e.message}`);
    } finally {
      running = null;
      setImmediate(pump);
    }
  }

  async function start() {
    await detect();
    for (const it of db.data.items) {
      if (it.status === 'queued' || it.status === 'processing') {
        enqueue(it.category === 'clip' && it.clip && !it.files.original.size ? 'clip' : 'process', it.id);
      }
    }
    // Older recordings get their detailed waveform, newest first, a few seconds each.
    const older = db.data.items.filter(it => it.status === 'ready' && !it.waveAt).sort((a, z) => z.createdAt - a.createdAt);
    for (const it of older) enqueue('wave', it.id);
    if (older.length) console.log(`[jobs] Drawing detailed waveforms for ${older.length} older recording(s) in the background.`);
  }

  const foreground = j => !BACKGROUND.has(j.type);
  return {
    tools,
    detect,
    start,
    enqueue,
    isBusy: id => (running && foreground(running) && running.itemId === id) || queue.some(j => foreground(j) && j.itemId === id),
    status: () => ({ running: running && foreground(running) ? { type: running.type, itemId: running.itemId } : null, waiting: queue.filter(foreground).length, background: queue.length - queue.filter(foreground).length + (running && !foreground(running) ? 1 : 0) })
  };
}
