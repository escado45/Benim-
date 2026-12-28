import React from 'react';
import { FileText, MessageCircle, ShieldCheck, X } from 'lucide-react';

interface KvkkModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const KvkkModal: React.FC<KvkkModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="KVKK Aydınlatma Metni"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[85dvh] rounded-3xl bg-white border border-blue-100 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-blue-700 text-white inline-flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 truncate">
                KVKK Aydınlatma Metni
              </h2>
              <p className="text-[11px] text-slate-500">
                6698 Sayılı Kişisel Verilerin Korunması Kanunu
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="KVKK metnini kapat"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto space-y-3.5 text-xs text-slate-600 leading-relaxed">
          <div className="rounded-xl bg-blue-50/80 border border-blue-100 p-3 text-blue-950 font-semibold flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <span>
              Bu uygulama <strong>Osman Gökdemir</strong> tarafından kişisel kullanım için
              tasarlanmıştır. İzinsiz dağıtımı, kopyalanması ve paylaşımı yasaktır.
            </span>
          </div>

          <section className="space-y-1">
            <h3 className="font-extrabold text-slate-900">1. Veri Sorumlusu ve Kapsam</h3>
            <p>
              6698 sayılı Kişisel Verilerin Korunması Kanunu (&ldquo;KVKK&rdquo;) uyarınca, Cadde
              GSM sistemine yalnızca yetkili kullanıcılar tarafından girilen hesap, servis, müşteri,
              cihaz ve işlem verileri güvenli bulut altyapısında işlenir ve saklanır.
            </p>
          </section>

          <section className="space-y-1">
            <h3 className="font-extrabold text-slate-900">2. İşleme Amacı ve Veri İzolasyonu</h3>
            <p>
              Kayıtlı veriler yalnızca teknik servis takibi, stok/veresiye/kasa yönetimi, hesap
              doğrulama, cihaz güvenliği ve otomatik bulut yedekleme amaçlarıyla kullanılır. Her
              yetkili bayinin verileri diğer bayilerden tamamen ayrı tutulur ve yetkisiz üçüncü
              kişilerle paylaşılmaz.
            </p>
          </section>

          <section className="space-y-1">
            <h3 className="font-extrabold text-slate-900">3. Saklama ve Güvenlik</h3>
            <p>
              Kimlik doğrulama, erişim kontrolü ve şifreli iletişim protokolleri kullanılarak
              verilerin bütünlüğü korunur. Yetkisiz erişim, izinsiz APK dağıtımı veya hesap
              paylaşımı tespit edildiğinde cihaz erişimi sonlandırılabilir.
            </p>
          </section>

          <section className="space-y-1">
            <h3 className="font-extrabold text-slate-900">4. KVKK Madde 11 Hakları ve İletişim</h3>
            <p>
              KVKK’nın 11. maddesi kapsamındaki bilgi talebi, düzeltme, silme ve destek
              başvurularınız için aşağıdaki WhatsApp destek hattı üzerinden iletişime geçebilirsiniz.
            </p>
          </section>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <a
            href="https://wa.me/905313885590"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 inline-flex items-center gap-1.5 transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp Destek: 0531 388 55 90
          </a>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 transition"
          >
            Okudum, Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
