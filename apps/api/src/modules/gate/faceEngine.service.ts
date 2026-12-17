import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  ERROR_CODES,
  l2NormalizeEmbedding,
  SFACE_EMBEDDING_DIM,
  SFACE_FP32_MODEL_SHA256,
  SFACE_INT8_MODEL_SHA256,
  SFACE_MODEL_VERSION,
  SFACE_PREPROCESS_VERSION,
} from '@librarypilot/shared';
import { AppError } from '../../utils/errors.js';

export interface ValidatedFaceImage {
  rgb112: Uint8Array;
  width: number;
  height: number;
  brightness: number;
  sharpnessScore: number;
  qualityScore: number;
}

export interface ExtractedFaceEmbedding {
  embedding: number[];
  qualityScore: number;
  modelVersion: string;
  preprocessVersion: string;
}

export interface FaceEmbeddingEngine {
  getStatus(): Promise<{
    available: boolean;
    modelVersion: string;
    preprocessVersion: string;
    modelPath: string;
    reason?: string;
  }>;
  validateSampleQuality(imageBase64: string): Promise<ValidatedFaceImage>;
  extractEmbedding(imageBase64: string): Promise<ExtractedFaceEmbedding>;
  extractEmbeddingFromRgb112?(rgb112: Uint8Array): Promise<ExtractedFaceEmbedding>;
}

export function decodeBase64Image(imageBase64: string): Buffer {
  const cleaned = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length < 32) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid or empty face image buffer.');
  }
  return buf;
}

function measureLuminanceAndSharpness(rgb112: Uint8Array): {
  brightness: number;
  sharpnessScore: number;
} {
  const size = 112;
  const luma = new Float32Array(size * size);
  let sum = 0;

  for (let i = 0; i < size * size; i += 1) {
    const r = rgb112[i * 3] ?? 0;
    const g = rgb112[i * 3 + 1] ?? 0;
    const b = rgb112[i * 3 + 2] ?? 0;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = y;
    sum += y;
  }

  const brightness = sum / (size * size);

  // Measure average high-frequency gradient magnitude inside the central face region
  let gradSum = 0;
  let gradCount = 0;
  for (let row = 16; row < 96; row += 1) {
    for (let col = 16; col < 96; col += 1) {
      const idx = row * size + col;
      const dx = Math.abs((luma[idx + 1] ?? 0) - (luma[idx - 1] ?? 0));
      const dy = Math.abs((luma[idx + size] ?? 0) - (luma[idx - size] ?? 0));
      gradSum += (dx + dy) * 0.5;
      gradCount += 1;
    }
  }

  const sharpnessScore = gradCount > 0 ? gradSum / gradCount : 0;
  return { brightness, sharpnessScore };
}

export function computeFrameDifference(
  rgbA: Uint8Array,
  rgbB: Uint8Array,
): { identicalPixels: boolean; meanAbsDiff: number } {
  const len = Math.min(rgbA.length, rgbB.length);
  if (len === 0) return { identicalPixels: true, meanAbsDiff: 0 };
  let sumDiff = 0;
  let allEqual = rgbA.length === rgbB.length;
  for (let i = 0; i < len; i += 1) {
    const d = Math.abs((rgbA[i] ?? 0) - (rgbB[i] ?? 0));
    if (d !== 0) allEqual = false;
    sumDiff += d;
  }
  return {
    identicalPixels: allEqual,
    meanAbsDiff: sumDiff / len,
  };
}

export interface OnnxFaceEngineOptions {
  customModelPath?: string;
  expectedSha256?: string;
}

/**
 * Production ONNX Runtime + Sharp face embedding engine configured for OpenCV Zoo SFace
 * (`face_recognition_sface_2021dec_int8.onnx` or `face_recognition_sface_2021dec.onnx`, Apache-2.0).
 * Uses `'onnxruntime-web/wasm'` with bounded single-thread WASM (`enableCpuMemArena: false`)
 * and SHA-256 integrity verification before creating an inference session.
 */
export class OnnxSfaceFaceEngine implements FaceEmbeddingEngine {
  private readonly modelPath: string;
  private readonly customExpectedSha256?: string;
  private sessionPromise: Promise<any> | null = null;
  private ortModule: any = null;
  private inferenceQueue: Promise<void> = Promise.resolve();
  private readonly fallbackFp32Path: string;
  private resolvedVerifiedPath: string | null = null;
  private lastVerifyFailure: string | null = null;

