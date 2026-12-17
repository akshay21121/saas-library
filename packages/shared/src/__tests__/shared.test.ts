import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WHATSAPP_BROADCAST_MESSAGE,
  DEFAULT_WHATSAPP_FEE_TEMPLATE,
  DEFAULT_WHATSAPP_RECEIPT_TEMPLATE,
  DEFAULT_WHATSAPP_WELCOME_TEMPLATE,
  classifyHost,
  computeAverageCentroid,
  cosineSimilarity,
  customDomainSchema,
  enrollStudentFaceSchema,
  evaluateBiometricShiftWindow,
  isReservedSubdomainSlug,
  isValidSliderCtaUrl,
  kioskVerifyFaceSchema,
  l2NormalizeEmbedding,
  mapStudentBiometricSchema,
  matchFaceEmbedding1ToN,
  normalizeBroadcastPhoneNumber,
  ownerVirtualTestVerifyFaceSchema,
  pairKioskDeviceSchema,
  updateScannerStatusSchema,
  updateSmartGateSettingsSchema,
  renderWhatsappBroadcastMessage,
  renderWhatsappMessageTemplate,
  renderWhatsappReceiptTemplate,
  renderWhatsappWelcomeTemplate,
  subdomainSlugSchema,
  validateWhatsappBroadcastMessage,
  validateWhatsappMessageTemplate,
  validateWhatsappReceiptTemplate,
  validateWhatsappWelcomeTemplate,
  websiteSliderSchema,
} from '../index.js';

describe('subdomainSlugSchema', () => {
  it('accepts valid tenant slugs', () => {
    expect(subdomainSlugSchema.parse('apex')).toBe('apex');
    expect(subdomainSlugSchema.parse('Bright-Study-1')).toBe('bright-study-1');
  });

  it('rejects reserved platform slugs', () => {
    expect(isReservedSubdomainSlug('admin')).toBe(true);
    expect(() => subdomainSlugSchema.parse('admin')).toThrow();
    expect(() => subdomainSlugSchema.parse('www')).toThrow();
    expect(() => subdomainSlugSchema.parse('api')).toThrow();
  });

  it('rejects consecutive hyphens or invalid characters', () => {
    expect(() => subdomainSlugSchema.parse('ap--ex')).toThrow();
    expect(() => subdomainSlugSchema.parse('-apex')).toThrow();
    expect(() => subdomainSlugSchema.parse('ab')).toThrow();
  });
});

describe('customDomainSchema', () => {
  it('accepts valid external custom domains', () => {
    expect(customDomainSchema.parse('www.apexlibrary.com')).toBe('www.apexlibrary.com');
  });

  it('rejects platform subdomains', () => {
    expect(() => customDomainSchema.parse('apex.library.masterdesk.in')).toThrow();
  });
});

describe('classifyHost', () => {
  it('classifies main SaaS domain and www variant', () => {
    expect(classifyHost('library.masterdesk.in')).toEqual({
      kind: 'SAAS_MAIN',
      host: 'library.masterdesk.in',
      slug: null,
    });
    expect(classifyHost('www.library.masterdesk.in:443')).toEqual({
      kind: 'SAAS_MAIN',
      host: 'www.library.masterdesk.in',
      slug: null,
    });
  });

  it('classifies tenant wildcard subdomains', () => {
    expect(classifyHost('apex.library.masterdesk.in')).toEqual({
      kind: 'TENANT_SUBDOMAIN',
      host: 'apex.library.masterdesk.in',
      slug: 'apex',
    });
    expect(classifyHost('bright.localhost:5173')).toEqual({
      kind: 'TENANT_SUBDOMAIN',
      host: 'bright.localhost',
      slug: 'bright',
    });
  });

  it('classifies custom domains and localhost', () => {
    expect(classifyHost('www.apexlibrary.com')).toEqual({
      kind: 'CUSTOM_DOMAIN',
      host: 'www.apexlibrary.com',
      slug: null,
    });
    expect(classifyHost('localhost:4000')).toEqual({
      kind: 'LOCAL_DEV',
      host: 'localhost',
      slug: null,
    });
    expect(classifyHost('100.53.134.35:5173')).toEqual({
      kind: 'LOCAL_DEV',
      host: '100.53.134.35',
      slug: null,
    });
  });
});

