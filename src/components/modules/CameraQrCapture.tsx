import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  Flashlight,
  ImagePlus,
  QrCode,
  RefreshCw,
  ScanBarcode,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { captureVideoFrame, compressImageFile } from '../../utils/photoStore';
import {
  decodeBarcodeOrQrFromImageFile,
  decodeBarcodeOrQrFromVideo,
  playScanSuccessFeedback,
} from '../../utils/offlineBarcode';

interface CameraQrCaptureProps {
  /**
   * 'photo'  -> Take/pick photo
   * 'qr'     -> 100% offline 1D Barcode (EAN-13/EAN-8/UPC/Code-128/Code-39/ITF) + QR scanner
   * 'hybrid' -> Simultaneous live Barcode/QR auto-detect + instant Photo/Visual capture
   */
  mode: 'photo' | 'qr' | 'hybrid';
  actionLabel?: string;
  onPhotoCaptured?: (dataUrl: string) => void;
  onQrDetected?: (code: string, format?: string) => void;
  /**
   * Optional live auto-visual recognition callback for 'hybrid' mode.
   * Return true when a saved product is confidently locked so the camera stops automatically.
   */
  onLiveVisualFrame?: (frameDataUrl: string) => Promise<boolean>;
  autoVisualEnabled?: boolean;
  onToggleAutoVisual?: () => void;
  liveStatusHint?: string | null;
}

