import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Link2,
  Loader2,
  Server,
  Unplug,
} from 'lucide-react';
import {
  clearConfiguredGatewayUrl,
  getConfiguredGatewayUrl,
  setConfiguredGatewayUrl,
  testGatewayConnection,
} from '../utils/gatewayConfig';
import {
  getActiveConnectionMode,
  resetGatewayBackendDetection,
} from '../services/dealerNetworkApi';

interface GatewayConnectionBarProps {
  onGatewayChanged: () => void;
  compact?: boolean;
}

export const GatewayConnectionBar: React.FC<GatewayConnectionBarProps> = ({
  onGatewayChanged,
  compact = false,
}) => {
  const [savedUrl, setSavedUrl] = useState<string>(() => getConfiguredGatewayUrl());
  const [inputUrl, setInputUrl] = useState<string>(() => getConfiguredGatewayUrl());
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const connectionMode = getActiveConnectionMode();
  const isConnectedToRemoteGateway = Boolean(savedUrl);
  const isSameOriginGateway = !savedUrl && connectionMode === 'gateway';

  const handleTestAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsTesting(true);
    try {
      const result = await testGatewayConnection(inputUrl);
      if (!result.ok) {
        setFeedback({ type: 'error', text: result.error });
        return;
      }
      const saved = setConfiguredGatewayUrl(result.info.url);
      if (!saved.valid) {
        setFeedback({ type: 'error', text: saved.error });
        return;
      }
      resetGatewayBackendDetection();
      setSavedUrl(saved.normalized);
      setInputUrl(saved.normalized);
      setFeedback({
        type: 'success',
        text: `Ağ Geçidi bağlandı (${result.info.dealerCount}/${result.info.maxDealers} bayi · ${result.info.latencyMs} ms). Tüm telefonlar artık bu sunucu üzerinden ortak çalışır.`,
      });
      onGatewayChanged();
    } finally {
      setIsTesting(false);
    }
  };

  const handleDisconnect = () => {
    clearConfiguredGatewayUrl();
    resetGatewayBackendDetection();
    setSavedUrl('');
    setInputUrl('');
    setFeedback({
      type: 'success',
      text: 'Ağ Geçidi bağlantısı kaldırıldı.',
    });
    onGatewayChanged();
  };

  const handleCopyUrl = async () => {
    const shareable =
      savedUrl ||
      (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)
        ? window.location.origin
        : '');
    if (!shareable) return;
    try {
      await navigator.clipboard.writeText(shareable);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in some WebViews
    }
  };

  return (
    <section
      aria-label="Ortak Ağ Geçidi Sunucusu"
      className={`rounded-2xl border transition ${
        isConnectedToRemoteGateway || isSameOriginGateway
          ? 'bg-white border-emerald-200'
          : 'bg-amber-50/70 border-amber-200'
      } ${compact ? 'p-3.5' : 'p-4'}`}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isConnectedToRemoteGateway || isSameOriginGateway
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            <Server className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <span>
                {isConnectedToRemoteGateway
                  ? 'Merkez Sunucu Bağlı'
                  : isSameOriginGateway
                    ? 'Canlı Merkez Sunucu Aktif'
                    : 'Tek Telefon Modu — Merkez Sunucu Bağlı Değil'}
              </span>
              {(isConnectedToRemoteGateway || isSameOriginGateway) && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
            </div>
            <p className="text-[11px] text-slate-600 truncate">
              {isConnectedToRemoteGateway
                ? savedUrl
                : isSameOriginGateway
                  ? 'İnternete bağlanan tüm APK cihazları yönetici paneline otomatik düşer'
                  : 'Diğer telefonların yönetici paneline otomatik düşmesi için sunucu adresini bağlayın'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isConnectedToRemoteGateway && (
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="min-h-[34px] px-2.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-[11px] font-bold inline-flex items-center gap-1 transition"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Kopyalandı' : 'Adresi Kopyala'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsOpen((prev) => !prev);
              setFeedback(null);
            }}
            className={`min-h-[34px] px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 transition ${
              isConnectedToRemoteGateway || isSameOriginGateway
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-amber-900 text-white hover:bg-amber-950'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            {isOpen ? 'Kapat' : isConnectedToRemoteGateway ? 'Sunucuyu Değiştir' : 'Sunucu Bağla'}
          </button>
        </div>
      </div>

      {isOpen && (
        <form onSubmit={handleTestAndConnect} className="mt-3.5 pt-3.5 border-t border-slate-200/80 space-y-3" noValidate>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Bu APK&apos;yı kuran tüm telefonların internete bağlandığında yönetici hesabınıza otomatik düşmesi için
            yayınladığınız sunucu adresini (ör. <span className="font-mono font-semibold text-slate-800">https://cadde-gsm-....a.run.app</span>)
            girin ve <strong>Test Et ve Bağlan</strong> butonuna dokunun.
          </p>

          <div>
            <label htmlFor="gateway-server-url" className="block text-[11px] font-bold text-slate-700 mb-1">
              Ağ Geçidi Sunucu Adresi (HTTPS)
            </label>
            <div className="relative">
              <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="gateway-server-url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                value={inputUrl}
                onChange={(e) => setInputUrl(e.target.value)}
                placeholder="https://cadde-gsm-gateway.a.run.app"
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
            </div>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`rounded-xl px-3 py-2 text-[11px] font-semibold border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="submit"
              disabled={isTesting}
              className="flex-1 min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {isTesting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Bağlantı Test Ediliyor...
                </>
              ) : (
                <>
                  <Server className="w-3.5 h-3.5" />
                  Test Et ve Bağlan
                </>
              )}
            </button>

            {savedUrl && (
              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-xs font-bold inline-flex items-center gap-1 transition"
              >
                <Unplug className="w-3.5 h-3.5" />
                Ayır
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
};
