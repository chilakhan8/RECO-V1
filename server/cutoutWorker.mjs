/**
 * Isolated Node.js worker process for studio-grade neural vocal removal
 * using Official UVR-MDX-NET-Inst_HQ_3.onnx (Primary Stem: Instrumental).
 *
 * Runs out-of-process from Express/Vite so:
 *  1. The main web server event loop (HTTP, WebSockets, Live Rooms, Calls) is NEVER blocked.
 *  2. 100% of ONNX Runtime native C++ tensor arena RAM is immediately reclaimed on exit.
 *
 * Protocol:
 *   argv[2]: inputPath (audio file)
 *   argv[3]: outputPath (.mp3 destination)
 *   argv[4]: modelPath (UVR-MDX-NET-Inst_HQ_3.onnx cached in OS tmpdir)
 *   argv[5]: ortModulePath (dynamically fetched onnxruntime-node dist/index.js in OS tmpdir)
 *   stdout:  newline-delimited JSON events:
 *            {"type":"progress","progress":42,"stage":"..."}
 *            {"type":"done","fileSizeBytes":12345,"durationSec":30.1,"durationLabel":"0:30"}
 */

import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const SQRT3_OVER_2 = Math.sqrt(3) / 2;

/* ---------------- Mixed-Radix FFT (N = 6144 = 3 * 2048) ---------------- */

class Radix2FFT {
  constructor(size) {
    this.size = size;
    this.bitRev = new Uint32Array(size);
    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i++) {
      let x = i;
      let y = 0;
      for (let b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = y;
    }
    const half = size >> 1;
    this.cosTable = new Float64Array(half);
    this.sinTable = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      const angle = (-2 * Math.PI * k) / size;
      this.cosTable[k] = Math.cos(angle);
      this.sinTable[k] = Math.sin(angle);
    }
  }

  transform(re, im, inverse = false) {
    const n = this.size;
    const bitRev = this.bitRev;
    for (let i = 0; i < n; i++) {
      const j = bitRev[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }
    const cosTable = this.cosTable;
    const sinTable = this.sinTable;
    const sign = inverse ? -1 : 1;
    for (let len = 2; len <= n; len <<= 1) {
      const halfLen = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let j = 0; j < halfLen; j++) {
          const idx = j * step;
          const wr = cosTable[idx];
          const wi = sign * sinTable[idx];
          const uIdx = i + j;
          const vIdx = uIdx + halfLen;
          const vr = re[vIdx] * wr - im[vIdx] * wi;
          const vi = re[vIdx] * wi + im[vIdx] * wr;
          const ur = re[uIdx];
          const ui = im[uIdx];
          re[uIdx] = ur + vr;
          im[uIdx] = ui + vi;
          re[vIdx] = ur - vr;
          im[vIdx] = ui - vi;
        }
      }
    }
  }
}