export const CameraQrCapture: React.FC<CameraQrCaptureProps> = ({
  mode,
  actionLabel,
  onPhotoCaptured,
  onQrDetected,
  onLiveVisualFrame,
  autoVisualEnabled = false,
  onToggleAutoVisual,
  liveStatusHint,
}) => {
  const fileInputId = useId();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const barcodeBusyRef = useRef(false);
  const visualBusyRef = useRef(false);
  const lockedRef = useRef(false);

  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'unavailable'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [busyFile, setBusyFile] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    lockedRef.current = false;
    setCameraState('starting');
    setCameraError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('unavailable');
      setCameraError(
        'Bu cihazda canlı kamera desteği bulunamadı. Galeriden fotoğraf seçebilir veya barkod / QR kodu elle girebilirsiniz.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps?.torch));
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState('ready');
    } catch {
      setCameraState('unavailable');
      setCameraError(
        'Kamera açılamadı veya izin verilmedi. Galeriden fotoğraf seçebilir ya da barkod / QR kodu manuel girebilirsiniz.'
      );
    }
  }, [stopStream]);

  useEffect(() => {
    void startCamera();
    return () => {
      stopStream();
    };
  }, [startCamera, stopStream]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  // Continuous 100% offline 1D Barcode + QR frame scanner in 'qr' and 'hybrid' modes
  useEffect(() => {
    if ((mode !== 'qr' && mode !== 'hybrid') || cameraState !== 'ready' || !onQrDetected) return;

    let active = true;
    const interval = window.setInterval(() => {
      if (!active || lockedRef.current || barcodeBusyRef.current) return;
      if (!videoRef.current || !canvasRef.current) return;

      barcodeBusyRef.current = true;
      void decodeBarcodeOrQrFromVideo(videoRef.current, canvasRef.current)
        .then((detected) => {
          if (!active || lockedRef.current || !detected) return;
          lockedRef.current = true;
          active = false;
          window.clearInterval(interval);
          playScanSuccessFeedback();
          stopStream();
          onQrDetected(detected.code, detected.format);
        })
        .catch(() => undefined)
        .finally(() => {
          barcodeBusyRef.current = false;
        });
    }, 150);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [cameraState, mode, onQrDetected, stopStream]);

  // Optional live continuous offline visual match loop in 'hybrid' mode
  useEffect(() => {
    if (mode !== 'hybrid' || cameraState !== 'ready' || !autoVisualEnabled || !onLiveVisualFrame) {
      return;
    }

    let active = true;
    const interval = window.setInterval(() => {
      if (!active || lockedRef.current || visualBusyRef.current || !videoRef.current) return;
      const frame = captureVideoFrame(videoRef.current, 420);
      if (!frame) return;

      visualBusyRef.current = true;
      void onLiveVisualFrame(frame)
        .then((matched) => {
          if (!active || lockedRef.current || !matched) return;
          lockedRef.current = true;
          active = false;
          window.clearInterval(interval);
          playScanSuccessFeedback();
          stopStream();
        })
        .catch(() => undefined)
        .finally(() => {
          visualBusyRef.current = false;
        });
    }, 650);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [autoVisualEnabled, cameraState, mode, onLiveVisualFrame, stopStream]);

  const handleCapturePhoto = () => {
    if (!videoRef.current || !onPhotoCaptured || lockedRef.current) return;
    const frame = captureVideoFrame(videoRef.current, 640);
    if (frame) {
      lockedRef.current = true;
      stopStream();
      onPhotoCaptured(frame);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyFile(true);
    setFileError(null);
    try {
      if (mode === 'qr' && onQrDetected) {
        const decoded = await decodeBarcodeOrQrFromImageFile(file);
        if (decoded) {
          lockedRef.current = true;
          playScanSuccessFeedback();
          stopStream();
          onQrDetected(decoded.code, decoded.format);
        } else {
          setFileError('Seçilen fotoğrafta okunabilir bir barkod veya QR kod bulunamadı.');
        }
      } else if (onPhotoCaptured) {
        const compressed = await compressImageFile(file, 640);
        lockedRef.current = true;
        stopStream();
        onPhotoCaptured(compressed);
      }
    } catch {
      setFileError('Görsel işlenemedi, lütfen başka bir fotoğraf deneyin.');
    } finally {
      setBusyFile(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned || !onQrDetected) return;
    lockedRef.current = true;
    playScanSuccessFeedback();
    stopStream();
    onQrDetected(cleaned, 'MANUAL');
  };

  const showBarcodeGuide = cameraState === 'ready' && (mode === 'qr' || mode === 'hybrid');
  const showManualInput = (mode === 'qr' || mode === 'hybrid') && Boolean(onQrDetected);

  return (
    <div className="space-y-3">
      {/* Live Camera Viewport */}
      <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-cover ${cameraState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />
        <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

        {/* Top Offline Badge & Torch Button */}
        {cameraState === 'ready' && (
          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/75 text-white text-[11px] font-semibold backdrop-blur-sm">
              <WifiOff className="w-3 h-3 text-emerald-400" />
              {mode === 'hybrid'
                ? 'Çevrimdışı Barkod · QR · Görsel'
                : mode === 'qr'
                  ? 'Çevrimdışı Barkod & QR Okuyucu'
                  : 'Çevrimdışı Kamera'}
            </span>

            {torchSupported && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-label={torchOn ? 'Flaş Kapat' : 'Flaş Aç'}
                className={`pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                  torchOn
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-950/75 text-white hover:bg-slate-900'
                }`}
              >
                <Flashlight className="w-3.5 h-3.5" />
                {torchOn ? 'Flaş Açık' : 'Flaş'}
              </button>
            )}
          </div>
        )}

        {/* Targeting Reticle for 1D Barcode + QR + Visual */}
        {showBarcodeGuide && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4">
            <div className="relative w-64 max-w-[82%] h-40 rounded-2xl border-2 border-emerald-400/95 shadow-[0_0_0_9999px_rgba(15,23,42,0.38)] flex items-center justify-center">
              <div className="w-[86%] h-[2px] bg-emerald-400/80 shadow-[0_0_10px_rgba(52,211,153,0.9)] animate-pulse" />
            </div>
            <p className="mt-2.5 px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-medium text-white/95 text-center backdrop-blur-sm">
              {liveStatusHint ||
                (mode === 'hybrid'
                  ? 'Barkod/QR tutun (anında okur) veya Fotoğraf Çek ile ürünü bulun'
                  : 'Barkodu veya QR kodu yeşil çerçeveye yaklaştırın')}
            </p>
          </div>
        )}

        {cameraState === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white/85 gap-2 p-4 text-center">
            <RefreshCw className="w-6 h-6 animate-spin" />
            <span className="text-xs font-medium">Kamera başlatılıyor...</span>
          </div>
        )}

        {cameraState === 'unavailable' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-200 gap-2.5 p-5 text-center bg-slate-900">
            {mode === 'qr' ? (
              <ScanBarcode className="w-9 h-9 text-emerald-400" />
            ) : mode === 'hybrid' ? (
              <QrCode className="w-9 h-9 text-emerald-400" />
            ) : (
              <Camera className="w-9 h-9 text-sky-400" />
            )}
            <p className="text-xs text-slate-300 leading-relaxed max-w-xs">{cameraError}</p>
            <button
              type="button"
              onClick={() => void startCamera()}
              className="mt-1 min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
            >
              Kamerayı Tekrar Dene
            </button>
          </div>
        )}
      </div>

      {/* Primary Shutter / Auto-Visual / Gallery Actions */}
      <div className="flex flex-col sm:flex-row gap-2">
        {(mode === 'photo' || mode === 'hybrid') && cameraState === 'ready' && onPhotoCaptured && (
          <button
            type="button"
            onClick={handleCapturePhoto}
            className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-sky-700 text-white text-sm font-semibold hover:bg-sky-800 active:scale-[0.98] transition"
          >
            <Camera className="w-4 h-4" />
            {actionLabel || (mode === 'hybrid' ? 'Fotoğraf Çek ve Bul' : 'Fotoğraf Çek')}
          </button>
        )}

        {/* Android WebView / APK safe file input via <label htmlFor> + sr-only */}
        <input
          id={fileInputId}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          disabled={busyFile}
          aria-label={mode === 'qr' ? 'Barkod veya QR fotoğrafı seç' : 'Galeriden fotoğraf seç'}
          className="sr-only"
        />

        <label
          htmlFor={fileInputId}
          className={`inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl text-sm font-semibold transition cursor-pointer select-none ${
            busyFile ? 'opacity-60 pointer-events-none' : ''
          } ${
            (mode === 'photo' || mode === 'hybrid') && cameraState !== 'ready'
              ? 'flex-1 bg-sky-700 text-white hover:bg-sky-800'
              : 'flex-1 bg-slate-100 text-slate-800 hover:bg-slate-200'
          }`}
        >
          <ImagePlus className="w-4 h-4" />
          {busyFile
            ? 'İşleniyor...'
            : mode === 'qr'
              ? 'Barkod / QR Fotoğrafı Seç'
              : 'Galeriden Seç'}
        </label>
      </div>

      {/* Optional Live Auto-Visual Recognition Toggle (Hybrid Mode Only) */}
      {mode === 'hybrid' && cameraState === 'ready' && onToggleAutoVisual && (
        <button
          type="button"
          onClick={onToggleAutoVisual}
          className={`w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition ${
            autoVisualEnabled
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles className="w-4 h-4" />
            Canlı Otomatik Görsel Tanıma (Kayıtlı Ürünler)
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
              autoVisualEnabled ? 'bg-emerald-700 text-white' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {autoVisualEnabled ? 'AÇIK' : 'KAPALI'}
          </span>
        </button>
      )}

      {fileError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs font-medium text-red-700"
        >
          {fileError}
        </div>
      )}

      {/* Manual Barcode / QR Entry + USB Scanner Support */}
      {showManualInput && (
        <form onSubmit={handleManualSubmit} className="pt-0.5 flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Barkod / QR okutun veya yazın (Örn. 869... / CGSM-001)"
            aria-label="Barkod veya QR kodu"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            {mode === 'hybrid' ? 'Bul' : actionLabel || 'Kullan'}
          </button>
        </form>
      )}
    </div>
  );
};
