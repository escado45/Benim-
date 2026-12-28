export interface LocalVisualCandidate {
  id: string;
  name: string;
  photoDataUrl?: string;
}

export interface LocalVisualMatchResult {
  matchedId: string | null;
  confidence: number;
  reason: string;
  alternativeIds: string[];
}

/**
 * Pure cosine similarity mapped to a 0–100 confidence score between two equal-length feature vectors.
 */
export function computeVisualSimilarityScore(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA <= 0 || normB <= 0) return 0;
  const cosine = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  const clamped = Math.max(0, Math.min(1, cosine));
  return Math.round(clamped * 100);
}

/**
 * Computes a compact spatial color + luminance + RGB histogram feature vector from RGBA pixel data.
 */
export function buildFeatureVectorFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): number[] {
  const pixelCount = width * height;
  if (pixelCount <= 0 || rgba.length < pixelCount * 4) return [];

  const spatial: number[] = [];
  const histR = new Array<number>(8).fill(0);
  const histG = new Array<number>(8).fill(0);
  const histB = new Array<number>(8).fill(0);

  for (let i = 0; i < pixelCount; i += 1) {
    const off = i * 4;
    const r = rgba[off] / 255;
    const g = rgba[off + 1] / 255;
    const b = rgba[off + 2] / 255;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    spatial.push(r, g, b, luma);

    histR[Math.min(7, Math.floor(r * 8))] += 1;
    histG[Math.min(7, Math.floor(g * 8))] += 1;
    histB[Math.min(7, Math.floor(b * 8))] += 1;
  }

  const histogram: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    histogram.push(
      (histR[i] / pixelCount) * 2.5,
      (histG[i] / pixelCount) * 2.5,
      (histB[i] / pixelCount) * 2.5
    );
  }

  return [...spatial, ...histogram];
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel okunamadı'));
    img.src = dataUrl;
  });
}

async function extractFeatureVectorFromDataUrl(dataUrl: string): Promise<number[] | null> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return null;
  }
  try {
    const img = await loadImageElement(dataUrl);
    const size = 12;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const imageData = ctx.getImageData(0, 0, size, size);
    return buildFeatureVectorFromRgba(imageData.data, size, size);
  } catch {
    return null;
  }
}

/**
 * On-device visual product matcher used automatically when running inside the standalone Android APK
 * without an external Gemini API server.
 */
export async function matchAccessoryPhotoLocally(
  queryPhotoDataUrl: string,
  candidates: LocalVisualCandidate[]
): Promise<LocalVisualMatchResult> {
  const candidatesWithPhotos = candidates.filter(
    (c) => typeof c.photoDataUrl === 'string' && c.photoDataUrl.startsWith('data:image/')
  );

  if (candidatesWithPhotos.length === 0) {
    return {
      matchedId: null,
      confidence: 0,
      reason: 'Fotoğraflı kayıtlı aksesuar bulunmadığı için görsel eşleştirme yapılamadı.',
      alternativeIds: [],
    };
  }

  const queryVec = await extractFeatureVectorFromDataUrl(queryPhotoDataUrl);
  if (!queryVec) {
    return {
      matchedId: null,
      confidence: 0,
      reason: 'Çekilen fotoğraf analiz edilemedi. Lütfen tekrar çekin.',
      alternativeIds: [],
    };
  }

  const scored: Array<{ id: string; score: number }> = [];
  for (const item of candidatesWithPhotos) {
    const vec = await extractFeatureVectorFromDataUrl(item.photoDataUrl!);
    if (!vec) continue;
    scored.push({
      id: item.id,
      score: computeVisualSimilarityScore(queryVec, vec),
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (!top || top.score < 72) {
    return {
      matchedId: null,
      confidence: top?.score ?? 0,
      reason: 'Kayıtlı ürün fotoğraflarıyla yeterince yakın eşleşme bulunamadı.',
      alternativeIds: scored.slice(0, 2).map((s) => s.id),
    };
  }

  return {
    matchedId: top.id,
    confidence: top.score,
    reason: `Cihaz içi görsel tanıma ile %${top.score} benzerlik oranında eşleştirildi.`,
    alternativeIds: scored.slice(1, 3).map((s) => s.id),
  };
}