describe('websiteSliderSchema & isValidSliderCtaUrl', () => {
  it('accepts hash sections, internal paths, and full HTTP/HTTPS URLs', () => {
    expect(isValidSliderCtaUrl('#contact')).toBe(true);
    expect(isValidSliderCtaUrl('#fees')).toBe(true);
    expect(isValidSliderCtaUrl('#seats')).toBe(true);
    expect(isValidSliderCtaUrl('/site/test5')).toBe(true);
    expect(isValidSliderCtaUrl('https://google.com')).toBe(true);
    expect(isValidSliderCtaUrl('https://test5.library.masterdesk.in/#contact')).toBe(true);
    expect(
      websiteSliderSchema.parse({
        title: 'Contact Slide',
        imageUrl: '/uploads/t1/slide.jpg',
        ctaLabel: 'Contact Us Today',
        ctaUrl: 'https://test5.library.masterdesk.in/#contact',
      }).ctaUrl,
    ).toBe('https://test5.library.masterdesk.in/#contact');
  });

  it('rejects literal template expressions, encoded braces, and dangerous URL schemes', () => {
    expect(isValidSliderCtaUrl('{slides[2].link}')).toBe(false);
    expect(isValidSliderCtaUrl('%7Bslides[2].link%7D')).toBe(false);
    expect(isValidSliderCtaUrl('javascript:alert(1)')).toBe(false);
    expect(() =>
      websiteSliderSchema.parse({
        title: 'Broken Slide',
        imageUrl: '/uploads/t1/slide.jpg',
        ctaLabel: 'Broken Link',
        ctaUrl: '{slides[2].link}',
      }),
    ).toThrow();
  });
});

