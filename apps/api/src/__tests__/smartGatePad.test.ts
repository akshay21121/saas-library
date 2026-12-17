import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { OnnxSfaceFaceEngine } from '../modules/gate/faceEngine.service.js';
import {
  computeExpandedPadBox,
  decodeYuNetOutputs,
  OnnxMiniFasNetPadEngine,
} from '../modules/gate/padEngine.service.js';

function resolveRealModelPaths() {
  const sfacePath =
    process.env.SMART_GATE_SFACE_MODEL_PATH ??
    path.resolve(process.cwd(), 'models', 'face_recognition_sface_2021dec_int8.onnx');
  const padPath =
    process.env.SMART_GATE_PAD_MODEL_PATH ??
    path.resolve(process.cwd(), 'models', 'MiniFASNetV2.onnx');
  const yunetPath =
    process.env.SMART_GATE_YUNET_MODEL_PATH ??
    path.resolve(process.cwd(), 'models', 'face_detection_yunet_2023mar.onnx');
  const fixtureDir = process.env.SMART_GATE_TEST_FIXTURE_DIR ?? '';

  const modelsPresent = existsSync(sfacePath) && existsSync(padPath) && existsSync(yunetPath);
  const fixturesPresent =
    Boolean(fixtureDir) &&
    existsSync(path.join(fixtureDir, 'image_T1.jpg')) &&
    existsSync(path.join(fixtureDir, 'image_F2.jpg'));

  return { sfacePath, padPath, yunetPath, fixtureDir, modelsPresent, fixturesPresent };
}

