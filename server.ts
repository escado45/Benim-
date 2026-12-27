import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { createDealerNetworkRouter } from './server/dealerNetworkRouter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY ortam değişkeni tanımlı değil.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function stripDataUrlPrefix(raw: string): { base64: string; mimeType: string } {
  const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: 'image/jpeg', base64: raw };
}

interface CandidateInput {
  id: string;
  name: string;
  category: string;
  visualNotes?: string;
  qrCode?: string;
  photoDataUrl?: string;
}

const VALID_CATEGORIES = [
  'Kılıf',
  'Ekran Koruyucu',
  'Şarj & Kablo',
  'Kulaklık',
  'Diğer',
] as const;

const CAPACITOR_ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

function getExtraAllowedOrigins(): Set<string> {
  const raw = (process.env.ALLOWED_ORIGINS || '').trim();
  const set = new Set<string>();
  if (!raw) return set;
  for (const part of raw.split(',')) {
    const clean = part.trim().replace(/\/+$/, '');
    if (clean) set.add(clean);
  }
  return set;
}

function isAllowedGatewayOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '');
  if (CAPACITOR_ALLOWED_ORIGINS.has(normalized)) return true;
  if (getExtraAllowedOrigins().has(normalized)) return true;
  if (hostHeader) {
    try {
      const parsed = new URL(normalized);
      if (parsed.host.toLowerCase() === hostHeader.trim().toLowerCase()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Allowlisted CORS for cross-phone Android APK (Capacitor) <-> Gateway Server communication
  app.use('/api', (req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;
    if (origin && isAllowedGatewayOrigin(origin, host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'cadde-gsm-gateway',
      version: '1.0',
      serverTime: new Date().toISOString(),
    });
  });

  app.use('/api/dealer-network', createDealerNetworkRouter());

  // Visual AI Product Matching: compares camera photo against registered accessory photos & descriptions
  app.post('/api/accessories/match-visual', async (req, res) => {
    try {
      const { queryPhotoDataUrl, candidates } = req.body as {
        queryPhotoDataUrl?: string;
        candidates?: CandidateInput[];
      };

      if (!queryPhotoDataUrl || typeof queryPhotoDataUrl !== 'string') {
        res.status(400).json({ error: 'Arama fotoğrafı gönderilmedi.' });
        return;
      }

      if (!Array.isArray(candidates) || candidates.length === 0) {
        res.json({
          matchedId: null,
          confidence: 0,
          reason: 'Kayıtlı aksesuar bulunmadığı için eşleştirme yapılamadı.',
          alternativeIds: [],
        });
        return;
      }

      const ai = getGeminiClient();
      const queryImg = stripDataUrlPrefix(queryPhotoDataUrl);

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [
        {
          type: 'text',
          text:
            'Sen Cadde GSM mağazasının görsel ürün tanıma asistanısın. ' +
            'Aşağıda önce ARANAN ÜRÜNÜN kamerayla çekilmiş fotoğrafı, ardından mağazada kayıtlı ürünlerin bilgileri ve varsa fotoğrafları verilmiştir. ' +
            'Fotoğrafı kayıtlı ürün fotoğrafları ve açıklamalarıyla dikkatlice karşılaştır. Aynı ürün veya en yüksek görsel eşleşmeye sahip ürünün ID bilgisini döndür. ' +
            'Eğer aranan fotoğraf kayıtlı hiçbir ürünle uyuşmuyorsa matchedId alanını boş string ("") bırak ve confidence değerini 35 altında tut.',
        },
        {
          type: 'text',
          text: '--- ARANAN ÜRÜN FOTOĞRAFI ---',
        },
        {
          type: 'image',
          mime_type: queryImg.mimeType,
          data: queryImg.base64,
        },
        {
          type: 'text',
          text: '--- MAĞAZA KAYITLI ÜRÜN KATALOĞU ---',
        },
      ];

      let attachedPhotos = 0;
      const validIds = new Set<string>();

      for (const item of candidates.slice(0, 40)) {
        if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
        validIds.add(item.id);
        const notesPart = item.visualNotes ? ` | Görsel Not: ${item.visualNotes}` : '';
        const qrPart = item.qrCode ? ` | QR: ${item.qrCode}` : '';
        inputBlocks.push({
          type: 'text',
          text: `ÜRÜN ID: ${item.id} | Ad: ${item.name} | Kategori: ${item.category}${notesPart}${qrPart}`,
        });

        if (item.photoDataUrl && attachedPhotos < 14) {
          const parsed = stripDataUrlPrefix(item.photoDataUrl);
          if (parsed.base64.length > 50 && parsed.base64.length < 400_000) {
            inputBlocks.push({
              type: 'image',
              mime_type: parsed.mimeType,
              data: parsed.base64,
            });
            attachedPhotos += 1;
          }
        }
      }

      inputBlocks.push({
        type: 'text',
        text: 'Lütfen yalnızca geçerli JSON formatında yanıt ver. reason alanı kısa, anlaşılır Türkçe tek bir cümle olsun.',
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputBlocks,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              matchedId: {
                type: 'string',
                description: 'Eşleşen kayıtlı ürünün birebir ID değeri, eşleşme yoksa boş string.',
              },
              confidence: {
                type: 'number',
                description: '0 ile 100 arasında görsel eşleşme güven skoru.',
              },
              reason: {
                type: 'string',
                description: 'Kısa Türkçe eşleşme açıklaması.',
              },
              alternativeIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'En fazla 2 alternatif ürün ID listesi.',
              },
            },
            required: ['matchedId', 'confidence', 'reason', 'alternativeIds'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as {
        matchedId?: string;
        confidence?: number;
        reason?: string;
        alternativeIds?: string[];
      };

      const confidence = Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 0)));
      const rawMatchedId = typeof parsed.matchedId === 'string' ? parsed.matchedId.trim() : '';
      const matchedId = rawMatchedId && validIds.has(rawMatchedId) && confidence >= 40 ? rawMatchedId : null;
      const alternativeIds = Array.isArray(parsed.alternativeIds)
        ? parsed.alternativeIds
            .filter((id): id is string => typeof id === 'string' && validIds.has(id) && id !== matchedId)
            .slice(0, 2)
        : [];

      res.json({
        matchedId,
        confidence,
        reason:
          typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
            ? parsed.reason.trim()
            : matchedId
              ? 'Fotoğraf kayıtlı ürünle eşleştirildi.'
              : 'Kayıtlı ürünlerle eşleşen bir aksesuar bulunamadı.',
        alternativeIds,
      });
    } catch (error) {
      console.error('Visual match error:', error);
      const message =
        error instanceof Error ? error.message : 'Görsel tanıma sırasında sunucu hatası oluştu.';
      res.status(500).json({ error: message });
    }
  });

  // Visual AI Product Photo Analysis: suggests name, category & compact visual notes when adding a product
  app.post('/api/accessories/analyze-photo', async (req, res) => {
    try {
      const { photoDataUrl } = req.body as { photoDataUrl?: string };
      if (!photoDataUrl || typeof photoDataUrl !== 'string') {
        res.status(400).json({ error: 'Analiz edilecek fotoğraf gönderilmedi.' });
        return;
      }

      const ai = getGeminiClient();
      const img = stripDataUrlPrefix(photoDataUrl);

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: [
          {
            type: 'image',
            mime_type: img.mimeType,
            data: img.base64,
          },
          {
            type: 'text',
            text:
              'Bu telefon aksesuarı fotoğrafını incele. ' +
              'Türkçe kısa ürün adı (max 80 karakter), en uygun kategori (sadece şu değerlerden biri: "Kılıf", "Ekran Koruyucu", "Şarj & Kablo", "Kulaklık", "Diğer") ' +
              've daha sonra aynı ürünü kameradan tanımaya yardımcı olacak görsel ayırt edici özellikler (renk, şekil, kutu/yazı, uç tipi — max 200 karakter) üret.',
          },
        ],
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedName: { type: 'string' },
              suggestedCategory: { type: 'string' },
              visualNotes: { type: 'string' },
            },
            required: ['suggestedName', 'suggestedCategory', 'visualNotes'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as {
        suggestedName?: string;
        suggestedCategory?: string;
        visualNotes?: string;
      };

      const category = VALID_CATEGORIES.includes(
        parsed.suggestedCategory as (typeof VALID_CATEGORIES)[number]
      )
        ? parsed.suggestedCategory
        : 'Diğer';

      res.json({
        suggestedName: (parsed.suggestedName || '').trim().slice(0, 120),
        suggestedCategory: category,
        visualNotes: (parsed.visualNotes || '').trim().slice(0, 300),
      });
    } catch (error) {
      console.error('Analyze photo error:', error);
      const message =
        error instanceof Error ? error.message : 'Fotoğraf analizi sırasında sunucu hatası oluştu.';
      res.status(500).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: enableHmr ? undefined : false,
        hmr: enableHmr ? { server: httpServer } : false,
      },
      appType: 'spa',
    });

    if (!enableHmr) {
      const noWsViteClient = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(noWsViteClient);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Cadde GSM server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