class Radix3x2FFT {
  constructor(size) {
    this.size = size;
    const m = size / 3;
    this.subSize = m;
    this.subFft = new Radix2FFT(m);
    this.tw1Re = new Float64Array(m);
    this.tw1Im = new Float64Array(m);
    this.tw2Re = new Float64Array(m);
    this.tw2Im = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const a1 = (-2 * Math.PI * k) / size;
      this.tw1Re[k] = Math.cos(a1);
      this.tw1Im[k] = Math.sin(a1);
      const a2 = (-4 * Math.PI * k) / size;
      this.tw2Re[k] = Math.cos(a2);
      this.tw2Im[k] = Math.sin(a2);
    }
    this.r0 = new Float64Array(m);
    this.i0 = new Float64Array(m);
    this.r1 = new Float64Array(m);
    this.i1 = new Float64Array(m);
    this.r2 = new Float64Array(m);
    this.i2 = new Float64Array(m);
  }

  forwardReal(input, outRe, outIm) {
    const m = this.subSize;
    const { r0, i0, r1, i1, r2, i2 } = this;
    for (let j = 0; j < m; j++) {
      const base = j * 3;
      r0[j] = input[base];
      i0[j] = 0;
      r1[j] = input[base + 1];
      i1[j] = 0;
      r2[j] = input[base + 2];
      i2[j] = 0;
    }
    this.subFft.transform(r0, i0, false);
    this.subFft.transform(r1, i1, false);
    this.subFft.transform(r2, i2, false);
    const { tw1Re, tw1Im, tw2Re, tw2Im } = this;
    const m2 = m * 2;
    const halfN = this.size >> 1;
    for (let k = 0; k < m; k++) {
      const ar = r0[k];
      const ai = i0[k];
      const br = r1[k] * tw1Re[k] - i1[k] * tw1Im[k];
      const bi = r1[k] * tw1Im[k] + i1[k] * tw1Re[k];
      const cr = r2[k] * tw2Re[k] - i2[k] * tw2Im[k];
      const ci = r2[k] * tw2Im[k] + i2[k] * tw2Re[k];
      const sumBCR = br + cr;
      const sumBCI = bi + ci;
      const diffBCR = br - cr;
      const diffBCI = bi - ci;
      outRe[k] = ar + sumBCR;
      outIm[k] = ai + sumBCI;
      const commonR = ar - 0.5 * sumBCR;
      const commonI = ai - 0.5 * sumBCI;
      const rotR = SQRT3_OVER_2 * diffBCI;
      const rotI = -SQRT3_OVER_2 * diffBCR;
      const idx1 = k + m;
      if (idx1 <= halfN) {
        outRe[idx1] = commonR + rotR;
        outIm[idx1] = commonI + rotI;
      }
      const idx2 = k + m2;
      if (idx2 <= halfN) {
        outRe[idx2] = commonR - rotR;
        outIm[idx2] = commonI - rotI;
      }
    }
  }

  inverseComplexToReal(inRe, inIm, outReal) {
    const m = this.subSize;
    const { r0, i0, r1, i1, r2, i2 } = this;
    for (let j = 0; j < m; j++) {
      const base = j * 3;
      r0[j] = inRe[base];
      i0[j] = inIm[base];
      r1[j] = inRe[base + 1];
      i1[j] = inIm[base + 1];
      r2[j] = inRe[base + 2];
      i2[j] = inIm[base + 2];
    }
    this.subFft.transform(r0, i0, true);
    this.subFft.transform(r1, i1, true);
    this.subFft.transform(r2, i2, true);
    const { tw1Re, tw1Im, tw2Re, tw2Im } = this;
    const m2 = m * 2;
    const invN = 1 / this.size;
    for (let k = 0; k < m; k++) {
      const ar = r0[k];
      const br = r1[k] * tw1Re[k] + i1[k] * tw1Im[k];
      const bi = -r1[k] * tw1Im[k] + i1[k] * tw1Re[k];
      const cr = r2[k] * tw2Re[k] + i2[k] * tw2Im[k];
      const ci = -r2[k] * tw2Im[k] + i2[k] * tw2Re[k];
      const sumBCR = br + cr;
      const diffBCI = bi - ci;
      outReal[k] = (ar + sumBCR) * invN;
      outReal[k + m] = (ar - 0.5 * sumBCR - SQRT3_OVER_2 * diffBCI) * invN;
      outReal[k + m2] = (ar - 0.5 * sumBCR + SQRT3_OVER_2 * diffBCI) * invN;
    }
  }
}

/* ---------------- UVR-MDX-NET-Inst_HQ_3 Constants ---------------- */