  constructor(optionsOrPath?: string | OnnxFaceEngineOptions) {
    const opts: OnnxFaceEngineOptions =
      typeof optionsOrPath === 'string'
        ? { customModelPath: optionsOrPath }
        : optionsOrPath ?? {};

    const defaultInt8 = path.resolve(
      process.cwd(),
      'models',
      'face_recognition_sface_2021dec_int8.onnx',
    );
    const defaultFp32 = path.resolve(
      process.cwd(),
      'models',
      'face_recognition_sface_2021dec.onnx',
    );
    this.modelPath =
      opts.customModelPath ??
      process.env.SMART_GATE_SFACE_MODEL_PATH ??
      defaultInt8;
    this.customExpectedSha256 = opts.expectedSha256?.toLowerCase();
    this.fallbackFp32Path = defaultFp32;
  }

  private getExpectedSha256ForFile(candidate: string): string | null {
    if (this.customExpectedSha256) return this.customExpectedSha256;
    const base = path.basename(candidate).toLowerCase();
    if (base === 'face_recognition_sface_2021dec_int8.onnx') return SFACE_INT8_MODEL_SHA256;
    if (base === 'face_recognition_sface_2021dec.onnx') return SFACE_FP32_MODEL_SHA256;
    return null;
  }

  private async resolveVerifiedModelPath(): Promise<string | null> {
    if (this.resolvedVerifiedPath) return this.resolvedVerifiedPath;
    this.lastVerifyFailure = null;

    const candidates = this.modelPath === this.fallbackFp32Path
      ? [this.modelPath]
      : [this.modelPath, this.fallbackFp32Path];

    for (const candidate of candidates) {
      try {
        const st = await fs.stat(candidate);
        if (!st.isFile() || st.size <= 100_000) continue;

        const expectedSha = this.getExpectedSha256ForFile(candidate);
        if (expectedSha) {
          const bytes = await fs.readFile(candidate);
          const actualSha = createHash('sha256').update(bytes).digest('hex').toLowerCase();
          if (actualSha !== expectedSha) {
            this.lastVerifyFailure = `Model integrity check failed for ${path.basename(candidate)} (expected SHA-256 ${expectedSha.slice(0, 12)}..., got ${actualSha.slice(0, 12)}...). Re-run download:face-models.`;
            continue;
          }
        }

        this.resolvedVerifiedPath = candidate;
        return candidate;
      } catch {
        // Check next candidate
      }
    }
    return null;
  }

  async getStatus() {
    const resolved = await this.resolveVerifiedModelPath();
    if (!resolved) {
      return {
        available: false,
        modelVersion: SFACE_MODEL_VERSION,
        preprocessVersion: SFACE_PREPROCESS_VERSION,
        modelPath: this.modelPath,
        reason:
          this.lastVerifyFailure ??
          'OpenCV SFace ONNX weights not found on server. Run `pnpm --filter @librarypilot/api download:face-models` to download verified Apache-2.0 weights.',
      };
    }
    return {
      available: true,
      modelVersion: SFACE_MODEL_VERSION,
      preprocessVersion: SFACE_PREPROCESS_VERSION,
      modelPath: resolved,
    };
  }