describe('Phase 2B Passive Anti-Spoofing (MiniFASNetV2 + YuNet + Cross-Crop Binding)', () => {
  it('enforces fail-closed SHA-256 verification and missing/corrupt model rejection', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-pad-failclosed-'));
    try {
      const fakePad = path.join(tmpDir, 'MiniFASNetV2.onnx');
      const fakeYunet = path.join(tmpDir, 'face_detection_yunet_2023mar.onnx');
      await fs.writeFile(fakePad, Buffer.alloc(1_600_000, 0x42));
      await fs.writeFile(fakeYunet, Buffer.alloc(210_000, 0x24));

      const padEngine = new OnnxMiniFasNetPadEngine({
        padModelPath: fakePad,
        yunetModelPath: fakeYunet,
      });
      const status = await padEngine.getStatus();
      expect(status.available).toBe(false);
      expect(status.reason).toMatch(/SHA-256 verification failed/i);

      const sface = new OnnxSfaceFaceEngine();
      const dummyWide = await sharp({
        create: { width: 160, height: 160, channels: 3, background: { r: 120, g: 120, b: 120 } },
      })
        .jpeg()
        .toBuffer();
      const dummyTight = await sharp({
        create: { width: 112, height: 112, channels: 3, background: { r: 120, g: 120, b: 120 } },
      })
        .jpeg()
        .toBuffer();

      const res = await padEngine.evaluateVerificationEvidence({
        wideContextBase64: `data:image/jpeg;base64,${dummyWide.toString('base64')}`,
        tightProbeBase64: `data:image/jpeg;base64,${dummyTight.toString('base64')}`,
        tightProbeEmbedding: new Array(128).fill(1 / Math.sqrt(128)),
        faceEngine: sface,
        verifyChallengeEvidence: false,
      });

      expect(res.decision).toBe('ERROR');
      expect(res.reasonCode).toBe('PAD_UNAVAILABLE');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('computes clamped 2.7x PAD expansion matching Silent-Face-Anti-Spoofing bounds & decodes YuNet NMS cleanly', () => {
    const box = computeExpandedPadBox(640, 480, { x: 240, y: 160, w: 120, h: 120 }, 2.7);
    expect(box.width).toBeGreaterThanOrEqual(320);
    expect(box.height).toBeGreaterThanOrEqual(320);
    expect(box.left + box.width).toBeLessThanOrEqual(640);
    expect(box.top + box.height).toBeLessThanOrEqual(480);

    const decoded = decodeYuNetOutputs({}, 160, 160, 0.5);
    expect(decoded).toEqual([]);
  });

  const realPaths = resolveRealModelPaths();
  const itReal = realPaths.modelsPresent && realPaths.fixturesPresent ? it : it.skip;

  itReal(
    'runs real ONNX WASM MiniFASNetV2 + YuNet + SFace: accepts real face, rejects screen spoof, rejects mixed crops, rejects forged challenge telemetry, and fails closed on timeout',
    async () => {
      const sface = new OnnxSfaceFaceEngine({ customModelPath: realPaths.sfacePath });
      const padEngine = new OnnxMiniFasNetPadEngine({
        padModelPath: realPaths.padPath,
        yunetModelPath: realPaths.yunetPath,
      });

      const [sfaceStatus, padStatus] = await Promise.all([sface.getStatus(), padEngine.getStatus()]);
      expect(sfaceStatus.available).toBe(true);
      expect(padStatus.available).toBe(true);

      const t1Path = path.join(realPaths.fixtureDir, 'image_T1.jpg');
      const f2Path = path.join(realPaths.fixtureDir, 'image_F2.jpg');

      const buildWideAndTight = async (imgPath: string) => {
        const meta = await sharp(imgPath).metadata();
        const w = meta.width!;
        const h = meta.height!;
        const side = Math.min(w, h);
        // Full/wide framing for 2.7x PAD context
        const wideBuf = await sharp(imgPath)
          .extract({
            left: Math.floor((w - side) / 2),
            top: Math.floor((h - side) / 2),
            width: side,
            height: side,
          })
          .resize(200, 200, { fit: 'fill' })
          .jpeg({ quality: 90 })
          .toBuffer();

        // Extract tight inner face matching 1.36x using YuNet on the image directly
        const sessions = await (padEngine as any).getSessions();
        const dets = await (padEngine as any).detectFacesWithYuNet(
          sessions.yunetSession,
          wideBuf,
          200,
          200,
          0.48,
        );
        expect(dets.length).toBe(1);
        const d = dets[0]!;
        const innerSide = Math.max(32, Math.round(Math.max(d.w * 1.36, d.h * 1.36)));
        const cx = d.x + d.w / 2;
        const cy = d.y + d.h / 2;
        const left = Math.max(0, Math.min(200 - innerSide, Math.round(cx - innerSide / 2)));
        const top = Math.max(0, Math.min(200 - innerSide, Math.round(cy - innerSide / 2)));
        const tightBuf = await sharp(wideBuf)
          .extract({ left, top, width: innerSide, height: innerSide })
          .resize(112, 112, { fit: 'cover' })
          .jpeg({ quality: 92 })
          .toBuffer();

        const tightB64 = `data:image/jpeg;base64,${tightBuf.toString('base64')}`;
        const wideB64 = `data:image/jpeg;base64,${wideBuf.toString('base64')}`;
        const tightEmb = await sface.extractEmbedding(tightB64);
        return { wideB64, tightB64, tightEmb: tightEmb.embedding, det: d };
      };

      const realT1 = await buildWideAndTight(t1Path);
      const spoofF2 = await buildWideAndTight(f2Path);

      // 1. Genuine live face (`image_T1.jpg`): PASSES MiniFASNetV2 + cross-crop SFace binding
      const realRes = await padEngine.evaluateVerificationEvidence({
        wideContextBase64: realT1.wideB64,
        tightProbeBase64: realT1.tightB64,
        tightProbeEmbedding: realT1.tightEmb,
        faceEngine: sface,
        verifyChallengeEvidence: false,
      });
      expect(realRes.decision).toBe('PASS');
      expect(realRes.padScore).toBeGreaterThanOrEqual(0.7);
      expect(realRes.crossCropSimilarity).toBeGreaterThanOrEqual(0.55);

      // 2. Screen replay spoof (`image_F2.jpg`): REJECTED as SPOOF
      const spoofRes = await padEngine.evaluateVerificationEvidence({
        wideContextBase64: spoofF2.wideB64,
        tightProbeBase64: spoofF2.tightB64,
        tightProbeEmbedding: spoofF2.tightEmb,
        faceEngine: sface,
        verifyChallengeEvidence: false,
      });
      expect(spoofRes.decision).toBe('SPOOF');
      expect(spoofRes.reasonCode).toBe('PAD_SPOOF_DETECTED');
      expect(spoofRes.padScore).toBeLessThan(0.2);

      // 3. Mixed tight/wide crop attack: genuine wide `T1` + unrelated synthetic noise/different tight face
      const swappedTightBuf = await sharp({
        create: { width: 112, height: 112, channels: 3, background: { r: 220, g: 180, b: 140 } },
      })
        .composite([
          {
            input: await sharp(f2Path).extract({ left: 10, top: 10, width: 112, height: 112 }).negate().toBuffer(),
          },
        ])
        .jpeg()
        .toBuffer();
      const swappedTightB64 = `data:image/jpeg;base64,${swappedTightBuf.toString('base64')}`;
      const swappedEmb = await sface.extractEmbedding(swappedTightB64).catch(() => ({
        embedding: realT1.tightEmb.map((v) => -v),
      }));
      const mixedRes = await padEngine.evaluateVerificationEvidence({
        wideContextBase64: realT1.wideB64,
        tightProbeBase64: swappedTightB64,
        tightProbeEmbedding: swappedEmb.embedding,
        faceEngine: sface,
        verifyChallengeEvidence: false,
      });
      expect(mixedRes.decision).toBe('SPOOF');
      expect(mixedRes.reasonCode).toBe('PAD_CROP_MISMATCH');

      // 4. Forged client telemetry: client claims TURN_LEFT, but image frame is unchanged neutral face (deltaYaw ~ 0)
      const forgedChallengeRes = await padEngine.evaluateVerificationEvidence({
        wideContextBase64: realT1.wideB64,
        tightProbeBase64: realT1.tightB64,
        tightProbeEmbedding: realT1.tightEmb,
        faceEngine: sface,
        verifyChallengeEvidence: true,
        challengeSteps: [{ action: 'TURN_LEFT', imageBase64: realT1.tightB64 }],
      });
      expect(forgedChallengeRes.decision).toBe('SPOOF');
      expect(forgedChallengeRes.reasonCode).toBe('LIVENESS_FAILED');
      expect(forgedChallengeRes.challengeVerified).toBe(false);

      // 5. Real inference timeout fails closed (`PAD_TIMEOUT`)
      const timeoutRes = await padEngine.evaluateVerificationEvidence({
        wideContextBase64: realT1.wideB64,
        tightProbeBase64: realT1.tightB64,
        tightProbeEmbedding: realT1.tightEmb,
        faceEngine: sface,
        timeoutMs: 1,
        verifyChallengeEvidence: false,
      });
      expect(timeoutRes.decision).toBe('ERROR');
      expect(timeoutRes.reasonCode).toBe('PAD_TIMEOUT');
    },
    30_000,
  );
});