const SAMPLE_RATE = 44100;
const N_FFT = 6144;
const HOP_LENGTH = 1024;
const DIM_F = 3072;
const DIM_T = 256;
const COMPENSATE = 1.022;
const HALF_FFT = N_FFT >> 1;
const CHUNK_SIZE = HOP_LENGTH * (DIM_T - 1); // 261,120 samples (~5.92s)
const TRIM = HALF_FFT; // 3072 samples
const GEN_SIZE = CHUNK_SIZE - 2 * TRIM; // 254,976 samples
const CROSSFADE_SAMPLES = 1024;
const STEP_SIZE = GEN_SIZE - CROSSFADE_SAMPLES;

const HANN_WINDOW = new Float64Array(N_FFT);
const HANN_WINDOW_SQ = new Float64Array(N_FFT);
for (let i = 0; i < N_FFT; i++) {
  const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / N_FFT));
  HANN_WINDOW[i] = w;
  HANN_WINDOW_SQ[i] = w * w;
}

const FADE_IN = new Float32Array(CROSSFADE_SAMPLES);
const FADE_OUT = new Float32Array(CROSSFADE_SAMPLES);
for (let i = 0; i < CROSSFADE_SAMPLES; i++) {
  const alpha = 0.5 * (1 - Math.cos((Math.PI * i) / CROSSFADE_SAMPLES));
  FADE_IN[i] = alpha;
  FADE_OUT[i] = 1 - alpha;
}

function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function formatDurationSeconds(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return undefined;
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

async function decodeAudio(inputPath) {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      '-f',
      'f32le',
      'pipe:1',
    ],
    { encoding: 'buffer', timeout: 60_000, maxBuffer: 256 * 1024 * 1024 }
  );
  const totalFloats = Math.floor(stdout.byteLength / 4);
  const numSamples = Math.floor(totalFloats / 2);
  if (numSamples < 256) throw new Error('Audio track is too short for vocal isolation.');
  const interleaved = new Float32Array(stdout.buffer, stdout.byteOffset, numSamples * 2);
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    left[i] = interleaved[i * 2];
    right[i] = interleaved[i * 2 + 1];
  }
  return { left, right };
}

function stftChunkIntoTensor(chunkL, chunkR, tensorData, fft) {
  const paddedLen = CHUNK_SIZE + 2 * HALF_FFT;
  const padded = new Float64Array(paddedLen);
  const frameBuf = new Float64Array(N_FFT);
  const specRe = new Float64Array(HALF_FFT + 1);
  const specIm = new Float64Array(HALF_FFT + 1);
  const channels = [chunkL, chunkR];
  const planeStride = DIM_F * DIM_T;

  for (let ch = 0; ch < 2; ch++) {
    const src = channels[ch];
    for (let i = 0; i < HALF_FFT; i++) padded[i] = src[HALF_FFT - i];
    for (let i = 0; i < CHUNK_SIZE; i++) padded[HALF_FFT + i] = src[i];
    for (let i = 0; i < HALF_FFT; i++) padded[HALF_FFT + CHUNK_SIZE + i] = src[CHUNK_SIZE - 2 - i];

    const rePlaneOffset = ch * 2 * planeStride;
    const imPlaneOffset = (ch * 2 + 1) * planeStride;
    for (let t = 0; t < DIM_T; t++) {
      const start = t * HOP_LENGTH;
      for (let n = 0; n < N_FFT; n++) frameBuf[n] = padded[start + n] * HANN_WINDOW[n];
      fft.forwardReal(frameBuf, specRe, specIm);
      for (let f = 0; f < DIM_F; f++) {
        const idx = f * DIM_T + t;
        tensorData[rePlaneOffset + idx] = specRe[f];
        tensorData[imPlaneOffset + idx] = specIm[f];
      }
    }
  }
}

