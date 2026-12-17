import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  cosineSimilarity,
  DEFAULT_FACE_PAD_THRESHOLD,
  DEFAULT_FACE_PAD_UNCERTAIN_MARGIN,
  DEFAULT_WIDE_TIGHT_BINDING_MIN,
  ERROR_CODES,
  MINIFASNET_V2_MODEL_SHA256,
  MINIFASNET_V2_MODEL_VERSION,
  MINIFASNET_V2_PREPROCESS_VERSION,
  PAD_INFERENCE_TIMEOUT_MS,
  YUNET_MODEL_SHA256,
  YUNET_MODEL_VERSION,
  type FaceGateReasonCode,
  type LivenessChallengeType,
  type PadDecision,
} from '@librarypilot/shared';
import { AppError } from '../../utils/errors.js';
import { decodeBase64Image, type FaceEmbeddingEngine } from './faceEngine.service.js';

export interface PadChallengeStepInput {
  action: LivenessChallengeType;
  imageBase64: string;
  wideContextBase64?: string;
}

export interface PadChallengeEvidenceDetail {
  action: LivenessChallengeType;
  verified: boolean;
  deltaYaw: number | null;
  eyeRegionDiff: number | null;
  note: string;
}

export interface PadEvaluationResult {
  decision: PadDecision;
  reasonCode: FaceGateReasonCode | null;
  reasonMessage: string;
  padScore: number | null;
  printScore: number | null;
  replayScore: number | null;
  margin: number | null;
  crossCropSimilarity: number | null;
  challengeVerified: boolean;
  challengeDetails: PadChallengeEvidenceDetail[];
  modelVersion: string;
  preprocessVersion: string;
  yunetModelVersion: string;
  latencyMs: number;
  limitationNotes: string[];
}

export interface FacePadEngine {
  getStatus(): Promise<{
    available: boolean;
    padModelVersion: string;
    padPreprocessVersion: string;
    yunetModelVersion: string;
    padModelPath: string;
    yunetModelPath: string;
    reason?: string;
  }>;
  evaluateVerificationEvidence(params: {
    wideContextBase64?: string;
    tightProbeBase64: string;
    tightProbeEmbedding: number[];
    faceEngine: FaceEmbeddingEngine;
    challengeSteps?: PadChallengeStepInput[];
    padThreshold?: number;
    uncertainMargin?: number;
    bindingMinSimilarity?: number;
    timeoutMs?: number;
    verifyChallengeEvidence?: boolean;
  }): Promise<PadEvaluationResult>;
}

export interface YuNetFaceDetection {
  score: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** [rightEyeInViewerLeft, leftEyeInViewerRight, noseTip, mouthRight, mouthLeft] */
  lm: Array<{ x: number; y: number }>;
}

function softmax3(logits: number[]): [number, number, number] {
  const a = logits[0] ?? 0;
  const b = logits[1] ?? 0;
  const c = logits[2] ?? 0;
  const maxVal = Math.max(a, b, c);
  const ea = Math.exp(a - maxVal);
  const eb = Math.exp(b - maxVal);
  const ec = Math.exp(c - maxVal);
  const sum = ea + eb + ec || 1;
  return [ea / sum, eb / sum, ec / sum];
}