  private async getSession() {
    if (this.sessionPromise) return this.sessionPromise;
    this.sessionPromise = (async () => {
      const modelFile = await this.resolveVerifiedModelPath();
      if (!modelFile) {
        throw new AppError(
          503,
          ERROR_CODES.INTERNAL_ERROR,
          this.lastVerifyFailure ??
            'Face recognition model weights (SFace ONNX) are missing or failed SHA-256 verification. Run `download:face-models` first.',
        );
      }

      try {
        const ort = await import('onnxruntime-web/wasm');
        this.ortModule = ort;
        if (ort.env?.wasm) {
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.proxy = false;
        }
        if (ort.env) {
          ort.env.logLevel = 'error';
        }
        const bytes = await fs.readFile(modelFile);
        return await ort.InferenceSession.create(bytes, {
          executionProviders: ['wasm'],
          logSeverityLevel: 3,
          enableCpuMemArena: false,
          enableMemPattern: false,
        });
      } catch (err) {
        this.resolvedVerifiedPath = null;
        throw new AppError(
          503,
          ERROR_CODES.INTERNAL_ERROR,
          `Failed loading ONNX face model (corrupted or unsupported binary): ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    })();

    try {
      return await this.sessionPromise;
    } catch (err) {
      this.sessionPromise = null;
      throw err;
    }
  }

  async validateSampleQuality(imageBase64: string): Promise<ValidatedFaceImage> {
    const buffer = decodeBase64Image(imageBase64);
    const meta = await sharp(buffer).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (width < 64 || height < 64) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Captured face crop is too small (${width}x${height}). Move closer to the camera.`,
      );
    }

    const { data } = await sharp(buffer)
      .removeAlpha()
      .resize(112, 112, { fit: 'cover' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const rgb112 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const { brightness, sharpnessScore } = measureLuminanceAndSharpness(rgb112);

    if (brightness < 28) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Insufficient lighting detected. Please move to a better-lit position.',
      );
    }
    if (brightness > 240) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Face image is overexposed/washed out. Avoid harsh backlighting.',
      );
    }
    if (sharpnessScore < 2.2) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Captured face image is too blurry. Hold steady for 1 second and try again.',
      );
    }

    const qualityScore = Math.min(
      1,
      Math.max(0.1, Number((Math.min(1, sharpnessScore / 15) * 0.7 + 0.3).toFixed(3))),
    );

    return {
      rgb112,
      width,
      height,
      brightness: Number(brightness.toFixed(1)),
      sharpnessScore: Number(sharpnessScore.toFixed(2)),
      qualityScore,
    };
  }

  async extractEmbedding(imageBase64: string): Promise<ExtractedFaceEmbedding> {
    const validated = await this.validateSampleQuality(imageBase64);
    return this.extractEmbeddingFromRgb112(validated.rgb112, validated.qualityScore);
  }

  async extractEmbeddingFromRgb112(
    rgb112: Uint8Array,
    qualityScore = 0.85,
  ): Promise<ExtractedFaceEmbedding> {
    // Serialize ONNX inference calls so bounded server RAM is never exceeded
    let release!: () => void;
    const prev = this.inferenceQueue;
    this.inferenceQueue = new Promise<void>((res) => {
      release = res;
    });
    await prev;

    try {
      const session = await this.getSession();
      const ort = this.ortModule;

      // SFace FaceRecognizerSF expects [1, 3, 112, 112] float32 in RGB [0..255] NCHW layout
      const area = 112 * 112;
      const tensorData = new Float32Array(3 * area);
      for (let i = 0; i < area; i += 1) {
        tensorData[i] = rgb112[i * 3] ?? 0;
        tensorData[area + i] = rgb112[i * 3 + 1] ?? 0;
        tensorData[2 * area + i] = rgb112[i * 3 + 2] ?? 0;
      }

      const inputName = session.inputNames[0] ?? 'data';
      const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 112, 112]);
      let outputs: Record<string, any> | null = null;
      try {
        const runOutputs = await session.run({ [inputName]: inputTensor });
        outputs = runOutputs;
        const outputName = session.outputNames[0] ?? Object.keys(runOutputs)[0]!;
        const rawOut = Array.from(runOutputs[outputName].data as Float32Array).slice(
          0,
          SFACE_EMBEDDING_DIM,
        );

        if (rawOut.length !== SFACE_EMBEDDING_DIM) {
          throw new AppError(
            500,
            ERROR_CODES.INTERNAL_ERROR,
            `Unexpected face embedding dimension (${rawOut.length}, expected ${SFACE_EMBEDDING_DIM}).`,
          );
        }

        return {
          embedding: l2NormalizeEmbedding(rawOut),
          qualityScore,
          modelVersion: SFACE_MODEL_VERSION,
          preprocessVersion: SFACE_PREPROCESS_VERSION,
        };
      } finally {
        inputTensor.dispose?.();
        if (outputs) {
          Object.values(outputs).forEach((t) => t?.dispose?.());
        }
      }
    } finally {
      release();
    }
  }
}
