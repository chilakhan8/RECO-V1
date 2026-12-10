import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MAX_CUTOUT_DURATION_SEC = 300; // Strictly allow tracks up to 5 minutes (300s)

export class CutoutDurationExceededError extends Error {
  readonly durationSec: number;
  readonly maxDurationSec: number;

  constructor(durationSec: number, maxDurationSec = MAX_CUTOUT_DURATION_SEC) {
    const mins = Math.floor(Math.round(durationSec) / 60);
    const secs = Math.round(durationSec) % 60;
    const formatted = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    super(
      `Skipped Cutout Music: track duration (${formatted}) exceeds the 5-minute maximum limit.`
    );
    this.name = 'CutoutDurationExceededError';
    this.durationSec = durationSec;
    this.maxDurationSec = maxDurationSec;
  }
}

export interface VocalRemovalResult {
  outputPath: string;
  fileName: string;
  fileSizeBytes: number;
  durationLabel?: string;
  durationSec?: number;
  engine: 'uvr-mdx-net-inst-hq3' | 'studio-dsp-fallback';
}

export interface SeparationProgressEvent {
  progress: number; // 0..100
  stage: string;
}

/**
 * External Cloud Storage Configuration (zero AI models or native ONNX runtimes in the app bundle).
 * All large AI assets are downloaded dynamically on demand into OS temp storage (`os.tmpdir()`)
 * and cached across requests for fast subsequent vocal isolation.
 */
const MDX_MODEL_FILENAME = 'UVR-MDX-NET-Inst_HQ_3.onnx';
const DEFAULT_MDX_MODEL_URLS = [
  'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Inst_HQ_3.onnx',
  'https://huggingface.co/seanghay/uvr_models/resolve/main/UVR-MDX-NET-Inst_HQ_3.onnx',
];

const ORT_VERSION = '1.31.1';
const DEFAULT_ORT_NODE_TARBALL_URL = `https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-${ORT_VERSION}.tgz`;
const DEFAULT_ORT_COMMON_TARBALL_URL = `https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-${ORT_VERSION}.tgz`;

const RUNTIME_CACHE_ROOT = path.join(os.tmpdir(), 'reco-cutout-runtime');
const MODELS_CACHE_DIR = path.join(RUNTIME_CACHE_ROOT, 'models');
const MDX_MODEL_PATH = path.join(MODELS_CACHE_DIR, MDX_MODEL_FILENAME);
const ORT_CACHE_DIR = path.join(
  RUNTIME_CACHE_ROOT,
  `ort-${ORT_VERSION}-${process.platform}-${process.arch}`
);
const ORT_ENTRY_PATH = path.join(
  ORT_CACHE_DIR,
  'node_modules',
  'onnxruntime-node',
  'dist',
  'index.js'
);
const WORKER_PATH = path.resolve(__dirname, 'cutoutWorker.mjs');

let modelDownloadPromise: Promise<string> | null = null;
let ortRuntimePromise: Promise<string> | null = null;
let inferenceChain: Promise<void> = Promise.resolve();

function validateExternalHttpsUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('External cloud asset URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error('External cloud asset URL cannot target private or loopback addresses.');
  }
  return parsed.toString();
}

function getConfiguredModelUrls(): string[] {
  const custom = process.env.CUTOUT_MODEL_URL?.trim();
  if (custom) {
    return [validateExternalHttpsUrl(custom), ...DEFAULT_MDX_MODEL_URLS];
  }
  return DEFAULT_MDX_MODEL_URLS;
}

async function downloadFileStreaming(url: string, destPath: string, timeoutMs: number): Promise<void> {
  const safeUrl = validateExternalHttpsUrl(url);
  const res = await fetch(safeUrl, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Cloud asset download failed (${res.status}) for ${new URL(safeUrl).hostname}`);
  }
  const tmpPath = `${destPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const outStream = fs.createWriteStream(tmpPath);
    await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), outStream);
    const stat = fs.statSync(tmpPath);
    if (stat.size < 50_000_000) {
      throw new Error(`Downloaded neural model file was incomplete (${stat.size} bytes).`);
    }
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup failure
      }
    }
    throw err;
  }
}

