import assert from 'node:assert/strict';
import test from 'node:test';
import {
  StandaloneApiError,
  StandaloneDealerEngine,
  type StorageLike,
} from '../services/standaloneDealerNetwork';
import {
  buildFeatureVectorFromRgba,
  computeVisualSimilarityScore,
} from './localVisualMatch';
import { isAndroidNativeApk, mapGoogleAuthError } from './runtimeEnv';
import { resolveGatewayPhotoUrl, validateGatewayUrl } from './gatewayConfig';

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
    body: { email: 'yonetici@gmail.com', passcode: '3235548' },
  });
  assert.ok(loginRes.token.startsWith('stk_'));
});

test('StandaloneDealerEngine: enforces 25-dealer cap, listing approval, kick, lock, and remote APK wipe', async () => {
  const storage = createMemoryStorage();
  const engine = new StandaloneDealerEngine(storage);

  const { token: adminToken } = await engine.handle<{ token: string }>('/admin/setup', {
    method: 'POST',
    body: { email: 'admin@gmail.com', passcode: '3235548' },
  });

  // Cannot create dealer using admin's own Gmail
  await assert.rejects(
    () =>
      engine.handle('/admin/dealers', {
        method: 'POST',
        token: adminToken,
        body: {
          dealerName: 'Çakışan Bayi',
          email: 'admin@gmail.com',
          phone: '05321112233',
          username: 'cakisan',
          password: 'pass1234',
        },
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.status === 409
  );

  // Create primary dealer
  const { dealer } = await engine.handle<{ dealer: { id: string } }>('/admin/dealers', {
    method: 'POST',
    token: adminToken,
    body: {
      dealerName: 'Turgutlu Mobil',
      email: 'bayi1@gmail.com',
      phone: '05321112233',
      username: 'turgutlu1',
      password: 'bayipass1',
    },
  });

  // Dealer logs in from device A
  const dealerLogin = await engine.handle<{ token: string }>('/dealer/login', {
    method: 'POST',
    deviceId: 'dev_phone_alpha',
    body: {
      email: 'bayi1@gmail.com',
      username: 'turgutlu1',
      password: 'bayipass1',
      deviceId: 'dev_phone_alpha',
    },
  });

  // Dealer submits product -> enters pending queue (not public yet)
  const { listing } = await engine.handle<{ listing: { id: string; approvalStatus: string } }>(
    '/dealer/listings',
    {
      method: 'POST',
      token: dealerLogin.token,
      deviceId: 'dev_phone_alpha',
      body: {
        title: 'iPhone 14 Pro 256GB',
        price: 42500,
        description: 'Kutu faturalı temiz cihaz',
        photos: [SAMPLE_JPEG],
      },
    }
  );
  assert.equal(listing.approvalStatus, 'pending');

  const pubBefore = await engine.handle<{ listings: unknown[] }>('/public-listings');
  assert.equal(pubBefore.listings.length, 0);

  // Admin approves listing -> immediately visible publicly
  await engine.handle(`/admin/listings/${listing.id}/approve`, {
    method: 'POST',
    token: adminToken,
  });
  const pubAfter = await engine.handle<{ listings: Array<{ id: string }> }>('/public-listings');
  assert.equal(pubAfter.listings.length, 1);
  assert.equal(pubAfter.listings[0].id, listing.id);

  // Admin kicks dealer -> active session token is immediately rejected
  await engine.handle(`/admin/dealers/${dealer.id}/kick`, {
    method: 'POST',
    token: adminToken,
  });
  await assert.rejects(
    () =>
      engine.handle('/dealer/session-check', {
        token: dealerLogin.token,
        deviceId: 'dev_phone_alpha',
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.code === 'SESSION_REVOKED'
  );

  // Admin executes remote APK wipe -> deviceId is permanently banned
  await engine.handle(`/admin/dealers/${dealer.id}/wipe`, {
    method: 'POST',
    token: adminToken,
  });
  const statusOnBannedPhone = await engine.handle<{ deviceBanned: boolean }>('/status', {
    deviceId: 'dev_phone_alpha',
  });
  assert.equal(statusOnBannedPhone.deviceBanned, true);

  // Fill remaining 24 dealer slots (total 25) -> 26th must fail with 409
  for (let i = 2; i <= 25; i += 1) {
    await engine.handle('/admin/dealers', {
      method: 'POST',
      token: adminToken,
      body: {
        dealerName: `Bayi ${i}`,
        email: `bayi${i}@gmail.com`,
        phone: `053200000${String(i).padStart(2, '0')}`,
        username: `bayi_${i}`,
        password: `pass_${i}`,
      },
    });
  }
  await assert.rejects(
    () =>
      engine.handle('/admin/dealers', {
        method: 'POST',
        token: adminToken,
        body: {
          dealerName: 'Bayi 26',
          email: 'bayi26@gmail.com',
          phone: '05320000026',
          username: 'bayi_26',
          password: 'pass_26',
        },
      }),
    (err: unknown) => err instanceof StandaloneApiError && err.status === 409
  );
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