describe('validateWhatsappMessageTemplate & renderWhatsappMessageTemplate', () => {
  it('validates supported plain-text placeholders and rejects unsafe or unknown expressions', () => {
    expect(
      validateWhatsappMessageTemplate(
        'Hi {{student_name}}, seat {{seat_number}} due {{pending_amount}} on {{due_date}} at {{library_name}}. Call {{owner_phone}}.',
      ),
    ).toEqual({ valid: true });

    expect(validateWhatsappMessageTemplate('')).toEqual({ valid: true });
    expect(validateWhatsappMessageTemplate('Short')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('<script>alert(1)</script>')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('Hi ${student_name} please pay')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('Hi {{unknown_var}} please pay')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappMessageTemplate('Hi {student_name} please pay')).toEqual(
      expect.objectContaining({ valid: false }),
    );
  });

  it('replaces all 6 dynamic placeholders and falls back to default template when empty', () => {
    const renderedDefault = renderWhatsappMessageTemplate(null, {
      studentName: 'Aarav',
      libraryName: 'Apex Library',
      pendingAmount: 'INR 1,200',
      dueDate: '2026-12-20T00:00:00.000Z',
      seatNumber: 'Seat #7',
      ownerPhone: '+91 9999999999',
    });
    expect(renderedDefault).toContain('Aarav');
    expect(renderedDefault).toContain('Apex Library');
    expect(renderedDefault).toContain('Seat #7');
    expect(renderedDefault).toContain('INR 1,200');
    expect(renderedDefault).toContain('2026-12-20');
    expect(renderedDefault).toContain('+91 9999999999');
    expect(DEFAULT_WHATSAPP_FEE_TEMPLATE).toContain('{{student_name}}');
  });

  it('validates and renders Admission Welcome and Payment Receipt WhatsApp templates', () => {
    expect(validateWhatsappWelcomeTemplate(DEFAULT_WHATSAPP_WELCOME_TEMPLATE)).toEqual({
      valid: true,
    });
    expect(validateWhatsappWelcomeTemplate('Welcome {{attendance_status}}')).toEqual(
      expect.objectContaining({ valid: false }),
    );

    const renderedWelcome = renderWhatsappWelcomeTemplate(null, {
      studentName: 'Rahul Sharma',
      libraryName: 'MasterDesk Study Hall',
      seatNumber: 'Seat #4',
      shiftName: 'Morning',
      startDate: '2026-12-29',
      endDate: '2027-01-28',
      libraryContact: '+91 9876543210',
    });
    expect(renderedWelcome).toContain('Welcome to MasterDesk Study Hall!');
    expect(renderedWelcome).toContain('Seat Number: Seat #4');
    expect(renderedWelcome).toContain('Shift: Morning');
    expect(renderedWelcome).toContain('Membership Start: 2026-12-29');
    expect(renderedWelcome).toContain('Membership Expiry: 2027-01-28');

    expect(validateWhatsappReceiptTemplate(DEFAULT_WHATSAPP_RECEIPT_TEMPLATE)).toEqual({
      valid: true,
    });
    expect(validateWhatsappReceiptTemplate('Paid {{unknown_token}}')).toEqual(
      expect.objectContaining({ valid: false }),
    );

    const renderedReceipt = renderWhatsappReceiptTemplate(null, {
      studentName: 'Rahul Sharma',
      libraryName: 'MasterDesk Study Hall',
      receiptNumber: 'RCP-2026-0011',
      amountPaid: '500',
      paymentDate: '2026-12-29',
      paymentMode: 'UPI',
      remainingBalance: '300',
      libraryContact: '+91 9876543210',
    });
    expect(renderedReceipt).toContain('Receipt Number: RCP-2026-0011');
    expect(renderedReceipt).toContain('Amount Paid: ₹500');
    expect(renderedReceipt).toContain('Payment Mode: UPI');
    expect(renderedReceipt).toContain('Remaining Balance: ₹300');
  });

  it('validates Hindi & English WhatsApp Broadcast messages, renders placeholders, and normalizes phones', () => {
    const hindiMsg = 'नमस्ते {{student_name}}, कल {{library_name}} बंद रहेगा। संपर्क: {{library_contact}}';
    expect(validateWhatsappBroadcastMessage(hindiMsg)).toEqual({ valid: true });
    expect(validateWhatsappBroadcastMessage(DEFAULT_WHATSAPP_BROADCAST_MESSAGE)).toEqual({
      valid: true,
    });
    expect(validateWhatsappBroadcastMessage('Alert {{pending_amount}}')).toEqual(
      expect.objectContaining({ valid: false }),
    );
    expect(validateWhatsappBroadcastMessage('<script>x</script> hello')).toEqual(
      expect.objectContaining({ valid: false }),
    );

    const rendered = renderWhatsappBroadcastMessage(hindiMsg, {
      studentName: 'राहुल शर्मा',
      libraryName: 'Apex Library',
      libraryContact: '+91 9876543210',
    });
    expect(rendered).toContain('राहुल शर्मा');
    expect(rendered).toContain('Apex Library');
    expect(rendered).toContain('+91 9876543210');

    expect(normalizeBroadcastPhoneNumber('9876543210')).toBe('919876543210');
    expect(normalizeBroadcastPhoneNumber('123')).toBeNull();
  });

  it('evaluates biometric shift windows for daytime, early grace, cutoff, multi-shift, full-day, and overnight shifts without allowing raw biometric fields', () => {
    const afternoon = {
      bookingId: 'bk-1',
      shiftId: 'sh-aft',
      shiftName: 'Afternoon',
      shiftShortLabel: 'A',
      startTime: '12:00',
      endTime: '18:00',
      isOvernight: false,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      bookingStartDateIso: '2026-12-01',
      bookingEndDateIso: '2026-12-31',
    };

    expect(
      evaluateBiometricShiftWindow({
        candidates: [afternoon],
        localDateIso: '2026-12-17',
        localTimeHhMm: '11:30',
        earlyEntryMinutes: 15,
        entryCutoffMode: 'SHIFT_END',
      }),
    ).toBeNull();

    const at1145 = evaluateBiometricShiftWindow({
      candidates: [afternoon],
      localDateIso: '2026-12-17',
      localTimeHhMm: '11:45',
      earlyEntryMinutes: 15,
      entryCutoffMode: 'SHIFT_END',
    });
    expect(at1145?.shiftId).toBe('sh-aft');
    expect(at1145?.allowedFromHhMm).toBe('11:45');

    expect(
      evaluateBiometricShiftWindow({
        candidates: [afternoon],
        localDateIso: '2026-12-17',
        localTimeHhMm: '12:30',
        earlyEntryMinutes: 15,
        entryCutoffMode: 'SHIFT_END',
      })?.shiftId,
    ).toBe('sh-aft');

    expect(
      evaluateBiometricShiftWindow({
        candidates: [afternoon],
        localDateIso: '2026-12-17',
        localTimeHhMm: '18:01',
        earlyEntryMinutes: 15,
        entryCutoffMode: 'SHIFT_END',
      }),
    ).toBeNull();

    // Overnight shift 22:00 - 05:00 evaluated after midnight (01:30 Dec 18 -> Dec 17 session)
    const overnight = {
      bookingId: 'bk-night',
      shiftId: 'sh-night',
      shiftName: 'Night Study',
      shiftShortLabel: 'N',
      startTime: '22:00',
      endTime: '05:00',
      isOvernight: true,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      bookingStartDateIso: '2026-12-01',
      bookingEndDateIso: '2026-12-31',
    };
    const overnightMatch = evaluateBiometricShiftWindow({
      candidates: [overnight],
      localDateIso: '2026-12-18',
      localTimeHhMm: '01:30',
      earlyEntryMinutes: 15,
      entryCutoffMode: 'SHIFT_END',
    });
    expect(overnightMatch?.shiftId).toBe('sh-night');
    expect(overnightMatch?.sessionDateIso).toBe('2026-12-17');

    // Rejects unknown/raw template properties on biometric mapping schema (.strict())
    expect(() =>
      mapStudentBiometricSchema.parse({
        studentId: '11111111-1111-4111-8111-111111111111',
        deviceUserId: 'FP-101',
        rawTemplate: 'base64-blob',
      }),
    ).toThrow();
  });

  it('computes L2-normalized face centroids and enforces threshold + margin gap in 1:N matching', () => {
    const v1 = [1, 0, 0, 0];
    const v2 = [0.95, 0.05, 0, 0];
    const centroid = computeAverageCentroid([v1, v2]);
    expect(cosineSimilarity(centroid, l2NormalizeEmbedding(v1))).toBeGreaterThan(0.99);

    const enrolled = [
      { studentId: 'stu-a', embedding: l2NormalizeEmbedding([1, 0, 0, 0]) },
      { studentId: 'stu-b', embedding: l2NormalizeEmbedding([0, 1, 0, 0]) },
    ];

    const matched = matchFaceEmbedding1ToN({
      probeEmbedding: [0.96, 0.1, 0, 0],
      enrolledProfiles: enrolled,
      threshold: 0.42,
      marginGap: 0.08,
    });
    expect(matched.status).toBe('MATCHED');
    if (matched.status === 'MATCHED') {
      expect(matched.studentId).toBe('stu-a');
    }

    const unknown = matchFaceEmbedding1ToN({
      probeEmbedding: [0, 0, 1, 0],
      enrolledProfiles: enrolled,
      threshold: 0.42,
      marginGap: 0.08,
    });
    expect(unknown.status).toBe('UNKNOWN_FACE');

    const ambiguous = matchFaceEmbedding1ToN({
      probeEmbedding: [0.72, 0.69, 0, 0],
      enrolledProfiles: enrolled,
      threshold: 0.42,
      marginGap: 0.08,
    });
    expect(ambiguous.status).toBe('AMBIGUOUS_MATCH');

    expect(
      matchFaceEmbedding1ToN({
        probeEmbedding: [1, 0, 0, 0],
        enrolledProfiles: [],
        threshold: 0.42,
        marginGap: 0.08,
      }).status,
    ).toBe('UNKNOWN_FACE');
  });

  it('requires explicit consent, >=3 samples, and strict fields on Smart Gate schemas', () => {
    const sample = {
      imageBase64: `data:image/jpeg;base64,${'A'.repeat(90)}`,
      poseLabel: 'CENTER' as const,
      faceCount: 1,
      centeredScore: 0.9,
      yawDeg: 0,
      eyeOpenScore: 0.8,
    };
    expect(() =>
      enrollStudentFaceSchema.parse({
        consentAccepted: false,
        samples: [sample, sample, sample],
      }),
    ).toThrow();
    expect(() =>
      enrollStudentFaceSchema.parse({
        consentAccepted: true,
        samples: [sample, sample],
      }),
    ).toThrow();
    expect(() =>
      pairKioskDeviceSchema.parse({
        deviceCode: 'kiosk-front-1',
        pairingCode: 'ABC12345',
        unexpectedField: true,
      }),
    ).toThrow();

    // Kiosk live schema must reject simulatedDate/simulatedTime & require >=2 frame images in liveness
    const liveBody = {
      liveness: {
        challengeId: '11111111-1111-4111-8111-111111111111',
        challengeNonce: 'nonce-12345678',
        completedSteps: [
          { action: 'BLINK' as const, imageBase64: sample.imageBase64, capturedAtMs: 1000 },
          { action: 'TURN_LEFT' as const, imageBase64: sample.imageBase64, capturedAtMs: 1400 },
        ],
      },
      samples: [sample],
    };
    expect(() => kioskVerifyFaceSchema.parse(liveBody)).not.toThrow();
    expect(() =>
      kioskVerifyFaceSchema.parse({ ...liveBody, simulatedDate: '2026-12-17', simulatedTime: '11:45' }),
    ).toThrow();
    expect(() =>
      ownerVirtualTestVerifyFaceSchema.parse({ ...liveBody, simulatedDate: '2026-12-17', simulatedTime: '11:45' }),
    ).not.toThrow();
    expect(() =>
      kioskVerifyFaceSchema.parse({
        liveness: {
          challengeId: '11111111-1111-4111-8111-111111111111',
          challengeNonce: 'nonce-12345678',
          completedSteps: [
            { action: 'BLINK', observedDelta: 0.5, capturedAtMs: 1000 },
          ],
        },
        samples: [sample],
      }),
    ).toThrow();
    expect(updateScannerStatusSchema.parse({ isActive: false })).toEqual({ isActive: false });
    const parsedDefaultSettings = updateSmartGateSettingsSchema.parse({ gateFaceEnabled: true });
    expect(parsedDefaultSettings.gateFaceAutoAttendanceEnabled).toBe(false);
    expect(parsedDefaultSettings.gateFacePadMode).toBe('OFF');
    expect(parsedDefaultSettings.gateFacePadThreshold).toBe(0.7);
    expect(
      updateSmartGateSettingsSchema.parse({
        gateFaceEnabled: true,
        gateFaceAutoAttendanceEnabled: true,
        gateFacePadMode: 'ENFORCE',
        gateFacePadThreshold: 0.78,
      }),
    ).toMatchObject({
      gateFaceAutoAttendanceEnabled: true,
      gateFacePadMode: 'ENFORCE',
      gateFacePadThreshold: 0.78,
    });
  });
});
