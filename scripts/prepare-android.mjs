import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CONFIG_PATH = path.resolve(ROOT, 'capacitor.config.json');
const ANDROID_RES = path.resolve(ROOT, 'android/app/src/main/res');
const MANIFEST_PATH = path.resolve(ROOT, 'android/app/src/main/AndroidManifest.xml');

const phase = process.argv[2] || 'pre';

function isAllowedPublicHttpsUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Never embed ephemeral AI Studio preview URLs into an Android APK —
    // they require preview authentication and fail inside Android WebView.
    if (/^ais-(dev|pre)-.*\.run\.app$/i.test(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

if (phase === 'pre') {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const appUrl = (process.env.APP_URL || '').trim();
  if (isAllowedPublicHttpsUrl(appUrl)) {
    config.server = {
      url: appUrl.replace(/\/+$/, ''),
      cleartext: false,
      androidScheme: 'https',
    };
    console.log(`[prepare-android] Configured custom public HTTPS server URL: ${config.server.url}`);
  } else {
    config.server = {
      androidScheme: 'https',
    };
    console.log('[prepare-android] Bundling standalone dist/ assets directly inside Android APK.');
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
} else if (phase === 'post') {
  // 1. Ensure camera and network permissions exist in AndroidManifest.xml
  if (fs.existsSync(MANIFEST_PATH)) {
    let manifest = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const additions = [
      '    <uses-permission android:name="android.permission.INTERNET" />',
      '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
      '    <uses-permission android:name="android.permission.CAMERA" />',
      '    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
      '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
      '    <uses-feature android:name="android.hardware.camera" android:required="false" />',
    ];
    for (const line of additions) {
      const needle = line.trim();
      if (!manifest.includes(needle)) {
        manifest = manifest.replace('<application', `${line}\n\n    <application`);
      }
    }
    fs.writeFileSync(MANIFEST_PATH, manifest, 'utf8');
    console.log('[prepare-android] Patched AndroidManifest.xml with camera and network permissions.');
  }

  // 2. Replace default Capacitor launcher icons with Cadde GSM PNG icons
  const icon512 = path.resolve(ROOT, 'public/pwa-512x512.png');
  const icon192 = path.resolve(ROOT, 'public/pwa-192x192.png');
  if (fs.existsSync(ANDROID_RES) && fs.existsSync(icon512)) {
    // Remove default Capacitor adaptive vector XMLs so Android 8+ uses Cadde GSM PNG icons
    const anydpiDir = path.resolve(ANDROID_RES, 'mipmap-anydpi-v26');
    for (const xmlName of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const xmlPath = path.resolve(anydpiDir, xmlName);
      if (fs.existsSync(xmlPath)) {
        fs.unlinkSync(xmlPath);
      }
    }

    const mipmapDirs = [
      'mipmap-mdpi',
      'mipmap-hdpi',
      'mipmap-xhdpi',
      'mipmap-xxhdpi',
      'mipmap-xxxhdpi',
    ];
    for (const dir of mipmapDirs) {
      const targetDir = path.resolve(ANDROID_RES, dir);
      if (!fs.existsSync(targetDir)) continue;
      const src = dir === 'mipmap-mdpi' || dir === 'mipmap-hdpi' ? icon192 : icon512;
      if (!fs.existsSync(src)) continue;
      for (const filename of ['ic_launcher.png', 'ic_launcher_round.png']) {
        const dest = path.resolve(targetDir, filename);
        fs.copyFileSync(src, dest);
      }
    }
    console.log('[prepare-android] Applied Cadde GSM launcher icons to Android mipmap folders.');
  }
}
