# Cadde GSM Android Servis · Turgutlu

Cadde GSM Turgutlu için geliştirilmiş tam yetkili Yönetici ve 25 Bayi Ağı destekli Teknik Servis, Aksesuar (Görsel AI & QR), Cihazlar, Ortak Cihaz Havuzu, Veresiye ve Kasa uygulaması.

## Çoklu Telefon Ortak Havuz Ağ Geçidi (Canlı Sunucu)

Farklı Android telefonlara kurulan APK'ların aynı **Ortak Cihaz Havuzu**, bayi hesapları, ilan onayları ve uzaktan kilit/imha komutları üzerinden anlık haberleşmesi için canlı bir Ağ Geçidi sunucusu gerekir:

1. **Sunucuyu Yayınlayın:** AI Studio içindeki **Publish (Yayınla)** butonuyla uygulamayı tek tıkla Cloud Run üzerinde canlıya alın (alternatif olarak bu depoyu `render.yaml` ile Render.com üzerinde yayınlayabilirsiniz).
2. **Kalıcı HTTPS Adresini Alın:** Yayınlanan sunucunun kalıcı HTTPS adresini kopyalayın (ör. `https://cadde-gsm-xxxx.run.app`).
3. **Telefonları Bağlayın:**
   - **APK içinden:** Giriş ekranındaki veya Ortak Havuz üstündeki **Sunucu Bağla** butonuna dokunun, HTTPS adresini yapıştırıp **Test Et ve Bağlan** deyin.
   - **Otomatik gömülü APK:** GitHub deponuzda **Settings → Secrets and variables → Actions → Variables** bölümüne `GATEWAY_URL` olarak aynı HTTPS adresini ekleyin; sonraki tüm APK derlemeleri bu sunucuya otomatik bağlı olarak üretilir.

## Android APK İndirme (Otomatik GitHub Actions)

Bu depo GitHub'a gönderildiğinde **GitHub Actions** otomatik olarak Android APK derlemesini başlatır (yaklaşık 2–3 dakika sürer):

1. GitHub deponuzda üst menüden **Actions** sekmesine girin ve **Build Cadde GSM Android APK** iş akışına tıklayın.
2. Yeşil tik (başarılı) olduktan sonra en alttaki **Artifacts** bölümünden **`CaddeGSM-Android-APK`** dosyasına tıklayıp indirin (veya sağ menüdeki **Releases** bölümünden doğrudan **`CaddeGSM-Android.apk`** dosyasını indirin).
3. İndirdiğiniz `CaddeGSM-Android.apk` dosyasını Android telefonunuza kurun.
