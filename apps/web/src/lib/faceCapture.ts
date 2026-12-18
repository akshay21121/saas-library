import type { FaceCaptureSampleInput, LivenessChallengeType } from '@librarypilot/shared';

export interface AnalyzedVideoFaceFrame {
  ok: boolean;
  faceCount: number;
  centeredScore: number;
  yawDeg: number;
  eyeOpenScore: number;
  brightness: number;
  isBlurry: boolean;
  guidance: string;
  alignedCropBase64?: string;
  wideContextBase64?: string;
}

export interface FaceLandmarkerController {
  analyzeFrame(video: HTMLVideoElement, captureCrop?: boolean): AnalyzedVideoFaceFrame;
  dispose(): void;
}

function estimateYawDegreesFromLandmarks(landmarks: Array<{ x: number; y: number; z?: number }>): number {
  const nose = landmarks[1];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  if (!nose || !leftCheek || !rightCheek) return 0;
  const distL = Math.max(0.001, nose.x - leftCheek.x);
  const distR = Math.max(0.001, rightCheek.x - nose.x);
  const ratio = (distL - distR) / (distL + distR);
  return Math.max(-45, Math.min(45, ratio * 55));
}

function estimateCenteredScore(landmarks: Array<{ x: number; y: number }>): {
  centeredScore: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const pt of landmarks) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const widthRatio = maxX - minX;
  const offsetDist = Math.hypot(cx - 0.5, cy - 0.5);
  const sizePenalty = widthRatio < 0.14 ? 0.3 : widthRatio > 0.84 ? 0.18 : 0;
  const centeredScore = Math.max(0, Math.min(1, 1 - offsetDist * 1.4 - sizePenalty));
  return { centeredScore, minX, maxX, minY, maxY };
}

function extractAlignedFaceCrop112(
  video: HTMLVideoElement,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  landmarks: Array<{ x: number; y: number }>,
): { imageBase64: string; brightness: number; isBlurry: boolean } {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const boxW = (bounds.maxX - bounds.minX) * vw;
  const boxH = (bounds.maxY - bounds.minY) * vh;
  const cx = ((bounds.minX + bounds.maxX) / 2) * vw;
  const cy = ((bounds.minY + bounds.maxY) / 2) * vh;

  // Enforce 1:1 square aspect ratio + in-plane eye-roll compensation for consistent SFace alignment
  const squareSide = Math.max(32, Math.max(boxW * 1.36, boxH * 1.36));
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  let rollRad = 0;
  if (leftEye && rightEye) {
    const dx = (rightEye.x - leftEye.x) * vw;
    const dy = (rightEye.y - leftEye.y) * vh;
    if (Math.hypot(dx, dy) > 8) {
      rollRad = Math.max(-0.6, Math.min(0.6, Math.atan2(dy, dx)));
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = 112;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { imageBase64: '', brightness: 0, isBlurry: true };
  }

  const scale = 112 / squareSide;
  ctx.save();
  ctx.translate(56, 56);
  ctx.rotate(-rollRad);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  ctx.drawImage(video, 0, 0, vw, vh);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, 112, 112).data;
  let lumaSum = 0;
  let gradSum = 0;
  const pxCount = 112 * 112;
  for (let i = 0; i < pxCount; i += 1) {
    const r = imgData[i * 4] ?? 0;
    const g = imgData[i * 4 + 1] ?? 0;
    const b = imgData[i * 4 + 2] ?? 0;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lumaSum += l;
    if (i > 112 && i % 112 > 1) {
      const pr = imgData[(i - 1) * 4] ?? 0;
      const pg = imgData[(i - 1) * 4 + 1] ?? 0;
      const pb = imgData[(i - 1) * 4 + 2] ?? 0;
      const pl = 0.299 * pr + 0.587 * pg + 0.114 * pb;
      gradSum += Math.abs(l - pl);
    }
  }
  const brightness = lumaSum / pxCount;
  const sharpness = gradSum / pxCount;
  const imageBase64 = canvas.toDataURL('image/jpeg', 0.92);

  return {
    imageBase64,
    brightness,
    isBlurry: sharpness < 2.2,
  };
}

/**
 * Captures unwarped 2.7x expanded face context JPEG (`160x160`) matching
 * Silent-Face-Anti-Spoofing MiniFASNetV2 (`2.7_80x80`) scale & bezel context.
 */