function istftTensorToChunk(outData, outL, outR, fft) {
  const paddedLen = CHUNK_SIZE + 2 * HALF_FFT;
  const accum = new Float64Array(paddedLen);
  const winSum = new Float64Array(paddedLen);
  const fullRe = new Float64Array(N_FFT);
  const fullIm = new Float64Array(N_FFT);
  const timeBuf = new Float64Array(N_FFT);
  const planeStride = DIM_F * DIM_T;
  const targets = [outL, outR];

  for (let ch = 0; ch < 2; ch++) {
    accum.fill(0);
    winSum.fill(0);
    const rePlaneOffset = ch * 2 * planeStride;
    const imPlaneOffset = (ch * 2 + 1) * planeStride;

    for (let t = 0; t < DIM_T; t++) {
      fullRe[0] = outData[rePlaneOffset + t];
      fullIm[0] = outData[imPlaneOffset + t];
      for (let f = 1; f < DIM_F; f++) {
        const idx = f * DIM_T + t;
        const re = outData[rePlaneOffset + idx];
        const im = outData[imPlaneOffset + idx];
        fullRe[f] = re;
        fullIm[f] = im;
        const conjIdx = N_FFT - f;
        fullRe[conjIdx] = re;
        fullIm[conjIdx] = -im;
      }
      fullRe[HALF_FFT] = 0;
      fullIm[HALF_FFT] = 0;

      fft.inverseComplexToReal(fullRe, fullIm, timeBuf);
      const start = t * HOP_LENGTH;
      for (let n = 0; n < N_FFT; n++) {
        const w = HANN_WINDOW[n];
        accum[start + n] += timeBuf[n] * w;
        winSum[start + n] += HANN_WINDOW_SQ[n];
      }
    }

    const dst = targets[ch];
    for (let i = 0; i < CHUNK_SIZE; i++) {
      const denom = winSum[HALF_FFT + i];
      dst[i] = denom > 1e-8 ? (accum[HALF_FFT + i] / denom) * COMPENSATE : 0;
    }
  }
}

async function encodeMp3(left, right, outputPath) {
  const numSamples = left.length;
  const interleaved = new Float32Array(numSamples * 2);
  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    const l = left[i];
    const r = right[i];
    const aL = Math.abs(l);
    const aR = Math.abs(r);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
    interleaved[i * 2] = l;
    interleaved[i * 2 + 1] = r;
  }
  if (peak > 0.92) {
    const scale = 0.92 / peak;
    for (let i = 0; i < interleaved.length; i++) interleaved[i] *= scale;
  }

  const tmpPcm = path.join(os.tmpdir(), `reco-mdx-w-${crypto.randomBytes(6).toString('hex')}.f32`);
  try {
    fs.writeFileSync(
      tmpPcm,
      Buffer.from(interleaved.buffer, interleaved.byteOffset, interleaved.byteLength)
    );
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'f32le',
        '-ar',
        String(SAMPLE_RATE),
        '-ac',
        '2',
        '-i',
        tmpPcm,
        '-af',
        'alimiter=limit=0.92:attack=3:release=40',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '256k',
        '-ar',
        String(SAMPLE_RATE),
        '-ac',
        '2',
        outputPath,
      ],
      { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 }
    );
  } finally {
    if (fs.existsSync(tmpPcm)) {
      try {
        fs.unlinkSync(tmpPcm);
      } catch {
        // ignore
      }
    }
  }
}

async function probeDuration(filePath) {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 10_000 }
    );
    const val = parseFloat(stdout.trim());
    return Number.isFinite(val) && val > 0 ? val : undefined;
  } catch {
    return undefined;
  }
}

