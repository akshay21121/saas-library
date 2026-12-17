import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  MEDIAPIPE_FACE_LANDMARKER_SHA256,
  MEDIAPIPE_FACE_LANDMARKER_URL,
  MINIFASNET_V2_MODEL_SHA256,
  MINIFASNET_V2_MODEL_URL,
  SFACE_INT8_MODEL_SHA256,
  SFACE_INT8_MODEL_URL,
  YUNET_MODEL_SHA256,
  YUNET_MODEL_URL,
} from '@librarypilot/shared';

export interface VerifiedModelAsset {
  name: string;
  url: string;
  destRelativeToRepo: string;
  minBytes: number;
  expectedSha256: string;
}

/**
 * Immutable pinned Apache-2.0 licensed face recognition model assets with SHA-256 verification.
 */
export const VERIFIED_MODEL_ASSETS: readonly VerifiedModelAsset[] = [
  {
    name: 'OpenCV Zoo SFace INT8 ONNX (Apache-2.0)',
    url: SFACE_INT8_MODEL_URL,
    destRelativeToRepo: path.join('apps', 'api', 'models', 'face_recognition_sface_2021dec_int8.onnx'),
    minBytes: 5_000_000,
    expectedSha256: SFACE_INT8_MODEL_SHA256,
  },
  {
    name: 'Google MediaPipe FaceLandmarker float16 v1 (Apache-2.0)',
    url: MEDIAPIPE_FACE_LANDMARKER_URL,
    destRelativeToRepo: path.join('apps', 'web', 'public', 'models', 'face_landmarker.task'),
    minBytes: 1_000_000,
    expectedSha256: MEDIAPIPE_FACE_LANDMARKER_SHA256,
  },
  {
    name: 'Silent-Face-Anti-Spoofing MiniFASNetV2 2.7x 80x80 ONNX (Apache-2.0)',
    url: MINIFASNET_V2_MODEL_URL,
    destRelativeToRepo: path.join('apps', 'api', 'models', 'MiniFASNetV2.onnx'),
    minBytes: 1_500_000,
    expectedSha256: MINIFASNET_V2_MODEL_SHA256,
  },
  {
    name: 'OpenCV Zoo YuNet Face & 5-Landmark Detector ONNX (MIT)',
    url: YUNET_MODEL_URL,
    destRelativeToRepo: path.join('apps', 'api', 'models', 'face_detection_yunet_2023mar.onnx'),
    minBytes: 200_000,
    expectedSha256: YUNET_MODEL_SHA256,
  },
] as const;

export function computeBufferSha256(buf: Buffer | Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex').toLowerCase();
}

export async function ensureVerifiedModelAsset(params: {
  asset: VerifiedModelAsset;
  destPath: string;
  fetchImpl?: typeof fetch;
}): Promise<{ sha256: string; bytes: number; source: 'cached' | 'downloaded' }> {
  const { asset, destPath, fetchImpl = fetch } = params;
  const expected = asset.expectedSha256.toLowerCase();
  await fs.mkdir(path.dirname(destPath), { recursive: true });

  // Check existing file on disk; fail/re-download if corrupted or checksum mismatches
  try {
    const st = await fs.stat(destPath);
    if (st.isFile() && st.size >= asset.minBytes) {
      const existingBuf = await fs.readFile(destPath);
      const existingSha = computeBufferSha256(existingBuf);
      if (existingSha === expected) {
        return { sha256: existingSha, bytes: st.size, source: 'cached' };
      }
      await fs.unlink(destPath).catch(() => undefined);
      console.warn(
        `[downloadFaceModels] Checksum mismatch for cached ${asset.name}; deleted corrupted copy and re-downloading.`,
      );
    }
  } catch {
    // File not yet present
  }

  const res = await fetchImpl(asset.url);
  if (!res.ok) {
    throw new Error(`Failed downloading ${asset.name}: HTTP ${res.status}`);
  }
  const arrayBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  if (buf.length < asset.minBytes) {
    throw new Error(
      `Downloaded ${asset.name} is unexpectedly small (${buf.length} bytes < ${asset.minBytes}).`,
    );
  }

  const actualSha = computeBufferSha256(buf);
  if (actualSha !== expected) {
    await fs.unlink(destPath).catch(() => undefined);
    throw new Error(
      `SHA-256 checksum mismatch for ${asset.name}: expected ${expected}, got ${actualSha}. Refusing to install unverified model weights.`,
    );
  }

  const tempPath = `${destPath}.tmp-${process.pid}`;
  await fs.writeFile(tempPath, buf);
  await fs.rename(tempPath, destPath);
  return { sha256: actualSha, bytes: buf.length, source: 'downloaded' };
}

async function resolveRepoRoot(): Promise<string> {
  let cur = process.cwd();
  for (let i = 0; i < 4; i += 1) {
    try {
      await fs.access(path.join(cur, 'pnpm-workspace.yaml'));
      return cur;
    } catch {
      cur = path.dirname(cur);
    }
  }
  return path.resolve(process.cwd(), '..', '..');
}

async function copyMediaPipeWasm(repoRoot: string): Promise<void> {
  const candidates = [
    path.join(repoRoot, 'apps', 'web', 'node_modules', '@mediapipe', 'tasks-vision', 'wasm'),
    path.join(repoRoot, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm'),
  ];
  let wasmSrc: string | null = null;
  for (const cand of candidates) {
    try {
      const st = await fs.stat(cand);
      if (st.isDirectory()) {
        wasmSrc = cand;
        break;
      }
    } catch {
      // check next
    }
  }
  if (!wasmSrc) {
    console.warn('[downloadFaceModels] Could not locate @mediapipe/tasks-vision/wasm directory.');
    return;
  }

  const destDir = path.join(repoRoot, 'apps', 'web', 'public', 'mediapipe', 'wasm');
  await fs.mkdir(destDir, { recursive: true });
  const files = await fs.readdir(wasmSrc);
  let count = 0;
  for (const file of files) {
    await fs.copyFile(path.join(wasmSrc, file), path.join(destDir, file));
    count += 1;
  }
  console.log(`[downloadFaceModels] Copied ${count} MediaPipe WASM file(s) -> ${destDir}`);
}

export async function runModelDownloadCli(): Promise<void> {
  const repoRoot = await resolveRepoRoot();
  await copyMediaPipeWasm(repoRoot);

  for (const asset of VERIFIED_MODEL_ASSETS) {
    const dest = path.join(repoRoot, asset.destRelativeToRepo);
    const result = await ensureVerifiedModelAsset({ asset, destPath: dest });
    console.log(
      `[downloadFaceModels] Verified (${result.source}): ${asset.name} (${result.bytes} bytes, sha256=${result.sha256})`,
    );
  }
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  runModelDownloadCli().catch((err) => {
    console.error('[downloadFaceModels] Failed:', err);
    process.exitCode = 1;
  });
}