function extractWideContextCrop160(
  video: HTMLVideoElement,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
): string | undefined {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const boxW = Math.max(16, (bounds.maxX - bounds.minX) * vw);
  const boxH = Math.max(16, (bounds.maxY - bounds.minY) * vh);
  const effScale = Math.min((vh - 1) / boxH, (vw - 1) / boxW, 2.7);
  const newW = boxW * effScale;
  const newH = boxH * effScale;
  const cx = ((bounds.minX + bounds.maxX) / 2) * vw;
  const cy = ((bounds.minY + bounds.maxY) / 2) * vh;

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
  if (x2 > vw - 1) {
    x1 -= x2 - vw + 1;
    x2 = vw - 1;
  }
  if (y2 > vh - 1) {
    y1 -= y2 - vh + 1;
    y2 = vh - 1;
  }
  const sx = Math.max(0, Math.floor(x1));
  const sy = Math.max(0, Math.floor(y1));
  const sw = Math.max(32, Math.min(vw - sx, Math.floor(x2) - sx + 1));
  const sh = Math.max(32, Math.min(vh - sy, Math.floor(y2) - sy + 1));

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 160, 160);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Loads MediaPipe FaceLandmarker cleanly in browser contexts using locally-hosted
 * WASM runtime (`/mediapipe/wasm`) and Apache-2.0 `face_landmarker.task` (`/models/face_landmarker.task`).
 */