async function main() {
  const [, , inputPath, outputPath, modelPath, ortModulePath] = process.argv;
  if (!inputPath || !outputPath || !modelPath || !ortModulePath) {
    throw new Error(
      'Usage: cutoutWorker.mjs <inputPath> <outputPath> <modelPath> <ortModulePath>'
    );
  }

  const inputDur = await probeDuration(inputPath);
  if (inputDur && inputDur > 300.5) {
    throw new Error(`Track duration (${formatDurationSeconds(inputDur) || Math.round(inputDur) + 's'}) exceeds the 5-minute limit.`);
  }

  emit({ type: 'progress', progress: 10, stage: 'Decoding full stereo master audio…' });
  const { left, right } = await decodeAudio(inputPath);

  emit({ type: 'progress', progress: 14, stage: 'Loading MDX-Net vocal isolation model…' });
  const ortNamespace = await import(pathToFileURL(ortModulePath).href);
  const ort = ortNamespace.default || ortNamespace;
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    enableCpuMemArena: false,
    intraOpNumThreads: Math.max(1, Math.min(2, os.cpus().length || 2)),
    interOpNumThreads: 1,
  });

  const fft = new Radix3x2FFT(N_FFT);
  const numSamples = left.length;
  const totalChunks = Math.max(1, Math.ceil(Math.max(0, numSamples - CROSSFADE_SAMPLES) / STEP_SIZE));
  const paddedLen = TRIM + (totalChunks - 1) * STEP_SIZE + CHUNK_SIZE;
  const padL = new Float32Array(paddedLen);
  const padR = new Float32Array(paddedLen);
  padL.set(left, TRIM);
  padR.set(right, TRIM);

  const outL = new Float32Array(numSamples);
  const outR = new Float32Array(numSamples);
  const chunkL = new Float32Array(CHUNK_SIZE);
  const chunkR = new Float32Array(CHUNK_SIZE);
  const sepChunkL = new Float32Array(CHUNK_SIZE);
  const sepChunkR = new Float32Array(CHUNK_SIZE);
  const tensorData = new Float32Array(1 * 4 * DIM_F * DIM_T);

  const inputName = session.inputNames[0] || 'input';
  const outputName = session.outputNames[0] || 'output';

  for (let c = 0; c < totalChunks; c++) {
    const readOffset = c * STEP_SIZE;
    chunkL.set(padL.subarray(readOffset, readOffset + CHUNK_SIZE));
    chunkR.set(padR.subarray(readOffset, readOffset + CHUNK_SIZE));

    const pctStart = 16 + Math.round((c / totalChunks) * 72);
    emit({
      type: 'progress',
      progress: pctStart,
      stage: `Isolating pure instrumental (${c + 1}/${totalChunks})…`,
    });

    stftChunkIntoTensor(chunkL, chunkR, tensorData, fft);
    const inputTensor = new ort.Tensor('float32', tensorData, [1, 4, DIM_F, DIM_T]);
    const results = await session.run({ [inputName]: inputTensor });
    const outData = results[outputName].data;
    istftTensorToChunk(outData, sepChunkL, sepChunkR, fft);

    const writeStart = c * STEP_SIZE;
    const validEnd = Math.min(GEN_SIZE, numSamples - writeStart);
    for (let i = 0; i < validEnd; i++) {
      const dstIdx = writeStart + i;
      const sL = sepChunkL[TRIM + i];
      const sR = sepChunkR[TRIM + i];
      if (c > 0 && i < CROSSFADE_SAMPLES) {
        const fi = FADE_IN[i];
        const fo = FADE_OUT[i];
        outL[dstIdx] = outL[dstIdx] * fo + sL * fi;
        outR[dstIdx] = outR[dstIdx] * fo + sR * fi;
      } else {
        outL[dstIdx] = sL;
        outR[dstIdx] = sR;
      }
    }

    const pctDone = 16 + Math.round(((c + 1) / totalChunks) * 72);
    emit({
      type: 'progress',
      progress: pctDone,
      stage: `Isolating pure instrumental (${c + 1}/${totalChunks})…`,
    });
  }

  emit({ type: 'progress', progress: 92, stage: 'Mastering & saving instrumental MP3…' });
  await encodeMp3(outL, outR, outputPath);

  const stat = fs.statSync(outputPath);
  const durationSec = await probeDuration(outputPath);
  emit({
    type: 'done',
    fileSizeBytes: stat.size,
    durationSec,
    durationLabel: durationSec ? formatDurationSeconds(durationSec) : undefined,
  });
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
