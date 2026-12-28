import jsQR from 'jsqr';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';

export interface DecodedBarcodeResult {
  code: string;
  format: string;
}

const SUPPORTED_ZXING_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.AZTEC,
  BarcodeFormat.PDF_417,
];

const SUPPORTED_NATIVE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'itf',
  'codabar',
  'qr_code',
  'data_matrix',
  'aztec',
  'pdf417',
];

interface NativeBarcodeDetector {
  detect: (
    source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | ImageBitmap
  ) => Promise<Array<{ rawValue?: string; format?: string }>>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

let cachedNativeDetector: NativeBarcodeDetector | null | undefined = undefined;
let cachedZxingFastReader: MultiFormatReader | null = null;
let cachedZxingHardReader: MultiFormatReader | null = null;

function getZxingReader(tryHarder: boolean): MultiFormatReader {
  if (tryHarder && cachedZxingHardReader) return cachedZxingHardReader;
  if (!tryHarder && cachedZxingFastReader) return cachedZxingFastReader;

  const reader = new MultiFormatReader();
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_ZXING_FORMATS);
  if (tryHarder) {
    hints.set(DecodeHintType.TRY_HARDER, true);
  }
  reader.setHints(hints);

  if (tryHarder) cachedZxingHardReader = reader;
  else cachedZxingFastReader = reader;
  return reader;
}

async function getNativeDetector(): Promise<NativeBarcodeDetector | null> {
  if (cachedNativeDetector !== undefined) return cachedNativeDetector;
  if (typeof window === 'undefined') {
    cachedNativeDetector = null;
    return null;
  }
  const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor })
    .BarcodeDetector;
  if (typeof ctor !== 'function') {
    cachedNativeDetector = null;
    return null;
  }
  try {
    let formats = SUPPORTED_NATIVE_FORMATS;
    if (typeof ctor.getSupportedFormats === 'function') {
      const supported = await ctor.getSupportedFormats();
      const filtered = SUPPORTED_NATIVE_FORMATS.filter((f) => supported.includes(f));
      if (filtered.length > 0) formats = filtered;
    }
    cachedNativeDetector = new ctor({ formats });
    return cachedNativeDetector;
  } catch {
    cachedNativeDetector = null;
    return null;
  }
}

function decodeZxingFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tryHarder: boolean
): DecodedBarcodeResult | null {
  try {
    const pixelCount = width * height;
    const luminances = new Uint8ClampedArray(pixelCount);
    for (let i = 0; i < pixelCount; i += 1) {
      const off = i * 4;
      luminances[i] = ((rgba[off] * 77 + rgba[off + 1] * 150 + rgba[off + 2] * 29) >> 8) & 0xff;
    }
    const source = new RGBLuminanceSource(luminances, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const reader = getZxingReader(tryHarder);
    const result = reader.decode(bitmap);
    const text = result.getText()?.trim();
    if (!text) return null;
    return {
      code: text,
      format: BarcodeFormat[result.getBarcodeFormat()] || 'BARCODE',
    };
  } catch {
    return null;
  }
}

/**
 * 100% offline multi-format Barcode (EAN-13, EAN-8, UPC, Code-128, Code-39, ITF)
 * and QR decoder on a live camera video element.
 */
export async function decodeBarcodeOrQrFromVideo(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): Promise<DecodedBarcodeResult | null> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  // Tier 1: Hardware-accelerated native BarcodeDetector (Android WebView / Chrome)
  const nativeDetector = await getNativeDetector();
  if (nativeDetector) {
    try {
      const detected = await nativeDetector.detect(video);
      const first = detected.find((d) => typeof d.rawValue === 'string' && d.rawValue.trim().length > 0);
      if (first?.rawValue) {
        return {
          code: first.rawValue.trim(),
          format: (first.format || 'BARCODE').toUpperCase(),
        };
      }
    } catch {
      // Fall through to pure-JS decoders
    }
  }

  const scale = Math.min(1, 720 / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, w, h);
  const fullData = ctx.getImageData(0, 0, w, h);

  // Tier 2: Fast pure-JS QR scan
  const qr = jsQR(fullData.data, w, h, { inversionAttempts: 'dontInvert' });
  if (qr?.data?.trim()) {
    return { code: qr.data.trim(), format: 'QR_CODE' };
  }

  // Tier 3: Pure-JS ZXing multi-format 1D + 2D barcode scan (center band first for speed/accuracy)
  const bandH = Math.max(60, Math.round(h * 0.52));
  const bandY = Math.max(0, Math.round((h - bandH) / 2));
  const bandData = ctx.getImageData(0, bandY, w, bandH);
  const bandHit = decodeZxingFromRgba(bandData.data, w, bandH, false);
  if (bandHit) return bandHit;

  return decodeZxingFromRgba(fullData.data, w, h, false);
}

/**
 * 100% offline multi-format Barcode + QR decoder on a captured photo DataURL or File.
 */
export async function decodeBarcodeOrQrFromDataUrl(
  dataUrl: string
): Promise<DecodedBarcodeResult | null> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return null;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Görsel okunamadı.'));
      el.src = dataUrl;
    });

    const nativeDetector = await getNativeDetector();
    if (nativeDetector) {
      try {
        const detected = await nativeDetector.detect(img);
        const first = detected.find((d) => typeof d.rawValue === 'string' && d.rawValue.trim().length > 0);
        if (first?.rawValue) {
          return {
            code: first.rawValue.trim(),
            format: (first.format || 'BARCODE').toUpperCase(),
          };
        }
      } catch {
        // Fall through
      }
    }

    const scale = Math.min(1, 960 / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, w, h);
    const fullData = ctx.getImageData(0, 0, w, h);

    const qr = jsQR(fullData.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (qr?.data?.trim()) {
      return { code: qr.data.trim(), format: 'QR_CODE' };
    }

    const fullHit = decodeZxingFromRgba(fullData.data, w, h, true);
    if (fullHit) return fullHit;

    // Also inspect middle strip for tight 1D product barcodes
    const bandH = Math.max(80, Math.round(h * 0.5));
    const bandY = Math.max(0, Math.round((h - bandH) / 2));
    const bandData = ctx.getImageData(0, bandY, w, bandH);
    return decodeZxingFromRgba(bandData.data, w, bandH, true);
  } catch {
    return null;
  }
}

export async function decodeBarcodeOrQrFromImageFile(
  file: File
): Promise<DecodedBarcodeResult | null> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Görsel okunamadı.'));
    reader.readAsDataURL(file);
  });
  return decodeBarcodeOrQrFromDataUrl(dataUrl);
}

/**
 * Instant offline tactile + soft audio confirmation when a product or barcode is found.
 */
export function playScanSuccessFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(55);
    }
  } catch {
    // Ignore unsupported haptics
  }
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1560, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 200);
  } catch {
    // Ignore autoplay restriction
  }
}