function computeIoU(a: YuNetFaceDetection, b: YuNetFaceDetection): number {
  const ax2 = a.x + a.w;
  const ay2 = a.y + a.h;
  const bx2 = b.x + b.w;
  const by2 = b.y + b.h;
  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

export function decodeYuNetOutputs(
  outputs: Record<string, { data: Float32Array | ArrayLike<number> }>,
  imgW: number,
  imgH: number,
  scoreThresh = 0.5,
  nmsIouThresh = 0.3,
): YuNetFaceDetection[] {
  const strides = [8, 16, 32] as const;
  const rawDets: YuNetFaceDetection[] = [];
  const scaleX = imgW / 640;
  const scaleY = imgH / 640;

  for (const stride of strides) {
    const cls = outputs[`cls_${stride}`]?.data;
    const obj = outputs[`obj_${stride}`]?.data;
    const bbox = outputs[`bbox_${stride}`]?.data;
    const kps = outputs[`kps_${stride}`]?.data;
    if (!cls || !obj || !bbox || !kps) continue;

    const cols = 640 / stride;
    const rows = 640 / stride;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        const cScore = Math.max(0, Math.min(1, Number(cls[idx] ?? 0)));
        const oScore = Math.max(0, Math.min(1, Number(obj[idx] ?? 0)));
        const score = Math.sqrt(cScore * oScore);
        if (score < scoreThresh) continue;

        const cx = (c + Number(bbox[idx * 4] ?? 0)) * stride * scaleX;
        const cy = (r + Number(bbox[idx * 4 + 1] ?? 0)) * stride * scaleY;
        const w = Math.exp(Number(bbox[idx * 4 + 2] ?? 0)) * stride * scaleX;
        const h = Math.exp(Number(bbox[idx * 4 + 3] ?? 0)) * stride * scaleY;

        const lm: Array<{ x: number; y: number }> = [];
        for (let k = 0; k < 5; k += 1) {
          lm.push({
            x: (c + Number(kps[idx * 10 + k * 2] ?? 0)) * stride * scaleX,
            y: (r + Number(kps[idx * 10 + k * 2 + 1] ?? 0)) * stride * scaleY,
          });
        }

        rawDets.push({
          score,
          x: cx - w / 2,
          y: cy - h / 2,
          w,
          h,
          lm,
        });
      }
    }
  }

  rawDets.sort((a, b) => b.score - a.score);
  const kept: YuNetFaceDetection[] = [];
  for (const det of rawDets) {
    if (kept.every((k) => computeIoU(det, k) < nmsIouThresh)) {
      kept.push(det);
    }
  }
  return kept;
}

/**
 * Computes Silent-Face-Anti-Spoofing bounding box expansion (`scale = 2.7`)
 * matching `src/generate_patches.py::CropImage._get_new_box`.
 */
export function computeExpandedPadBox(
  srcW: number,
  srcH: number,
  bbox: { x: number; y: number; w: number; h: number },
  targetScale = 2.7,
): { left: number; top: number; width: number; height: number } {
  const boxW = Math.max(8, bbox.w);
  const boxH = Math.max(8, bbox.h);
  const effScale = Math.min((srcH - 1) / boxH, (srcW - 1) / boxW, targetScale);
  const newW = boxW * effScale;
  const newH = boxH * effScale;
  const cx = bbox.x + boxW / 2;
  const cy = bbox.y + boxH / 2;

  let x1 = cx - newW / 2;
  let y1 = cy - newH / 2;
  let x2 = cx + newW / 2;
  let y2 = cy + newH / 2;

  if (x1 < 0) {
    x2 -= x1;
    x1 = 0;
  }
  if (y1 < 0) {
    y2 -= y1;
    y1 = 0;
  }
  if (x2 > srcW - 1) {
    x1 -= x2 - srcW + 1;
    x2 = srcW - 1;
  }
  if (y2 > srcH - 1) {
    y1 -= y2 - srcH + 1;
    y2 = srcH - 1;
  }

  const left = Math.max(0, Math.floor(x1));
  const top = Math.max(0, Math.floor(y1));
  const right = Math.min(srcW - 1, Math.floor(x2));
  const bottom = Math.min(srcH - 1, Math.floor(y2));
  return {
    left,
    top,
    width: Math.max(16, Math.min(srcW - left, right - left + 1)),
    height: Math.max(16, Math.min(srcH - top, bottom - top + 1)),
  };
}

function computeYawIndex(det: YuNetFaceDetection): number | null {
  const leftInImgEye = det.lm[0];
  const rightInImgEye = det.lm[1];
  const nose = det.lm[2];
  if (!leftInImgEye || !rightInImgEye || !nose) return null;
  const eyeMidX = (leftInImgEye.x + rightInImgEye.x) / 2;
  const eyeSpan = Math.max(8, Math.abs(rightInImgEye.x - leftInImgEye.x));
  return (nose.x - eyeMidX) / eyeSpan;
}

function measureRegionMeanAbsDiff(
  rgbA: Uint8Array,
  rgbB: Uint8Array,
  imgSize: number,
  boxes: Array<{ x: number; y: number; w: number; h: number }>,
): number {
  let sum = 0;
  let count = 0;
  for (const box of boxes) {
    const x1 = Math.max(0, Math.floor(box.x));
    const y1 = Math.max(0, Math.floor(box.y));
    const x2 = Math.min(imgSize - 1, Math.floor(box.x + box.w));
    const y2 = Math.min(imgSize - 1, Math.floor(box.y + box.h));
    for (let y = y1; y <= y2; y += 1) {
      for (let x = x1; x <= x2; x += 1) {
        const idx = (y * imgSize + x) * 3;
        const lA = 0.299 * (rgbA[idx] ?? 0) + 0.587 * (rgbA[idx + 1] ?? 0) + 0.114 * (rgbA[idx + 2] ?? 0);
        const lB = 0.299 * (rgbB[idx] ?? 0) + 0.587 * (rgbB[idx + 1] ?? 0) + 0.114 * (rgbB[idx + 2] ?? 0);
        sum += Math.abs(lA - lB);
        count += 1;
      }
    }
  }
  return count > 0 ? sum / count : 0;
}