async function ensureMdxModelDownloaded(
  onProgress?: (ev: SeparationProgressEvent) => void
): Promise<string> {
  if (fs.existsSync(MDX_MODEL_PATH) && fs.statSync(MDX_MODEL_PATH).size > 50_000_000) {
    return MDX_MODEL_PATH;
  }
  if (!modelDownloadPromise) {
    modelDownloadPromise = (async () => {
      fs.mkdirSync(MODELS_CACHE_DIR, { recursive: true });
      onProgress?.({ progress: 8, stage: 'Loading neural vocal model from cloud storage…' });
      const urls = getConfiguredModelUrls();
      let lastErr: unknown = null;
      for (const candidateUrl of urls) {
        try {
          await downloadFileStreaming(candidateUrl, MDX_MODEL_PATH, 120_000);
          return MDX_MODEL_PATH;
        } catch (err) {
          lastErr = err;
          console.warn(
            `[CutoutMusic] Cloud model fetch failed from ${new URL(candidateUrl).hostname}:`,
            err instanceof Error ? err.message : err
          );
        }
      }
      throw lastErr instanceof Error
        ? lastErr
        : new Error('Unable to download vocal isolation model from cloud storage.');
    })().finally(() => {
      modelDownloadPromise = null;
    });
  }
  return modelDownloadPromise;
}

async function streamExtractTarball(
  rawUrl: string,
  destDir: string,
  extraTarArgs: string[] = []
): Promise<void> {
  const safeUrl = validateExternalHttpsUrl(rawUrl);
  const res = await fetch(safeUrl, {
    redirect: 'follow',
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Runtime download failed (${res.status})`);
  }

  fs.mkdirSync(destDir, { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const tar = spawn('tar', ['-xz', '--strip-components=1', '-C', destDir, ...extraTarArgs], {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    tar.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 2048) stderr += d.toString('utf8');
    });
    tar.on('error', reject);
    tar.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`tar extraction exited with ${code ?? -1}: ${stderr.trim()}`));
    });

    (async () => {
      try {
        for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
          if (!tar.stdin.write(chunk)) {
            await new Promise<void>((r) => tar.stdin.once('drain', r));
          }
        }
        tar.stdin.end();
      } catch (err) {
        try {
          tar.kill('SIGKILL');
        } catch {
          // ignore
        }
        reject(err);
      }
    })();
  });
}

/**
 * Dynamically downloads ONLY the current platform's native ONNX Runtime binary into OS temp cache
 * (`os.tmpdir()/reco-cutout-runtime/`), keeping ~294 MB of multi-platform binaries completely out
 * of the published application bundle.
 */
async function ensureOnnxRuntimeReady(
  onProgress?: (ev: SeparationProgressEvent) => void
): Promise<string> {
  if (fs.existsSync(ORT_ENTRY_PATH)) {
    return ORT_ENTRY_PATH;
  }

  if (!ortRuntimePromise) {
    ortRuntimePromise = (async () => {
      fs.mkdirSync(RUNTIME_CACHE_ROOT, { recursive: true });
      onProgress?.({ progress: 7, stage: 'Initializing cloud AI audio engine…' });

      const stagingDir = `${ORT_CACHE_DIR}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      const nodePkgDir = path.join(stagingDir, 'node_modules', 'onnxruntime-node');
      const commonPkgDir = path.join(stagingDir, 'node_modules', 'onnxruntime-common');

      const ortNodeUrl =
        process.env.CUTOUT_ORT_NODE_TARBALL_URL?.trim() || DEFAULT_ORT_NODE_TARBALL_URL;
      const ortCommonUrl =
        process.env.CUTOUT_ORT_COMMON_TARBALL_URL?.trim() || DEFAULT_ORT_COMMON_TARBALL_URL;

      try {
        await Promise.all([
          streamExtractTarball(ortCommonUrl, commonPkgDir),
          streamExtractTarball(ortNodeUrl, nodePkgDir, [
            '--wildcards',
            'package/package.json',
            'package/dist/*',
            `package/bin/napi-v*/${process.platform}/${process.arch}/*`,
          ]),
        ]);

        const stagedEntry = path.join(nodePkgDir, 'dist', 'index.js');
        if (!fs.existsSync(stagedEntry)) {
          throw new Error('Cloud ONNX Runtime extraction did not produce dist/index.js.');
        }

        if (!fs.existsSync(ORT_CACHE_DIR)) {
          fs.renameSync(stagingDir, ORT_CACHE_DIR);
        } else {
          fs.rmSync(stagingDir, { recursive: true, force: true });
        }

        return ORT_ENTRY_PATH;
      } catch (err) {
        try {
          fs.rmSync(stagingDir, { recursive: true, force: true });
        } catch {
          // ignore
        }
        throw err;
      }
    })().finally(() => {
      ortRuntimePromise = null;
    });
  }

  return ortRuntimePromise;
}

