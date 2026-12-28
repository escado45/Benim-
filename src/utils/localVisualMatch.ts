export interface LocalVisualCandidate {
  id: string;
  name: string;
  photoDataUrl?: string;
  /** Optional multi-angle reference photos (up to 3 angles per saved product). */
  photoDataUrls?: string[];
}

export interface LocalVisualMatchAlternative {
  id: string;
  score: number;
}

export interface LocalVisualMatchResult {
  matchedId: string | null;
  confidence: number;
  reason: string;
  alternativeIds: string[];
  alternatives?: LocalVisualMatchAlternative[];
}

export interface VisualSignature {
  /** Zero-mean, unit-variance 8x8 opponent-color spatial grid (192 floats, illumination-invariant). */
  spatialOpponent: number[];
  /** Center-weighted 36-bin HSV color distribution (rotation- and shift-invariant). */
  hsvHistogram: number[];
  /** 4x4 spatial cell x 8-bin gradient orientation histogram (128 floats, shape/logo/edge fingerprint). */
  edgeHog: number[];
  /** 12x12 horizontal + vertical difference hash (288 bits). */
  dHashBits: Uint8Array;
}

const PATCH_SIZE = 32;
const SIGNATURE_CACHE = new Map<string, VisualSignature>();

function makePhotoCacheKey(dataUrl: string, cropRatio: number): string {
  const len = dataUrl.length;
  const head = dataUrl.slice(0, 48);
  const mid = dataUrl.slice(Math.floor(len / 2), Math.floor(len / 2) + 32);
  const tail = dataUrl.slice(Math.max(0, len - 32));
  return `${cropRatio}:${len}:${head}:${mid}:${tail}`;
}

/**
 * Pure cosine similarity mapped to a 0–100 confidence score between two equal-length feature vectors.
 * Preserved for backward compatibility and unit tests.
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
 * Compact spatial color + luminance + RGB histogram vector from RGBA pixel data.
 * Preserved for backward compatibility.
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

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  if (sumSq <= 1e-12) return vec.map(() => 0);
  const inv = 1 / Math.sqrt(sumSq);
  return vec.map((v) => v * inv);
}

function zScoreNormalize(vec: number[]): number[] {
  if (vec.length === 0) return [];
  let sum = 0;
  for (let i = 0; i < vec.length; i += 1) sum += vec[i];
  const mean = sum / vec.length;
  let varSum = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const d = vec[i] - mean;
    varSum += d * d;
  }
  const std = Math.sqrt(varSum / vec.length);
  if (std < 1e-5) {
    return vec.map(() => 0);
  }
  return l2Normalize(vec.map((v) => (v - mean) / std));
}

/**
 * Rotates a square RGBA buffer 90 degrees clockwise in pure JS (< 0.2ms for 32x32).
 */
export function rotateSquareRgba90(rgba: Uint8ClampedArray, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const srcIdx = (y * size + x) * 4;
      const dstX = size - 1 - y;
      const dstY = x;
      const dstIdx = (dstY * size + dstX) * 4;
      out[dstIdx] = rgba[srcIdx];
      out[dstIdx + 1] = rgba[srcIdx + 1];
      out[dstIdx + 2] = rgba[srcIdx + 2];
      out[dstIdx + 3] = rgba[srcIdx + 3];
    }
  }
  return out;
}

/**
 * Extracts our 4-signal illumination-, background-, and shape-aware visual fingerprint
 * from a square RGBA patch (typically 32x32).
 */