function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AppError(504, ERROR_CODES.INTERNAL_ERROR, `${label} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export interface OnnxPadEngineOptions {
  padModelPath?: string;
  yunetModelPath?: string;
  expectedPadSha256?: string;
  expectedYunetSha256?: string;
  defaultTimeoutMs?: number;
}

/**
 * Offline ONNX WASM Passive Anti-Spoofing + Independent Landmark Engine:
 * - MiniFASNetV2 (`yakhyo/face-anti-spoofing`, upstream `minivision-ai/Silent-Face-Anti-Spoofing`, Apache-2.0)
 *   Input: [1, 3, 80, 80] float32 BGR [0..255] NCHW on 2.7x expanded face context
 *   Output: [1, 3] logits -> Softmax [p_print, p_live, p_replay]
 * - OpenCV Zoo YuNet (`face_detection_yunet_2023mar.onnx`, MIT)
 *   Input: [1, 3, 640, 640] float32 BGR [0..255] NCHW
 *   Purpose: Server-authoritative face bounding box + 5-landmark detection independent of client telemetry
 */
export class OnnxMiniFasNetPadEngine implements FacePadEngine {
  private readonly padModelPath: string;
  private readonly yunetModelPath: string;
  private readonly expectedPadSha256: string;
  private readonly expectedYunetSha256: string;
  private readonly defaultTimeoutMs: number;
  private sessionsPromise: Promise<{ padSession: any; yunetSession: any }> | null = null;
  private ortModule: any = null;
  private inferenceQueue: Promise<void> = Promise.resolve();
  private lastVerifyFailure: string | null = null;

  constructor(options?: OnnxPadEngineOptions) {
    this.padModelPath =
      options?.padModelPath ??
      process.env.SMART_GATE_PAD_MODEL_PATH ??
      path.resolve(process.cwd(), 'models', 'MiniFASNetV2.onnx');
    this.yunetModelPath =
      options?.yunetModelPath ??
      process.env.SMART_GATE_YUNET_MODEL_PATH ??
      path.resolve(process.cwd(), 'models', 'face_detection_yunet_2023mar.onnx');
    this.expectedPadSha256 = (options?.expectedPadSha256 ?? MINIFASNET_V2_MODEL_SHA256).toLowerCase();
    this.expectedYunetSha256 = (options?.expectedYunetSha256 ?? YUNET_MODEL_SHA256).toLowerCase();
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? PAD_INFERENCE_TIMEOUT_MS;
  }

  private async verifyAssetFile(filePath: string, minBytes: number, expectedSha: string, label: string): Promise<Buffer> {
    let st;
    try {
      st = await fs.stat(filePath);
    } catch {
      throw new AppError(
        503,
        ERROR_CODES.INTERNAL_ERROR,
        `${label} weights missing (${path.basename(filePath)}). Run download:face-models first.`,
      );
    }
    if (!st.isFile() || st.size < minBytes) {
      throw new AppError(
        503,
        ERROR_CODES.INTERNAL_ERROR,
        `${label} weights file is invalid or truncated.`,
      );
    }
    const bytes = await fs.readFile(filePath);
    const actualSha = createHash('sha256').update(bytes).digest('hex').toLowerCase();
    if (expectedSha && actualSha !== expectedSha) {
      throw new AppError(
        503,
        ERROR_CODES.INTERNAL_ERROR,
        `${label} SHA-256 verification failed (expected ${expectedSha.slice(0, 12)}..., got ${actualSha.slice(0, 12)}...).`,
      );
    }
    return bytes;
  }

  async getStatus() {
    try {
      await Promise.all([
        this.verifyAssetFile(this.padModelPath, 1_000_000, this.expectedPadSha256, 'MiniFASNetV2'),
        this.verifyAssetFile(this.yunetModelPath, 150_000, this.expectedYunetSha256, 'YuNet'),
      ]);
      this.lastVerifyFailure = null;
      return {
        available: true,
        padModelVersion: MINIFASNET_V2_MODEL_VERSION,
        padPreprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
        yunetModelVersion: YUNET_MODEL_VERSION,
        padModelPath: this.padModelPath,
        yunetModelPath: this.yunetModelPath,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'PAD ONNX models unavailable';
      this.lastVerifyFailure = reason;
      return {
        available: false,
        padModelVersion: MINIFASNET_V2_MODEL_VERSION,
        padPreprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
        yunetModelVersion: YUNET_MODEL_VERSION,
        padModelPath: this.padModelPath,
        yunetModelPath: this.yunetModelPath,
        reason,
      };
    }
  }

  private async getSessions() {
    if (this.sessionsPromise) return this.sessionsPromise;
    this.sessionsPromise = (async () => {
      const [padBytes, yunetBytes] = await Promise.all([
        this.verifyAssetFile(this.padModelPath, 1_000_000, this.expectedPadSha256, 'MiniFASNetV2'),
        this.verifyAssetFile(this.yunetModelPath, 150_000, this.expectedYunetSha256, 'YuNet'),
      ]);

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
        const sessionOpts = {
          executionProviders: ['wasm'] as string[],
          logSeverityLevel: 3 as const,
          enableCpuMemArena: false,
          enableMemPattern: false,
        };
        const padSession = await ort.InferenceSession.create(padBytes, sessionOpts);
        const yunetSession = await ort.InferenceSession.create(yunetBytes, sessionOpts);
        return { padSession, yunetSession };
      } catch (err) {
        throw new AppError(
          503,
          ERROR_CODES.INTERNAL_ERROR,
          `Failed initializing PAD/YuNet ONNX sessions: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    })();

    try {
      return await this.sessionsPromise;
    } catch (err) {
      this.sessionsPromise = null;
      throw err;
    }
  }

  private async detectFacesWithYuNet(
    yunetSession: any,
    imageBuffer: Buffer,
    origW: number,
    origH: number,
    scoreThresh = 0.5,
  ): Promise<YuNetFaceDetection[]> {
    const ort = this.ortModule;
    const { data } = await sharp(imageBuffer)
      .removeAlpha()
      .resize(640, 640, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const area = 640 * 640;
    const tensorData = new Float32Array(3 * area);
    for (let i = 0; i < area; i += 1) {
      tensorData[i] = data[i * 3 + 2] ?? 0; // BGR [0..255]
      tensorData[area + i] = data[i * 3 + 1] ?? 0;
      tensorData[2 * area + i] = data[i * 3] ?? 0;
    }

    const inputName = yunetSession.inputNames[0] ?? 'input';
    const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
    let outputs: Record<string, any> | null = null;
    try {
      outputs = await yunetSession.run({ [inputName]: inputTensor });
      return decodeYuNetOutputs(outputs ?? {}, origW, origH, scoreThresh);
    } finally {
      inputTensor.dispose?.();
      if (outputs) {
        Object.values(outputs).forEach((t) => t?.dispose?.());
      }
    }
  }

  private async extractSfaceForBuffer(
    faceEngine: FaceEmbeddingEngine,
    rgb112: Uint8Array,
  ): Promise<number[]> {
    if (typeof faceEngine.extractEmbeddingFromRgb112 === 'function') {
      const res = await faceEngine.extractEmbeddingFromRgb112(rgb112);
      return res.embedding;
    }
    const jpg = await sharp(Buffer.from(rgb112), {
      raw: { width: 112, height: 112, channels: 3 },
    })
      .jpeg({ quality: 92 })
      .toBuffer();
    const res = await faceEngine.extractEmbedding(`data:image/jpeg;base64,${jpg.toString('base64')}`);
    return res.embedding;
  }

  async evaluateVerificationEvidence(params: {
    wideContextBase64?: string;
    tightProbeBase64: string;
    tightProbeEmbedding: number[];
    faceEngine: FaceEmbeddingEngine;
    challengeSteps?: PadChallengeStepInput[];
    padThreshold?: number;
    uncertainMargin?: number;
    bindingMinSimilarity?: number;
    timeoutMs?: number;
    verifyChallengeEvidence?: boolean;
  }): Promise<PadEvaluationResult> {
    const startedMs = Date.now();
    const padThreshold = params.padThreshold ?? DEFAULT_FACE_PAD_THRESHOLD;
    const uncertainMargin = params.uncertainMargin ?? DEFAULT_FACE_PAD_UNCERTAIN_MARGIN;
    const bindingMin = params.bindingMinSimilarity ?? DEFAULT_WIDE_TIGHT_BINDING_MIN;
    const timeoutMs = params.timeoutMs ?? this.defaultTimeoutMs;
    const limitationNotes = [
      'MiniFASNetV2 provides passive RGB spoof texture/screen-replay classification without iBeta Level 1/2 hardware depth/IR certification.',
      'Server-side blink evidence validates aligned eye-region change + neutral head pose via 5-point YuNet landmarks rather than a full 468-point ONNX eye-aperture mesh.',
    ];

    if (!params.wideContextBase64) {
      return {
        decision: 'ERROR',
        reasonCode: 'PAD_CROP_MISMATCH',
        reasonMessage: 'Wide-context 2.7x anti-spoofing frame is required.',
        padScore: null,
        printScore: null,
        replayScore: null,
        margin: null,
        crossCropSimilarity: null,
        challengeVerified: false,
        challengeDetails: [],
        modelVersion: MINIFASNET_V2_MODEL_VERSION,
        preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
        yunetModelVersion: YUNET_MODEL_VERSION,
        latencyMs: Date.now() - startedMs,
        limitationNotes,
      };
    }

    const runWork = async (): Promise<PadEvaluationResult> => {
      // Serialize ONNX inference calls so bounded server RAM is never exceeded
      let release!: () => void;
      const prev = this.inferenceQueue;
      this.inferenceQueue = new Promise<void>((res) => {
        release = res;
      });
      await prev;

      try {
        const { padSession, yunetSession } = await this.getSessions();
        const ort = this.ortModule;

        // 1. Decode wide PAD frame and verify face independently via YuNet (0 trust in client bbox)
        const wideBuf = decodeBase64Image(params.wideContextBase64!);
        const wideMeta = await sharp(wideBuf).metadata();
        const wideW = wideMeta.width ?? 0;
        const wideH = wideMeta.height ?? 0;
        if (wideW < 120 || wideH < 120) {
          return {
            decision: 'ERROR',
            reasonCode: 'PAD_CROP_MISMATCH',
            reasonMessage: `Wide-context PAD image is too small (${wideW}x${wideH}).`,
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity: null,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        const wideFaces = await this.detectFacesWithYuNet(yunetSession, wideBuf, wideW, wideH, 0.48);
        if (wideFaces.length === 0) {
          return {
            decision: 'UNCERTAIN',
            reasonCode: 'NO_FACE_DETECTED',
            reasonMessage: 'Server face detector could not locate a clear face inside the wide PAD frame.',
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity: null,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }
        if (wideFaces.length > 1) {
          return {
            decision: 'SPOOF',
            reasonCode: 'MULTIPLE_FACES',
            reasonMessage: 'Multiple faces detected inside wide anti-spoofing frame.',
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity: null,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        const wideDet = wideFaces[0]!;
        const wFrac = wideDet.w / wideW;
        const hFrac = wideDet.h / wideH;
        const cxFrac = (wideDet.x + wideDet.w / 2) / wideW;
        const cyFrac = (wideDet.y + wideDet.h / 2) / wideH;
        if (
          wFrac < 0.14 ||
          wFrac > 0.78 ||
          hFrac < 0.14 ||
          hFrac > 0.78 ||
          cxFrac < 0.18 ||
          cxFrac > 0.82 ||
          cyFrac < 0.18 ||
          cyFrac > 0.82
        ) {
          return {
            decision: 'UNCERTAIN',
            reasonCode: 'PAD_CROP_MISMATCH',
            reasonMessage: 'Wide PAD crop scale or centering is inconsistent with a valid 2.7x doorway capture.',
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity: null,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        // 2. Cross-crop face identity binding: extract inner 1.36x face from wide frame using server-detected bbox & roll
        const innerSide = Math.max(24, Math.round(Math.max(wideDet.w * 1.36, wideDet.h * 1.36)));
        const innerCx = wideDet.x + wideDet.w / 2;
        const innerCy = wideDet.y + wideDet.h / 2;

        const leftEye = wideDet.lm[0];
        const rightEye = wideDet.lm[1];
        let rollDeg = 0;
        if (leftEye && rightEye) {
          const dx = rightEye.x - leftEye.x;
          const dy = rightEye.y - leftEye.y;
          if (Math.hypot(dx, dy) > 4) {
            rollDeg = Math.max(-34, Math.min(34, (Math.atan2(dy, dx) * 180) / Math.PI));
          }
        }

        const paddedSide = Math.abs(rollDeg) >= 1.5 ? Math.ceil(innerSide * 1.35) : innerSide;
        const extractSize = Math.min(Math.min(wideW, wideH), Math.max(24, paddedSide));
        const exLeft = Math.max(0, Math.min(wideW - extractSize, Math.round(innerCx - extractSize / 2)));
        const exTop = Math.max(0, Math.min(wideH - extractSize, Math.round(innerCy - extractSize / 2)));

        let innerPipe = sharp(wideBuf).extract({
          left: exLeft,
          top: exTop,
          width: Math.max(16, extractSize),
          height: Math.max(16, extractSize),
        });
        if (Math.abs(rollDeg) >= 1.5) {
          const rotBuf = await innerPipe
            .rotate(-rollDeg, { background: { r: 0, g: 0, b: 0 } })
            .toBuffer();
          const rotMeta = await sharp(rotBuf).metadata();
          const rw = rotMeta.width ?? extractSize;
          const rh = rotMeta.height ?? extractSize;
          const cropSide = Math.min(rw, rh, innerSide);
          innerPipe = sharp(rotBuf).extract({
            left: Math.max(0, Math.floor((rw - cropSide) / 2)),
            top: Math.max(0, Math.floor((rh - cropSide) / 2)),
            width: Math.max(16, cropSide),
            height: Math.max(16, cropSide),
          });
        }
        const { data: innerRgb } = await innerPipe
          .removeAlpha()
          .resize(112, 112, { fit: 'cover' })
          .raw()
          .toBuffer({ resolveWithObject: true });

        const innerEmbedding = await this.extractSfaceForBuffer(
          params.faceEngine,
          new Uint8Array(innerRgb.buffer, innerRgb.byteOffset, innerRgb.byteLength),
        );
        const crossCropSimilarity = Number(
          cosineSimilarity(innerEmbedding, params.tightProbeEmbedding).toFixed(4),
        );

        if (crossCropSimilarity < bindingMin) {
          return {
            decision: 'SPOOF',
            reasonCode: 'PAD_CROP_MISMATCH',
            reasonMessage: `Wide PAD frame and tight SFace crop do not depict the same face (sim=${crossCropSimilarity.toFixed(2)} < ${bindingMin.toFixed(2)}).`,
            padScore: null,
            printScore: null,
            replayScore: null,
            margin: null,
            crossCropSimilarity,
            challengeVerified: false,
            challengeDetails: [],
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        // 3. MiniFASNetV2 inference on server-recentered 2.7x wide crop (80x80 BGR float32 [0..255] NCHW)
        const padBox = computeExpandedPadBox(wideW, wideH, wideDet, 2.7);
        const { data: padRgb80 } = await sharp(wideBuf)
          .extract(padBox)
          .removeAlpha()
          .resize(80, 80, { fit: 'fill' })
          .raw()
          .toBuffer({ resolveWithObject: true });

        const area80 = 80 * 80;
        const padTensorData = new Float32Array(3 * area80);
        for (let i = 0; i < area80; i += 1) {
          padTensorData[i] = padRgb80[i * 3 + 2] ?? 0; // B
          padTensorData[area80 + i] = padRgb80[i * 3 + 1] ?? 0; // G
          padTensorData[2 * area80 + i] = padRgb80[i * 3] ?? 0; // R
        }

        const padInputName = padSession.inputNames[0] ?? 'input';
        const padInputTensor = new ort.Tensor('float32', padTensorData, [1, 3, 80, 80]);
        let padOutputs: Record<string, any> | null = null;
        let probs: [number, number, number];
        try {
          padOutputs = await padSession.run({ [padInputName]: padInputTensor });
          const outName = padSession.outputNames[0] ?? Object.keys(padOutputs ?? {})[0]!;
          const rawLogits = Array.from((padOutputs?.[outName]?.data ?? []) as Float32Array).slice(0, 3);
          if (rawLogits.length !== 3 || rawLogits.some((v) => !Number.isFinite(v))) {
            throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Invalid MiniFASNetV2 output tensor.');
          }
          probs = softmax3(rawLogits);
        } finally {
          padInputTensor.dispose?.();
          if (padOutputs) {
            Object.values(padOutputs).forEach((t) => t?.dispose?.());
          }
        }

        const [printScore, padScore, replayScore] = probs;
        const maxSpoof = Math.max(printScore, replayScore);
        const margin = padScore - maxSpoof;

        // 4. Independent server-side liveness challenge evidence verification (zero trust in client observedDelta)
        let challengeVerified = true;
        const challengeDetails: PadChallengeEvidenceDetail[] = [];

        if (params.verifyChallengeEvidence && params.challengeSteps && params.challengeSteps.length > 0) {
          const tightBuf = decodeBase64Image(params.tightProbeBase64);
          const { data: tightRgb112 } = await sharp(tightBuf)
            .removeAlpha()
            .resize(112, 112, { fit: 'cover' })
            .raw()
            .toBuffer({ resolveWithObject: true });

          const tightDets = await this.detectFacesWithYuNet(yunetSession, tightBuf, 112, 112, 0.35);
          const baseDet = tightDets[0] ?? null;
          const baseYaw = baseDet ? computeYawIndex(baseDet) : computeYawIndex(wideDet);

          for (const step of params.challengeSteps) {
            const stepBuf = decodeBase64Image(step.imageBase64);
            const stepDets = await this.detectFacesWithYuNet(yunetSession, stepBuf, 112, 112, 0.35);
            const stepDet = stepDets[0] ?? null;

            if (!stepDet || baseYaw === null) {
              challengeVerified = false;
              challengeDetails.push({
                action: step.action,
                verified: false,
                deltaYaw: null,
                eyeRegionDiff: null,
                note: 'Server landmark detector could not confirm face pose on challenge frame.',
              });
              continue;
            }

            const stepYaw = computeYawIndex(stepDet);
            const deltaYaw = stepYaw !== null ? Number((stepYaw - baseYaw).toFixed(4)) : null;

            if (step.action === 'TURN_LEFT') {
              const ok = deltaYaw !== null && deltaYaw <= -0.04;
              if (!ok) challengeVerified = false;
              challengeDetails.push({
                action: step.action,
                verified: ok,
                deltaYaw,
                eyeRegionDiff: null,
                note: ok
                  ? `YuNet nose-to-eye yaw shifted left (${deltaYaw}).`
                  : `Expected leftward yaw shift <= -0.04, got ${deltaYaw}.`,
              });
            } else if (step.action === 'TURN_RIGHT') {
              const ok = deltaYaw !== null && deltaYaw >= 0.04;
              if (!ok) challengeVerified = false;
              challengeDetails.push({
                action: step.action,
                verified: ok,
                deltaYaw,
                eyeRegionDiff: null,
                note: ok
                  ? `YuNet nose-to-eye yaw shifted right (${deltaYaw}).`
                  : `Expected rightward yaw shift >= +0.04, got ${deltaYaw}.`,
              });
            } else {
              // BLINK: confirm neutral yaw + localized eye-region pixel change vs neutral probe
              const { data: stepRgb112 } = await sharp(stepBuf)
                .removeAlpha()
                .resize(112, 112, { fit: 'cover' })
                .raw()
                .toBuffer({ resolveWithObject: true });

              const sLeftEye = stepDet.lm[0]!;
              const sRightEye = stepDet.lm[1]!;
              const eyeSpan = Math.max(18, Math.abs(sRightEye.x - sLeftEye.x));
              const boxW = Math.round(eyeSpan * 0.42);
              const boxH = Math.round(eyeSpan * 0.28);
              const eyeDiff = measureRegionMeanAbsDiff(
                new Uint8Array(stepRgb112.buffer, stepRgb112.byteOffset, stepRgb112.byteLength),
                new Uint8Array(tightRgb112.buffer, tightRgb112.byteOffset, tightRgb112.byteLength),
                112,
                [
                  { x: sLeftEye.x - boxW / 2, y: sLeftEye.y - boxH / 2, w: boxW, h: boxH },
                  { x: sRightEye.x - boxW / 2, y: sRightEye.y - boxH / 2, w: boxW, h: boxH },
                ],
              );
              const yawCentered = deltaYaw !== null && Math.abs(deltaYaw) <= 0.22;
              const ok = yawCentered && eyeDiff >= 3.0;
              if (!ok) challengeVerified = false;
              challengeDetails.push({
                action: step.action,
                verified: ok,
                deltaYaw,
                eyeRegionDiff: Number(eyeDiff.toFixed(2)),
                note: ok
                  ? `Neutral head pose (deltaYaw=${deltaYaw}) + eye-band change (diff=${eyeDiff.toFixed(1)}).`
                  : `Blink evidence insufficient (deltaYaw=${deltaYaw}, eyeDiff=${eyeDiff.toFixed(1)}).`,
              });
            }
          }
        }

        // 5. Evaluate final PAD decision cleanly (Spoof -> Uncertain -> Challenge -> Pass)
        if (maxSpoof >= padScore) {
          return {
            decision: 'SPOOF',
            reasonCode: 'PAD_SPOOF_DETECTED',
            reasonMessage: `Passive anti-spoofing detected ${printScore >= replayScore ? 'printed photograph' : 'screen replay'} presentation (live=${padScore.toFixed(2)}, spoof=${maxSpoof.toFixed(2)}).`,
            padScore: Number(padScore.toFixed(4)),
            printScore: Number(printScore.toFixed(4)),
            replayScore: Number(replayScore.toFixed(4)),
            margin: Number(margin.toFixed(4)),
            crossCropSimilarity,
            challengeVerified,
            challengeDetails,
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        if (padScore < padThreshold || margin < uncertainMargin) {
          return {
            decision: 'UNCERTAIN',
            reasonCode: 'PAD_UNCERTAIN',
            reasonMessage: `Passive anti-spoofing score is uncertain (live=${padScore.toFixed(2)} < ${padThreshold.toFixed(2)}, margin=${margin.toFixed(2)}). Hold steady in clear front light.`,
            padScore: Number(padScore.toFixed(4)),
            printScore: Number(printScore.toFixed(4)),
            replayScore: Number(replayScore.toFixed(4)),
            margin: Number(margin.toFixed(4)),
            crossCropSimilarity,
            challengeVerified,
            challengeDetails,
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        if (!challengeVerified) {
          return {
            decision: 'SPOOF',
            reasonCode: 'LIVENESS_FAILED',
            reasonMessage: 'Server-side challenge pose/eye verification did not match the requested liveness actions.',
            padScore: Number(padScore.toFixed(4)),
            printScore: Number(printScore.toFixed(4)),
            replayScore: Number(replayScore.toFixed(4)),
            margin: Number(margin.toFixed(4)),
            crossCropSimilarity,
            challengeVerified: false,
            challengeDetails,
            modelVersion: MINIFASNET_V2_MODEL_VERSION,
            preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
            yunetModelVersion: YUNET_MODEL_VERSION,
            latencyMs: Date.now() - startedMs,
            limitationNotes,
          };
        }

        return {
          decision: 'PASS',
          reasonCode: null,
          reasonMessage: `Passive anti-spoofing and independent challenge verification passed (live=${padScore.toFixed(2)}, sim=${crossCropSimilarity.toFixed(2)}).`,
          padScore: Number(padScore.toFixed(4)),
          printScore: Number(printScore.toFixed(4)),
          replayScore: Number(replayScore.toFixed(4)),
          margin: Number(margin.toFixed(4)),
          crossCropSimilarity,
          challengeVerified: true,
          challengeDetails,
          modelVersion: MINIFASNET_V2_MODEL_VERSION,
          preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
          yunetModelVersion: YUNET_MODEL_VERSION,
          latencyMs: Date.now() - startedMs,
          limitationNotes,
        };
      } finally {
        release();
      }
    };

    try {
      return await withHardTimeout(runWork(), timeoutMs, 'PAD ONNX evaluation');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PAD evaluation failed';
      const isTimeout = err instanceof AppError && err.statusCode === 504;
      return {
        decision: 'ERROR',
        reasonCode: isTimeout ? 'PAD_TIMEOUT' : 'PAD_UNAVAILABLE',
        reasonMessage: msg,
        padScore: null,
        printScore: null,
        replayScore: null,
        margin: null,
        crossCropSimilarity: null,
        challengeVerified: false,
        challengeDetails: [],
        modelVersion: MINIFASNET_V2_MODEL_VERSION,
        preprocessVersion: MINIFASNET_V2_PREPROCESS_VERSION,
        yunetModelVersion: YUNET_MODEL_VERSION,
        latencyMs: Date.now() - startedMs,
        limitationNotes,
      };
    }
  }
}