/**
 * Fallback 3-band frequency-selective Mid/Side DSP filtergraph (only used if the cloud neural
 * runtime cannot be reached in an offline environment).
 */
const FALLBACK_DSP_FILTERGRAPH = [
  '[0:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=3[lo][mid][hi]',
  '[lo]lowpass=f=220,lowpass=f=220[bass]',
  '[mid]highpass=f=220,lowpass=f=4200,stereotools=mlev=0.02:slev=1.45,equalizer=f=1200:width_type=o:width=1.4:g=-4,equalizer=f=2800:width_type=o:width=1.2:g=-3.5[mid_inst]',
  '[hi]highpass=f=4200,stereotools=mlev=0.18:slev=1.35[hi_inst]',
  '[bass][mid_inst][hi_inst]amix=inputs=3:normalize=0,dynaudnorm=f=150:g=15:p=0.92,alimiter=limit=0.92[out]',
].join(';');

function formatDurationSeconds(totalSeconds: number): string | undefined {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return undefined;
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

async function probeDurationSeconds(filePath: string): Promise<number | undefined> {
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

/**
 * Spawns the isolated Node.js neural separation worker process (`cutoutWorker.mjs`).
 * Keeps Express/WebSocket latency near 0ms and frees 100% of ONNX Runtime RAM upon exit.
 */
function runNeuralWorkerProcess(
  inputPath: string,
  outputPath: string,
  modelPath: string,
  ortEntryPath: string,
  onProgress?: (ev: SeparationProgressEvent) => void
): Promise<{ fileSizeBytes: number; durationSec?: number; durationLabel?: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [WORKER_PATH, inputPath, outputPath, modelPath, ortEntryPath],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );

    let stdoutBuf = '';
    let stderrBuf = '';
    let donePayload: { fileSizeBytes: number; durationSec?: number; durationLabel?: string } | null =
      null;

    // 12-minute safety ceiling so full 5-minute tracks complete smoothly on 2 CPU cores
    const timeout = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new Error('Neural vocal isolation timed out.'));
    }, 12 * 60 * 1000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      let nl = stdoutBuf.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          try {
            const msg = JSON.parse(line) as {
              type?: string;
              progress?: number;
              stage?: string;
              fileSizeBytes?: number;
              durationSec?: number;
              durationLabel?: string;
            };
            if (msg.type === 'progress' && typeof msg.progress === 'number') {
              onProgress?.({
                progress: msg.progress,
                stage: msg.stage || 'Isolating pure instrumental…',
              });
            } else if (msg.type === 'done' && typeof msg.fileSizeBytes === 'number') {
              donePayload = {
                fileSizeBytes: msg.fileSizeBytes,
                durationSec: msg.durationSec,
                durationLabel: msg.durationLabel,
              };
            }
          } catch {
            // ignore non-JSON output lines
          }
        }
        nl = stdoutBuf.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 4096) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && donePayload) {
        resolve(donePayload);
      } else {
        reject(
          new Error(
            stderrBuf.trim() || `Neural vocal isolation worker exited with code ${code ?? -1}.`
          )
        );
      }
    });
  });
}

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = inferenceChain.then(fn, fn);
  inferenceChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

/**
 * Runs studio-grade neural vocal removal (UVR-MDX-NET-Inst_HQ_3) in an isolated worker process,
 * dynamically loading both the AI model and ONNX engine from external cloud storage into OS temp
 * cache, and writes the separated instrumental stereo MP3 (256 kbps) into `outputDir`.
 */