export function extractVisualSignatureFromRgba(
  rgba: Uint8ClampedArray,
  size: number
): VisualSignature {
  const luma = new Float32Array(size * size);
  const hsvHistogram = new Array<number>(36).fill(0);
  let hsvWeightTotal = 0;

  const half = (size - 1) / 2;
  const maxDistSq = Math.max(1, half * half * 2);

  // 1. Center-weighted HSV color signature + luma plane
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const off = idx * 4;
      const r = rgba[off] / 255;
      const g = rgba[off + 1] / 255;
      const b = rgba[off + 2] / 255;

      luma[idx] = 0.299 * r + 0.587 * g + 0.114 * b;

      // Focus strongly on the product in the center, suppress desk/hand edges
      const dx = x - half;
      const dy = y - half;
      const distNorm = (dx * dx + dy * dy) / maxDistSq;
      const centerWeight = Math.exp(-distNorm * 2.2);
      hsvWeightTotal += centerWeight;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const delta = maxC - minC;
      const sat = maxC > 1e-5 ? delta / maxC : 0;

      if (sat < 0.16 || maxC < 0.12) {
        // Achromatic bins (24..35): distinguishes white, silver, gray, charcoal, black accessories
        const vBin = Math.min(11, Math.floor(maxC * 12));
        hsvHistogram[24 + vBin] += centerWeight;
      } else {
        let hue = 0;
        if (delta > 1e-5) {
          if (maxC === r) hue = ((g - b) / delta) % 6;
          else if (maxC === g) hue = (b - r) / delta + 2;
          else hue = (r - g) / delta + 4;
          hue *= 60;
          if (hue < 0) hue += 360;
        }
        const hBin = Math.min(11, Math.floor((hue / 360) * 12));
        const sBand = sat >= 0.52 ? 1 : 0;
        hsvHistogram[hBin * 2 + sBand] += centerWeight;
      }
    }
  }

  if (hsvWeightTotal > 0) {
    for (let i = 0; i < hsvHistogram.length; i += 1) {
      hsvHistogram[i] /= hsvWeightTotal;
    }
  }

  // 2. Illumination-normalized 8x8 spatial opponent-color grid (L, R-G, B-Y)
  const gridDim = 8;
  const cellStep = size / gridDim;
  const gridL: number[] = [];
  const gridRG: number[] = [];
  const gridBY: number[] = [];

  for (let gy = 0; gy < gridDim; gy += 1) {
    for (let gx = 0; gx < gridDim; gx += 1) {
      const y0 = Math.floor(gy * cellStep);
      const y1 = Math.max(y0 + 1, Math.floor((gy + 1) * cellStep));
      const x0 = Math.floor(gx * cellStep);
      const x1 = Math.max(x0 + 1, Math.floor((gx + 1) * cellStep));

      let sumL = 0;
      let sumRG = 0;
      let sumBY = 0;
      let count = 0;

      for (let y = y0; y < y1 && y < size; y += 1) {
        for (let x = x0; x < x1 && x < size; x += 1) {
          const off = (y * size + x) * 4;
          const r = rgba[off] / 255;
          const g = rgba[off + 1] / 255;
          const b = rgba[off + 2] / 255;
          sumL += 0.299 * r + 0.587 * g + 0.114 * b;
          sumRG += r - g;
          sumBY += 0.5 * (r + g) - b;
          count += 1;
        }
      }

      const cx = (gx + 0.5) / gridDim - 0.5;
      const cy = (gy + 0.5) / gridDim - 0.5;
      const cellWeight = 0.55 + 0.45 * Math.exp(-(cx * cx + cy * cy) * 3.5);
      const inv = count > 0 ? 1 / count : 0;

      gridL.push(sumL * inv * cellWeight);
      gridRG.push(sumRG * inv * cellWeight);
      gridBY.push(sumBY * inv * cellWeight);
    }
  }

  const spatialOpponent = [
    ...zScoreNormalize(gridL),
    ...zScoreNormalize(gridRG),
    ...zScoreNormalize(gridBY),
  ];

  // 3. Multi-cell Edge Orientation Histogram (HOG-lite: 4x4 spatial cells x 8 orientation bins)
  const hogCells = 4;
  const hogBins = 8;
  const hog = new Array<number>(hogCells * hogCells * hogBins).fill(0);

  for (let y = 1; y < size - 1; y += 1) {
    for (let x = 1; x < size - 1; x += 1) {
      const gxVal = luma[y * size + (x + 1)] - luma[y * size + (x - 1)];
      const gyVal = luma[(y + 1) * size + x] - luma[(y - 1) * size + x];
      const mag = Math.hypot(gxVal, gyVal);
      if (mag < 0.015) continue;

      let angle = Math.atan2(gyVal, gxVal);
      if (angle < 0) angle += Math.PI; // unsigned 0..PI
      const bin = Math.min(hogBins - 1, Math.floor((angle / Math.PI) * hogBins));
      const cx = Math.min(hogCells - 1, Math.floor((x / size) * hogCells));
      const cy = Math.min(hogCells - 1, Math.floor((y / size) * hogCells));
      hog[(cy * hogCells + cx) * hogBins + bin] += mag;
    }
  }
  const edgeHog = l2Normalize(hog);

  // 4. Bidirectional 12x12 Structural dHash (288 bits)
  const hashDim = 12;
  const small = new Float32Array((hashDim + 1) * (hashDim + 1));
  const stepH = size / (hashDim + 1);
  for (let hy = 0; hy <= hashDim; hy += 1) {
    for (let hx = 0; hx <= hashDim; hx += 1) {
      const sy = Math.min(size - 1, Math.floor((hy + 0.5) * stepH));
      const sx = Math.min(size - 1, Math.floor((hx + 0.5) * stepH));
      small[hy * (hashDim + 1) + hx] = luma[sy * size + sx];
    }
  }

  const dHashBits = new Uint8Array(hashDim * hashDim * 2);
  let bitIdx = 0;
  for (let hy = 0; hy < hashDim; hy += 1) {
    for (let hx = 0; hx < hashDim; hx += 1) {
      const cur = small[hy * (hashDim + 1) + hx];
      const right = small[hy * (hashDim + 1) + (hx + 1)];
      const down = small[(hy + 1) * (hashDim + 1) + hx];
      dHashBits[bitIdx] = cur >= right ? 1 : 0;
      bitIdx += 1;
      dHashBits[bitIdx] = cur >= down ? 1 : 0;
      bitIdx += 1;
    }
  }

  return {
    spatialOpponent,
    hsvHistogram,
    edgeHog,
    dHashBits,
  };
}