export async function createMediaPipeFaceLandmarker(): Promise<FaceLandmarkerController> {
  const vision = await import('@mediapipe/tasks-vision');
  const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');

  const createWithDelegate = async (delegate: 'GPU' | 'CPU') =>
    vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: '/models/face_landmarker.task',
        delegate,
      },
      outputFaceBlendshapes: true,
      runningMode: 'VIDEO',
      numFaces: 3,
      minFaceDetectionConfidence: 0.45,
      minFacePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });

  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

  let activeDelegate: 'GPU' | 'CPU' = 'GPU';
  let landmarker: Awaited<ReturnType<typeof createWithDelegate>>;

  const warmupLandmarker = (instance: Awaited<ReturnType<typeof createWithDelegate>>): boolean => {
    if (typeof document === 'undefined') return true;
    try {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      if (!ctx) return true;
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, 128, 128);
      instance.detectForVideo(c, 1);
      return true;
    } catch {
      return false;
    }
  };

  try {
    landmarker = await createWithDelegate('GPU');
    if (!warmupLandmarker(landmarker)) {
      landmarker.close();
      activeDelegate = 'CPU';
      landmarker = await createWithDelegate('CPU');
      warmupLandmarker(landmarker);
    }
  } catch {
    activeDelegate = 'CPU';
    landmarker = await createWithDelegate('CPU');
    warmupLandmarker(landmarker);
  }

  let disposed = false;
  let cpuSwapStarted = false;
  let lastTimestampMs = 1;
  let consecutiveZeroFrames = 0;
  let useCanvasFallback = isAndroid;
  let fallbackCanvas: HTMLCanvasElement | null = null;
  let fallbackCtx: CanvasRenderingContext2D | null = null;

  const nextTimestampMs = () => {
    const now = Math.round(performance.now());
    lastTimestampMs = Math.max(lastTimestampMs + 1, now);
    return lastTimestampMs;
  };

  const renderVideoToCanvas = (video: HTMLVideoElement): HTMLCanvasElement | null => {
    if (typeof document === 'undefined') return null;
    if (!fallbackCanvas) {
      fallbackCanvas = document.createElement('canvas');
      fallbackCtx = fallbackCanvas.getContext('2d', { willReadFrequently: false });
    }
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    // Downscale detection canvas to max 320px (4x fewer pixels; high-res crops still read directly from <video>)
    const scale = Math.min(1, 320 / Math.max(vw, vh));
    const dw = Math.max(160, Math.round(vw * scale));
    const dh = Math.max(120, Math.round(vh * scale));
    if (fallbackCanvas.width !== dw) fallbackCanvas.width = dw;
    if (fallbackCanvas.height !== dh) fallbackCanvas.height = dh;
    if (!fallbackCtx) return null;
    fallbackCtx.drawImage(video, 0, 0, dw, dh);
    return fallbackCanvas;
  };

  const triggerCpuFallbackAsync = () => {
    if (disposed || activeDelegate === 'CPU' || cpuSwapStarted) return;
    cpuSwapStarted = true;
    void createWithDelegate('CPU')
      .then((cpuLandmarker) => {
        if (disposed) {
          cpuLandmarker.close();
          return;
        }
        warmupLandmarker(cpuLandmarker);
        const prev = landmarker;
        landmarker = cpuLandmarker;
        activeDelegate = 'CPU';
        consecutiveZeroFrames = 0;
        prev.close();
      })
      .catch(() => {
        // Keep current delegate if CPU runtime failed to initialize
      });
  };

  return {
    analyzeFrame(video: HTMLVideoElement, captureCrop = false): AnalyzedVideoFaceFrame {
      if (disposed || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return {
          ok: false,
          faceCount: 0,
          centeredScore: 0,
          yawDeg: 0,
          eyeOpenScore: 1,
          brightness: 120,
          isBlurry: false,
          guidance: 'Initializing camera feed...',
        };
      }

      let result: ReturnType<typeof landmarker.detectForVideo> | null = null;
      if (!useCanvasFallback) {
        try {
          result = landmarker.detectForVideo(video, nextTimestampMs());
          if ((result.faceLandmarks?.length ?? 0) === 0) {
            // Switch immediately to downscaled canvas path rather than running two inferences per tick
            useCanvasFallback = true;
            const canvasFrame = renderVideoToCanvas(video);
            if (canvasFrame) {
              const canvasResult = landmarker.detectForVideo(canvasFrame, nextTimestampMs());
              if ((canvasResult.faceLandmarks?.length ?? 0) > 0) {
                result = canvasResult;
              }
            }
          }
        } catch {
          useCanvasFallback = true;
          result = null;
        }
      } else {
        const canvasFrame = renderVideoToCanvas(video);
        if (canvasFrame) {
          try {
            result = landmarker.detectForVideo(canvasFrame, nextTimestampMs());
          } catch {
            triggerCpuFallbackAsync();
          }
        }
      }

      const faces = result?.faceLandmarks ?? [];
      if (faces.length === 0) {
        consecutiveZeroFrames += 1;
        if (activeDelegate === 'GPU' && consecutiveZeroFrames >= 2) {
          triggerCpuFallbackAsync();
        }
        return {
          ok: false,
          faceCount: 0,
          centeredScore: 0,
          yawDeg: 0,
          eyeOpenScore: 1,
          brightness: 120,
          isBlurry: false,
          guidance: 'No face detected. Position face inside the frame.',
        };
      }
      consecutiveZeroFrames = 0;

      if (faces.length > 1) {
        return {
          ok: false,
          faceCount: faces.length,
          centeredScore: 0,
          yawDeg: 0,
          eyeOpenScore: 1,
          brightness: 120,
          isBlurry: false,
          guidance: 'Multiple faces detected. Only one student may stand at the gate.',
        };
      }

      const lm = faces[0]!;
      const bounds = estimateCenteredScore(lm);
      const yawDeg = estimateYawDegreesFromLandmarks(lm);

      let eyeBlinkScore = 0;
      const categories = result?.faceBlendshapes?.[0]?.categories ?? [];
      const blinkL = categories.find((c) => c.categoryName === 'eyeBlinkLeft')?.score ?? 0;
      const blinkR = categories.find((c) => c.categoryName === 'eyeBlinkRight')?.score ?? 0;
      eyeBlinkScore = (blinkL + blinkR) / 2;
      const eyeOpenScore = Math.max(0, Math.min(1, 1 - eyeBlinkScore));

      if (bounds.centeredScore < 0.55) {
        return {
          ok: false,
          faceCount: 1,
          centeredScore: bounds.centeredScore,
          yawDeg,
          eyeOpenScore,
          brightness: 120,
          isBlurry: false,
          guidance: 'Center your face inside the alignment oval.',
        };
      }

      if (!captureCrop) {
        return {
          ok: true,
          faceCount: 1,
          centeredScore: Number(bounds.centeredScore.toFixed(3)),
          yawDeg: Number(yawDeg.toFixed(1)),
          eyeOpenScore: Number(eyeOpenScore.toFixed(3)),
          brightness: 120,
          isBlurry: false,
          guidance: 'Face aligned cleanly.',
        };
      }

      const crop = extractAlignedFaceCrop112(video, bounds, lm);
      const wideContextBase64 = extractWideContextCrop160(video, bounds);
      if (crop.brightness < 28) {
        return {
          ok: false,
          faceCount: 1,
          centeredScore: bounds.centeredScore,
          yawDeg,
          eyeOpenScore,
          brightness: crop.brightness,
          isBlurry: crop.isBlurry,
          guidance: 'Low lighting detected. Move into clearer light.',
        };
      }
      if (crop.isBlurry) {
        return {
          ok: false,
          faceCount: 1,
          centeredScore: bounds.centeredScore,
          yawDeg,
          eyeOpenScore,
          brightness: crop.brightness,
          isBlurry: true,
          guidance: 'Image appears blurry. Hold steady for 1 second.',
        };
      }

      return {
        ok: true,
        faceCount: 1,
        centeredScore: Number(bounds.centeredScore.toFixed(3)),
        yawDeg: Number(yawDeg.toFixed(1)),
        eyeOpenScore: Number(eyeOpenScore.toFixed(3)),
        brightness: Number(crop.brightness.toFixed(1)),
        isBlurry: false,
        guidance: 'Capture ready.',
        alignedCropBase64: crop.imageBase64,
        ...(wideContextBase64 ? { wideContextBase64 } : {}),
      };
    },
    dispose() {
      disposed = true;
      fallbackCtx = null;
      fallbackCanvas = null;
      landmarker.close();
    },
  };
}