export async function isolateInstrumentalTrack(options: {
  sourceFilePath?: string;
  sourceBuffer?: Buffer;
  sourceExt?: string;
  outputDir: string;
  onProgress?: (ev: SeparationProgressEvent) => void;
}): Promise<VocalRemovalResult> {
  const resolvedOutDir = path.resolve(options.outputDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });

  const fileUuid = crypto.randomUUID();
  const fileName = `${fileUuid}.mp3`;
  const outputPath = path.resolve(resolvedOutDir, fileName);
  if (!outputPath.startsWith(resolvedOutDir + path.sep)) {
    throw new Error('Invalid cutout output destination.');
  }

  let tempInputPath: string | null = null;
  let inputPath = options.sourceFilePath || '';

  try {
    if (!inputPath) {
      if (!options.sourceBuffer || options.sourceBuffer.length === 0) {
        throw new Error('Missing audio source for vocal removal.');
      }
      const safeExt = (options.sourceExt || 'm4a').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'm4a';
      tempInputPath = path.join(os.tmpdir(), `reco-cutout-in-${fileUuid}.${safeExt}`);
      fs.writeFileSync(tempInputPath, options.sourceBuffer);
      inputPath = tempInputPath;
    }

    // Authoritative duration check on the actual audio file BEFORE downloading models or running isolation
    options.onProgress?.({ progress: 6, stage: 'Checking full track duration…' });
    const inputDurationSec = await probeDurationSeconds(inputPath);
    if (inputDurationSec && inputDurationSec > MAX_CUTOUT_DURATION_SEC + 0.5) {
      throw new CutoutDurationExceededError(inputDurationSec, MAX_CUTOUT_DURATION_SEC);
    }

    let engine: VocalRemovalResult['engine'] = 'uvr-mdx-net-inst-hq3';
    let workerResult: { fileSizeBytes: number; durationSec?: number; durationLabel?: string } | null =
      null;

    try {
      const [ortEntryPath, modelPath] = await Promise.all([
        ensureOnnxRuntimeReady(options.onProgress),
        ensureMdxModelDownloaded(options.onProgress),
      ]);
      workerResult = await runSerialized(() =>
        runNeuralWorkerProcess(inputPath, outputPath, modelPath, ortEntryPath, options.onProgress)
      );
    } catch (neuralErr) {
      if (neuralErr instanceof CutoutDurationExceededError) {
        throw neuralErr;
      }
      console.warn(
        '[CutoutMusic] Cloud neural MDX-Net worker unavailable, falling back to 3-band spectral DSP:',
        neuralErr instanceof Error ? neuralErr.message : neuralErr
      );
      engine = 'studio-dsp-fallback';
      options.onProgress?.({ progress: 55, stage: 'Applying studio spectral vocal removal…' });
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          inputPath,
          '-filter_complex',
          FALLBACK_DSP_FILTERGRAPH,
          '-map',
          '[out]',
          '-vn',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '256k',
          '-ar',
          '44100',
          '-ac',
          '2',
          outputPath,
        ],
        { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 }
      );
    }

    if (!fs.existsSync(outputPath)) {
      throw new Error('Instrumental separation did not produce an output file.');
    }
    const stat = fs.statSync(outputPath);
    if (stat.size < 1024) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // ignore
      }
      throw new Error('Separated instrumental file was unexpectedly empty.');
    }

    const durationSec = workerResult?.durationSec ?? (await probeDurationSeconds(outputPath));
    options.onProgress?.({ progress: 100, stage: 'Saved to Library · Cutout Music' });
    return {
      outputPath,
      fileName,
      fileSizeBytes: stat.size,
      durationSec,
      durationLabel:
        workerResult?.durationLabel ?? (durationSec ? formatDurationSeconds(durationSec) : undefined),
      engine,
    };
  } catch (err) {
    if (fs.existsSync(outputPath)) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // ignore
      }
    }
    throw err;
  } finally {
    if (tempInputPath && fs.existsSync(tempInputPath)) {
      try {
        fs.unlinkSync(tempInputPath);
      } catch {
        // ignore
      }
    }
  }
}