function dotSimilarityUnit(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  // Each of 3 sub-blocks is unit length so max dot is ~3 when all 3 have variance
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 1e-9 || normB <= 1e-9) return 0;
  const cos = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(0, Math.min(1, (cos + 1) / 2));
}

function positiveCosineUnit(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 1e-9 || normB <= 1e-9) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

function bhattacharyyaCoefficient(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] > 0 && b[i] > 0) {
      sum += Math.sqrt(a[i] * b[i]);
    }
  }
  return Math.max(0, Math.min(1, sum));
}

function dHashSimilarity(a: Uint8Array, b: Uint8Array): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) same += 1;
  }
  const ratio = same / a.length;
  // Random images average ~0.50; map [0.50..1.0] smoothly into [0..1]
  return Math.max(0, Math.min(1, (ratio - 0.48) / 0.52));
}

/**
 * Computes a calibrated 0..100 similarity score between two VisualSignatures.
 * Returns 100 for identical images and sharply separates different products even under lighting shifts.
 */
export function computeVisualSignatureSimilarity(
  a: VisualSignature,
  b: VisualSignature
): number {
  const spatial = dotSimilarityUnit(a.spatialOpponent, b.spatialOpponent);
  const hsv = bhattacharyyaCoefficient(a.hsvHistogram, b.hsvHistogram);
  const hog = positiveCosineUnit(a.edgeHog, b.edgeHog);
  const hash = dHashSimilarity(a.dHashBits, b.dHashBits);

  // If spatial color/edge is completely flat (solid uniform color images), weight HSV higher
  const hasSpatialTexture =
    a.spatialOpponent.some((v) => Math.abs(v) > 0.01) &&
    b.spatialOpponent.some((v) => Math.abs(v) > 0.01);

  const combined = hasSpatialTexture
    ? 0.30 * spatial + 0.28 * hsv + 0.26 * hog + 0.16 * hash
    : 0.72 * hsv + 0.28 * hash;

  return Math.round(Math.max(0, Math.min(100, combined * 100)));
}

/**
 * Compares a query RGBA patch against a reference RGBA patch across 0°/90°/180°/270°
 * so products held sideways or upside-down still match accurately.
 */
export function computeRotationInvariantPatchScore(
  queryRgba: Uint8ClampedArray,
  refSignature: VisualSignature,
  size: number
): number {
  let best = 0;
  let current = queryRgba;
  for (let r = 0; r < 4; r += 1) {
    const sig = extractVisualSignatureFromRgba(current, size);
    const score = computeVisualSignatureSimilarity(sig, refSignature);
    if (score > best) best = score;
    if (best >= 99) break;
    if (r < 3) current = rotateSquareRgba90(current, size);
  }
  return best;
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel okunamadı'));
    img.src = dataUrl;
  });
}

function extractCenterCropRgba(
  img: HTMLImageElement,
  cropRatio: number,
  size = PATCH_SIZE
): Uint8ClampedArray | null {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return null;

  const baseSide = Math.min(iw, ih) * cropRatio;
  const sx = Math.max(0, (iw - baseSide) / 2);
  const sy = Math.max(0, (ih - baseSide) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, sx, sy, baseSide, baseSide, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

async function getCachedSignature(
  dataUrl: string,
  cropRatio: number
): Promise<VisualSignature | null> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return null;
  }
  const key = makePhotoCacheKey(dataUrl, cropRatio);
  const hit = SIGNATURE_CACHE.get(key);
  if (hit) return hit;

  try {
    const img = await loadImageElement(dataUrl);
    const rgba = extractCenterCropRgba(img, cropRatio, PATCH_SIZE);
    if (!rgba) return null;
    const sig = extractVisualSignatureFromRgba(rgba, PATCH_SIZE);
    if (SIGNATURE_CACHE.size > 400) {
      SIGNATURE_CACHE.clear();
    }
    SIGNATURE_CACHE.set(key, sig);
    return sig;
  } catch {
    return null;
  }
}