export function buildFaceSamplePayload(params: {
  imageBase64: string;
  wideContextBase64?: string;
  poseLabel: FaceCaptureSampleInput['poseLabel'];
  centeredScore?: number;
  yawDeg?: number;
  eyeOpenScore?: number;
}): FaceCaptureSampleInput {
  return {
    imageBase64: params.imageBase64,
    ...(params.wideContextBase64 ? { wideContextBase64: params.wideContextBase64 } : {}),
    poseLabel: params.poseLabel,
    faceCount: 1,
    centeredScore: params.centeredScore ?? 0.9,
    yawDeg: params.yawDeg ?? 0,
    eyeOpenScore: params.eyeOpenScore ?? 0.85,
  };
}

export interface CapturedLivenessStep {
  action: LivenessChallengeType;
  imageBase64: string;
  wideContextBase64?: string;
  observedDelta: number;
  capturedAtMs: number;
}

/**
 * Shared randomized liveness capture loop used by both /kiosk and Owner Virtual Testing.
 * Captures an actual aligned 112x112 JPEG frame at each completed prompt step with monotonic timestamps.
 */
export async function executeLivenessChallenge(params: {
  video: HTMLVideoElement;
  landmarker: FaceLandmarkerController;
  sequence: LivenessChallengeType[];
  onPrompt?: (action: LivenessChallengeType, guidance?: string) => void;
}): Promise<CapturedLivenessStep[]> {
  const { video, landmarker, sequence, onPrompt } = params;
  const waitMs = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  const completedSteps: CapturedLivenessStep[] = [];

  for (let idx = 0; idx < sequence.length; idx += 1) {
    const action = sequence[idx]!;
    onPrompt?.(action);
    let achieved = 0;
    let stepCrop: string | undefined;
    let stepWideCrop: string | undefined;
    let lastGuidance = '';
    const deadline = Date.now() + 5500;

    while (Date.now() < deadline) {
      // Only extract expensive JPEG + Laplacian blur crops on backup seed or when delta improves
      const fastCheck = landmarker.analyzeFrame(video, !stepCrop);
      if (fastCheck.guidance !== lastGuidance) {
        lastGuidance = fastCheck.guidance;
        onPrompt?.(action, fastCheck.guidance);
      }

      if (fastCheck.faceCount === 1) {
        if (!stepCrop && fastCheck.alignedCropBase64) {
          stepCrop = fastCheck.alignedCropBase64;
          stepWideCrop = fastCheck.wideContextBase64;
        }
        let delta = 0;
        let targetMet = false;
        if (action === 'BLINK') {
          delta = 1 - fastCheck.eyeOpenScore;
          targetMet = delta >= 0.28;
        } else if (action === 'TURN_LEFT') {
          delta = fastCheck.yawDeg < -9 ? Math.abs(fastCheck.yawDeg) : 0;
          targetMet = delta >= 10;
        } else if (action === 'TURN_RIGHT') {
          delta = fastCheck.yawDeg > 9 ? Math.abs(fastCheck.yawDeg) : 0;
          targetMet = delta >= 10;
        }

        if (delta > achieved || (targetMet && !stepCrop)) {
          const cropped = fastCheck.alignedCropBase64 ? fastCheck : landmarker.analyzeFrame(video, true);
          if (cropped.faceCount === 1 && cropped.alignedCropBase64) {
            achieved = Math.max(achieved, delta);
            stepCrop = cropped.alignedCropBase64;
            stepWideCrop = cropped.wideContextBase64;
          }
          if (achieved >= (action === 'BLINK' ? 0.28 : 10) && stepCrop) {
            break;
          }
        }
      }
      await waitMs(100);
    }

    if (!stepCrop) {
      const fallback = landmarker.analyzeFrame(video, true);
      if (!fallback.ok || !fallback.alignedCropBase64) {
        throw new Error(fallback.guidance || 'Could not capture clear liveness frame.');
      }
      stepCrop = fallback.alignedCropBase64;
      stepWideCrop = fallback.wideContextBase64;
    }

    // Ensure minimum monotonic separation for server timing guard
    const prevTs = completedSteps[idx - 1]?.capturedAtMs ?? 0;
    let nowTs = Date.now();
    if (prevTs > 0 && nowTs - prevTs < 180) {
      await waitMs(180 - (nowTs - prevTs));
      nowTs = Date.now();
    }

    completedSteps.push({
      action,
      imageBase64: stepCrop,
      ...(stepWideCrop ? { wideContextBase64: stepWideCrop } : {}),
      observedDelta: Number(achieved.toFixed(2)),
      capturedAtMs: nowTs,
    });
  }

  return completedSteps;
}
