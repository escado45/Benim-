import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, QrCode, RefreshCw } from 'lucide-react';
import {
  captureVideoFrame,
  compressImageFile,
  decodeQrFromImageFile,
  decodeQrFromVideo,
} from '../../utils/photoStore';

interface CameraQrCaptureProps {
  mode: 'photo' | 'qr';
  actionLabel?: string;
  onPhotoCaptured?: (dataUrl: string) => void;
  onQrDetected?: (code: string) => void;
}

export const CameraQrCapture: React.FC<CameraQrCaptureProps> = ({
  mode,
  actionLabel,
  onPhotoCaptured,
  onQrDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'unavailable'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [qrFileError, setQrFileError] = useState<string | null>(null);
  const [busyFile, setBusyFile] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    setCameraState('starting');
    setCameraError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('unavailable');
      setCameraError('Bu cihazda canlı kamera desteği bulunamadı. Aşağıdan fotoğraf seçebilir veya kod girebilirsiniz.');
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
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState('ready');
    } catch {
      setCameraState('unavailable');
      setCameraError('Kamera açılamadı veya izin verilmedi. Galeriden fotoğraf seçebilir ya da QR kodunu manuel girebilirsiniz.');
    }
  }, [stopStream]);

  useEffect(() => {
    void startCamera();
    return () => {
      stopStream();
    };
  }, [startCamera, stopStream]);

  // Continuous QR frame scanner when in QR mode
  useEffect(() => {
    if (mode !== 'qr' || cameraState !== 'ready' || !onQrDetected) return;

    let active = true;
    const interval = window.setInterval(() => {
      if (!active || !videoRef.current || !canvasRef.current) return;
      const detected = decodeQrFromVideo(videoRef.current, canvasRef.current);
      if (detected) {
        active = false;
        window.clearInterval(interval);
        stopStream();
        onQrDetected(detected);
      }
    }, 180);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [cameraState, mode, onQrDetected, stopStream]);

  const handleCapturePhoto = () => {
    if (!videoRef.current || !onPhotoCaptured) return;
    const frame = captureVideoFrame(videoRef.current, 640);
    if (frame) {
      stopStream();
      onPhotoCaptured(frame);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyFile(true);
    setQrFileError(null);
    try {
      if (mode === 'photo' && onPhotoCaptured) {
        const compressed = await compressImageFile(file, 640);
        stopStream();
        onPhotoCaptured(compressed);
      } else if (mode === 'qr' && onQrDetected) {
        const decoded = await decodeQrFromImageFile(file);
        if (decoded) {
          stopStream();
          onQrDetected(decoded);
        } else {
          setQrFileError('Seçilen fotoğrafta okunabilir bir QR kod bulunamadı.');
        }
      }
    } catch {
      setQrFileError('Görsel işlenemedi, lütfen başka bir fotoğraf deneyin.');
    } finally {
      setBusyFile(false);
    }
  };

  const handleManualQrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned || !onQrDetected) return;
    stopStream();
    onQrDetected(cleaned);
  };

  return (
    <div className="space-y-3.5">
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

        {cameraState === 'ready' && mode === 'qr' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="w-48 h-48 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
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

      {/* Primary Shutter / Upload Actions */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        {mode === 'photo' && cameraState === 'ready' && (
          <button
            type="button"
            onClick={handleCapturePhoto}
            className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-sky-700 text-white text-sm font-semibold hover:bg-sky-800 active:scale-[0.98] transition"
          >
            <Camera className="w-4 h-4" />
            {actionLabel || 'Fotoğraf Çek'}
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture={mode === 'photo' ? 'environment' : undefined}
          onChange={handleFileChange}
          aria-label={mode === 'photo' ? 'Fotoğraf yükle' : 'QR fotoğrafı yükle'}
          className="hidden"
        />

        <button
          type="button"
          disabled={busyFile}
          onClick={() => fileInputRef.current?.click()}
          className={`inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl text-sm font-semibold transition ${
            mode === 'photo' && cameraState !== 'ready'
              ? 'flex-1 bg-sky-700 text-white hover:bg-sky-800'
              : 'flex-1 bg-slate-100 text-slate-800 hover:bg-slate-200'
          }`}
        >
          <ImagePlus className="w-4 h-4" />
          {busyFile
            ? 'İşleniyor...'
            : mode === 'photo'
              ? 'Galeriden Fotoğraf Seç'
              : 'QR Fotoğrafı Seç'}
        </button>
      </div>

      {qrFileError && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs font-medium text-red-700">
          {qrFileError}
        </div>
      )}

      {/* Manual QR entry / USB scanner support */}
      {mode === 'qr' && (
        <form onSubmit={handleManualQrSubmit} className="pt-1 flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="QR kodu okutun veya yazın (Örn. CGSM-25W-001)"
            aria-label="QR kodu"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            {actionLabel || 'Devam Et'}
          </button>
        </form>
      )}
    </div>
  );
};