async function getQueryRotationSignatures(dataUrl: string): Promise<VisualSignature[]> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return [];
  }
  try {
    const img = await loadImageElement(dataUrl);
    const sigs: VisualSignature[] = [];
    // Two center scales (86% full product view + 62% close-up view) x 4 rotations
    for (const cropRatio of [0.86, 0.62]) {
      const base = extractCenterCropRgba(img, cropRatio, PATCH_SIZE);
      if (!base) continue;
      let patch = base;
      for (let r = 0; r < 4; r += 1) {
        sigs.push(extractVisualSignatureFromRgba(patch, PATCH_SIZE));
        if (r < 3) patch = rotateSquareRgba90(patch, PATCH_SIZE);
      }
    }
    return sigs;
  } catch {
    return [];
  }
}

export function clearVisualSignatureCache(): void {
  SIGNATURE_CACHE.clear();
}

/**
 * 100% offline, zero-internet, multi-scale & rotation-tolerant visual product matcher.
 * Compares the captured photo exclusively against your own saved products (up to 3 angles each).
 */
export async function matchAccessoryPhotoLocally(
  queryPhotoDataUrl: string,
  candidates: LocalVisualCandidate[],
  options?: { strictThreshold?: boolean }
): Promise<LocalVisualMatchResult> {
  const normalizedCandidates = candidates
    .map((c) => {
      const urls = new Set<string>();
      if (typeof c.photoDataUrl === 'string' && c.photoDataUrl.startsWith('data:image/')) {
        urls.add(c.photoDataUrl);
      }
      if (Array.isArray(c.photoDataUrls)) {
        for (const u of c.photoDataUrls) {
          if (typeof u === 'string' && u.startsWith('data:image/')) {
            urls.add(u);
          }
        }
      }
      return { id: c.id, name: c.name, photos: Array.from(urls).slice(0, 3) };
    })
    .filter((c) => c.photos.length > 0);

  if (normalizedCandidates.length === 0) {
    return {
      matchedId: null,
      confidence: 0,
      reason: 'Fotoğraflı kayıtlı ürün bulunmadığı için görsel karşılaştırma yapılamadı.',
      alternativeIds: [],
      alternatives: [],
    };
  }

  const querySigs = await getQueryRotationSignatures(queryPhotoDataUrl);
  if (querySigs.length === 0) {
    return {
      matchedId: null,
      confidence: 0,
      reason: 'Çekilen fotoğraf analiz edilemedi. Lütfen ürünü net şekilde tekrar çekin.',
      alternativeIds: [],
      alternatives: [],
    };
  }

  const scored: Array<{ id: string; score: number }> = [];

  for (const item of normalizedCandidates) {
    let bestForItem = 0;
    for (const refPhoto of item.photos) {
      const refSigFull = await getCachedSignature(refPhoto, 0.86);
      const refSigTight = await getCachedSignature(refPhoto, 0.68);
      const refSigs = [refSigFull, refSigTight].filter(
        (s): s is VisualSignature => s !== null
      );

      for (const refSig of refSigs) {
        for (const qSig of querySigs) {
          const score = computeVisualSignatureSimilarity(qSig, refSig);
          if (score > bestForItem) bestForItem = score;
        }
      }
    }
    if (bestForItem > 0) {
      scored.push({ id: item.id, score: bestForItem });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const second = scored[1];
  const margin = top ? top.score - (second?.score ?? 0) : 0;

  const minDirectScore = options?.strictThreshold ? 74 : 66;
  const minMarginScore = options?.strictThreshold ? 65 : 54;
  const minMarginGap = options?.strictThreshold ? 10 : 8;

  const isConfidentMatch =
    Boolean(top) &&
    (top!.score >= minDirectScore ||
      (top!.score >= minMarginScore && (scored.length === 1 || margin >= minMarginGap)));

  if (!top || !isConfidentMatch) {
    return {
      matchedId: null,
      confidence: top?.score ?? 0,
      reason:
        'Kayıtlı ürün fotoğraflarıyla kesin eşleşme bulunamadı. Aşağıdaki en yakın ürünleri kontrol edebilir veya daha net çekebilirsiniz.',
      alternativeIds: scored.slice(0, 3).map((s) => s.id),
      alternatives: scored.slice(0, 3),
    };
  }

  return {
    matchedId: top.id,
    confidence: top.score,
    reason: `Çevrimdışı görsel motor %${top.score} benzerlik ile kayıtlı ürününüzü buldu.`,
    alternativeIds: scored.slice(1, 4).map((s) => s.id),
    alternatives: scored.slice(1, 4),
  };
}
