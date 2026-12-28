import assert from 'node:assert/strict';
import test from 'node:test';
import {
  StandaloneApiError,
  StandaloneDealerEngine,
  type StorageLike,
} from '../services/standaloneDealerNetwork';
import {
  buildFeatureVectorFromRgba,
  computeRotationInvariantPatchScore,
  computeVisualSignatureSimilarity,
  computeVisualSimilarityScore,
  extractVisualSignatureFromRgba,
  rotateSquareRgba90,
} from './localVisualMatch';
import { isAndroidNativeApk, mapGoogleAuthError } from './runtimeEnv';
import { resolveGatewayPhotoUrl, validateGatewayUrl } from './gatewayConfig';
import {
  formatIdentityCode,
  isDeviceOnline,
  parseUserAgentMetadata,
  sanitizeDeviceId,
} from './deviceIdentity';

function createMemoryStorage(): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

const SAMPLE_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';

test('StandaloneDealerEngine: admin setup hashes passcode with PBKDF2 and verifies login', async () => {
  const storage = createMemoryStorage();
  const engine = new StandaloneDealerEngine(storage);

  const st0 = await engine.handle<{ adminConfigured: boolean }>('/status');
  assert.equal(st0.adminConfigured, false);

  const setupRes = await engine.handle<{ token: string; adminEmail: string }>('/admin/setup', {
    method: 'POST',
    deviceId: 'dev_admin_phone_01',
    body: { email: 'Yonetici@Gmail.com', passcode: '3235548' },
  });
  assert.ok(setupRes.token.startsWith('stk_'));
  assert.equal(setupRes.adminEmail, 'yonetici@gmail.com');

  // Ensure plaintext passcode is never stored in storage
  const serialized = JSON.stringify(storage.dump());
  assert.equal(serialized.includes('3235548'), false);
  assert.equal(serialized.includes('pbkdf2_v1:'), true);

  // Wrong passcode fails with 401
  await assert.rejects(
    () =>
      engine.handle('/admin/login', {
        method: 'POST',
        body: { email: 'yonetici@gmail.com', passcode: '0000000' },
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.status === 401
  );

  // Correct email & passcode succeeds
  const loginRes = await engine.handle<{ token: string; adminEmail: string }>('/admin/login', {
    method: 'POST',
    deviceId: 'dev_admin_phone_01',
    body: { email: 'yonetici@gmail.com', passcode: '3235548' },
  });
  assert.ok(loginRes.token.startsWith('stk_'));
});

test('StandaloneDealerEngine: auto APK device check-in registers identity card and enforces restrict, kick, ban, and remote wipe', async () => {
  const storage = createMemoryStorage();
  const engine = new StandaloneDealerEngine(storage);

  const { token: adminToken } = await engine.handle<{ token: string }>('/admin/setup', {
    method: 'POST',
    deviceId: 'dev_admin_master_99',
    body: { email: 'admin@gmail.com', passcode: '3235548' },
  });

  // Unauthenticated APK phone connects to internet -> automatically appears in Admin roster as identity card
  const guestCheckin = await engine.handle<{
    ok: boolean;
    directive: { status: string; identityCode: string; forceLogout: boolean };
  }>('/device/checkin', {
    method: 'POST',
    deviceId: 'dev_phone_alpha_01',
    body: {
      platform: 'android-apk',
      deviceModel: 'Samsung SM-S918B',
      osVersion: 'Android 14',
      screenResolution: '412x915',
    },
  });
  assert.equal(guestCheckin.ok, true);
  assert.equal(guestCheckin.directive.status, 'active');
  assert.match(guestCheckin.directive.identityCode, /^CGM-/);

  // Admin dashboard lists the newly connected APK phone automatically
  const dash1 = await engine.handle<{
    devices: Array<{ deviceId: string; deviceModel: string; isOnline: boolean; role: string }>;
  }>('/admin/dashboard', { token: adminToken, deviceId: 'dev_admin_master_99' });
  const alphaCard = dash1.devices.find((d) => d.deviceId === 'dev_phone_alpha_01');
  assert.ok(alphaCard, 'Connected APK must appear in Admin device roster');
  assert.equal(alphaCard.deviceModel, 'Samsung SM-S918B');
  assert.equal(alphaCard.isOnline, true);
  assert.equal(alphaCard.role, 'guest');

  // Admin cannot ban or wipe their own active admin device
  await assert.rejects(
    () =>
      engine.handle('/admin/devices/dev_admin_master_99/ban', {
        method: 'POST',
        token: adminToken,
        deviceId: 'dev_admin_master_99',
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.status === 400
  );

  // Create dealer & login on dev_phone_alpha_01 -> identity card updates with dealer Gmail & username
  await engine.handle('/admin/dealers', {
    method: 'POST',
    token: adminToken,
    deviceId: 'dev_admin_master_99',
    body: {
      dealerName: 'Turgutlu Mobil',
      email: 'bayi1@gmail.com',
      phone: '05321112233',
      username: 'turgutlu1',
      password: 'bayipass1',
    },
  });
  const dealerLogin = await engine.handle<{ token: string }>('/dealer/login', {
    method: 'POST',
    deviceId: 'dev_phone_alpha_01',
    body: {
      email: 'bayi1@gmail.com',
      username: 'turgutlu1',
      password: 'bayipass1',
      deviceId: 'dev_phone_alpha_01',
    },
  });

  // 1. Admin restricts device -> checkin returns restricted policy
  await engine.handle('/admin/devices/dev_phone_alpha_01/restrict', {
    method: 'POST',
    token: adminToken,
    deviceId: 'dev_admin_master_99',
    body: { readOnly: true, blockedModules: ['kasa'], reason: 'İnceleme kısıtı' },
  });
  const restrictedCheck = await engine.handle<{
    directive: { status: string; restriction?: { readOnly: boolean; blockedModules: string[] } };
  }>('/device/checkin', {
    method: 'POST',
    token: dealerLogin.token,
    deviceId: 'dev_phone_alpha_01',
  });
  assert.equal(restrictedCheck.directive.status, 'restricted');
  assert.equal(restrictedCheck.directive.restriction?.readOnly, true);
  assert.deepEqual(restrictedCheck.directive.restriction?.blockedModules, ['kasa']);

  // 2. Admin kicks device -> dealer session immediately revoked
  await engine.handle('/admin/devices/dev_phone_alpha_01/kick', {
    method: 'POST',
    token: adminToken,
    deviceId: 'dev_admin_master_99',
  });
  await assert.rejects(
    () =>
      engine.handle('/dealer/session-check', {
        token: dealerLogin.token,
        deviceId: 'dev_phone_alpha_01',
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.code === 'SESSION_REVOKED'
  );

  // 3. Admin bans device -> login blocked with DEVICE_BANNED
  await engine.handle('/admin/devices/dev_phone_alpha_01/ban', {
    method: 'POST',
    token: adminToken,
    deviceId: 'dev_admin_master_99',
    body: { reason: 'Yetkisiz kullanım' },
  });
  await assert.rejects(
    () =>
      engine.handle('/dealer/login', {
        method: 'POST',
        deviceId: 'dev_phone_alpha_01',
        body: {
          email: 'bayi1@gmail.com',
          username: 'turgutlu1',
          password: 'bayipass1',
          deviceId: 'dev_phone_alpha_01',
        },
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.code === 'DEVICE_BANNED'
  );

  // 4. Admin issues Remote APK Wipe -> directive commands immediate wipeRequested = true
  await engine.handle('/admin/devices/dev_phone_alpha_01/wipe', {
    method: 'POST',
    token: adminToken,
    deviceId: 'dev_admin_master_99',
  });
  const wipeCheck = await engine.handle<{
    directive: { status: string; wipeRequested: boolean };
  }>('/device/checkin', {
    method: 'POST',
    deviceId: 'dev_phone_alpha_01',
  });
  assert.equal(wipeCheck.directive.status, 'wiped');
  assert.equal(wipeCheck.directive.wipeRequested, true);

  // 5. Admin unbans device -> device returns to active
  await engine.handle('/admin/devices/dev_phone_alpha_01/unban', {
    method: 'POST',
    token: adminToken,
    deviceId: 'dev_admin_master_99',
  });
  const unbannedCheck = await engine.handle<{
    directive: { status: string; wipeRequested: boolean };
  }>('/device/checkin', {
    method: 'POST',
    deviceId: 'dev_phone_alpha_01',
  });
  assert.equal(unbannedCheck.directive.status, 'active');
  assert.equal(unbannedCheck.directive.wipeRequested, false);
});

test('deviceIdentity: parses Android APK UA, formats identity codes, sanitizes IDs, and evaluates online status', () => {
  const parsed = parseUserAgentMetadata(
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 Mobile Safari/537.36',
    true
  );
  assert.equal(parsed.platform, 'android-apk');
  assert.equal(parsed.deviceModel, 'Samsung SM-S918B');
  assert.equal(parsed.osVersion, 'Android 14');

  assert.equal(formatIdentityCode('dev_9f4a2b7c8811'), 'CGM-9F4A-2B7C');
  assert.equal(sanitizeDeviceId('dev_valid_12345'), 'dev_valid_12345');
  assert.equal(sanitizeDeviceId('../evil'), '');

  const now = Date.now();
  assert.equal(isDeviceOnline(new Date(now - 10_000).toISOString(), now), true);
  assert.equal(isDeviceOnline(new Date(now - 90_000).toISOString(), now), false);
});

test('localVisualMatch: scores identical RGB patterns at 100 and distinct patterns significantly lower', () => {
  const redPixels = new Uint8ClampedArray(4 * 4 * 4);
  const bluePixels = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i += 1) {
    redPixels[i * 4] = 230;
    redPixels[i * 4 + 1] = 25;
    redPixels[i * 4 + 2] = 25;
    redPixels[i * 4 + 3] = 255;

    bluePixels[i * 4] = 20;
    bluePixels[i * 4 + 1] = 45;
    bluePixels[i * 4 + 2] = 235;
    bluePixels[i * 4 + 3] = 255;
  }

  const redVec = buildFeatureVectorFromRgba(redPixels, 4, 4);
  const blueVec = buildFeatureVectorFromRgba(bluePixels, 4, 4);

  assert.equal(computeVisualSimilarityScore(redVec, redVec), 100);
  const crossScore = computeVisualSimilarityScore(redVec, blueVec);
  assert.ok(crossScore < 45, `Expected distinct colors to score < 45, got ${crossScore}`);
});

test('localVisualMatch 4-signal engine: survives lighting changes and 90° rotation while rejecting distinct products', () => {
  const size = 32;
  const makePattern = (variant: 'productA' | 'productADim' | 'productB'): Uint8ClampedArray => {
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const off = (y * size + x) * 4;
        if (variant === 'productA' || variant === 'productADim') {
          const factor = variant === 'productADim' ? 0.68 : 1.0;
          // Blue box top half with bright orange logo band on left-middle
          const inLogo = x >= 6 && x <= 18 && y >= 10 && y <= 20;
          const r = inLogo ? 240 : y < 16 ? 25 : 220;
          const g = inLogo ? 120 : y < 16 ? 95 : 225;
          const b = inLogo ? 20 : y < 16 ? 215 : 235;
          rgba[off] = Math.round(r * factor);
          rgba[off + 1] = Math.round(g * factor);
          rgba[off + 2] = Math.round(b * factor);
          rgba[off + 3] = 255;
        } else {
          // Product B: dark charcoal vertical stripe with neon green diagonal corner
          const inDiag = x + y > 40;
          const isStripe = x >= 12 && x <= 20;
          rgba[off] = inDiag ? 45 : isStripe ? 210 : 32;
          rgba[off + 1] = inDiag ? 225 : isStripe ? 40 : 35;
          rgba[off + 2] = inDiag ? 60 : isStripe ? 165 : 38;
          rgba[off + 3] = 255;
        }
      }
    }
    return rgba;
  };

  const prodA = makePattern('productA');
  const prodADim = makePattern('productADim');
  const prodB = makePattern('productB');

  const sigA = extractVisualSignatureFromRgba(prodA, size);
  const sigADim = extractVisualSignatureFromRgba(prodADim, size);
  const sigB = extractVisualSignatureFromRgba(prodB, size);

  assert.equal(computeVisualSignatureSimilarity(sigA, sigA), 100);

  const dimScore = computeVisualSignatureSimilarity(sigA, sigADim);
  assert.ok(dimScore >= 85, `Expected same product under dimmer light to score >= 85, got ${dimScore}`);

  const diffScore = computeVisualSignatureSimilarity(sigA, sigB);
  assert.ok(diffScore <= 60, `Expected distinct product to score <= 60, got ${diffScore}`);

  // Rotated 90° and 180° versions of Product A must still lock at high score
  const rotated90 = rotateSquareRgba90(prodA, size);
  const rotated180 = rotateSquareRgba90(rotated90, size);
  const rot90Score = computeRotationInvariantPatchScore(rotated90, sigA, size);
  const rot180Score = computeRotationInvariantPatchScore(rotated180, sigA, size);
  assert.ok(rot90Score >= 90, `Expected 90° rotated product to score >= 90, got ${rot90Score}`);
  assert.ok(rot180Score >= 90, `Expected 180° rotated product to score >= 90, got ${rot180Score}`);
});

test('runtimeEnv: detects Android APK WebView accurately and maps Firebase Auth errors to Turkish', () => {
  assert.equal(
    isAndroidNativeApk({
      location: { protocol: 'https:' } as Location,
      navigator: {
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      } as Navigator,
    }),
    true
  );

  assert.equal(
    isAndroidNativeApk({
      location: { protocol: 'capacitor:' } as Location,
      navigator: { userAgent: 'Mozilla/5.0' } as Navigator,
    }),
    true
  );

  assert.equal(
    isAndroidNativeApk({
      location: { protocol: 'https:' } as Location,
      navigator: {
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      } as Navigator,
    }),
    false
  );

  assert.match(
    mapGoogleAuthError({ code: 'auth/unauthorized-domain' }),
    /Gmail adresinizi yazarak/
  );
  assert.match(
    mapGoogleAuthError({ code: 'auth/popup-blocked' }),
    /açılır pencereyi engelledi/
  );
});

test('gatewayConfig: enforces HTTPS, blocks ephemeral AI Studio preview hosts, and resolves photo URLs', () => {
  // Normalizes bare domain to HTTPS origin without trailing slash
  const okHttps = validateGatewayUrl('cadde-gsm-gateway.run.app/extra/path/');
  assert.equal(okHttps.valid, true);
  if (okHttps.valid) {
    assert.equal(okHttps.normalized, 'https://cadde-gsm-gateway.run.app');
  }

  // Allows local dev over HTTP
  const okLocal = validateGatewayUrl('http://localhost:3000/');
  assert.equal(okLocal.valid, true);
  if (okLocal.valid) {
    assert.equal(okLocal.normalized, 'http://localhost:3000');
  }

  // Rejects insecure HTTP on non-localhost hosts
  const errHttp = validateGatewayUrl('http://cadde-gsm.example.com');
  assert.equal(errHttp.valid, false);

  // Rejects ephemeral ais-pre / ais-dev preview URLs
  const errPre = validateGatewayUrl(
    'https://ais-pre-dfunb6pnl73dijkzw26qzs-797770952374.europe-west1.run.app/'
  );
  assert.equal(errPre.valid, false);
  if (!errPre.valid) {
    assert.match(errPre.error, /Publish/i);
  }

  const errDev = validateGatewayUrl(
    'https://ais-dev-dfunb6pnl73dijkzw26qzs-797770952374.europe-west1.run.app'
  );
  assert.equal(errDev.valid, false);

  // Resolves relative dealer photo API paths to the remote Gateway origin
  assert.equal(
    resolveGatewayPhotoUrl(
      '/api/dealer-network/photos/item-123.jpg',
      'https://cadde-gsm-gateway.run.app'
    ),
    'https://cadde-gsm-gateway.run.app/api/dealer-network/photos/item-123.jpg'
  );

  // Leaves data URLs and absolute URLs untouched
  assert.equal(
    resolveGatewayPhotoUrl(SAMPLE_JPEG, 'https://cadde-gsm-gateway.run.app'),
    SAMPLE_JPEG
  );
  assert.equal(
    resolveGatewayPhotoUrl('https://cdn.example.com/p.jpg', 'https://cadde-gsm-gateway.run.app'),
    'https://cdn.example.com/p.jpg'
  );
});

