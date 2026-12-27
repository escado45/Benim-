# Cadde GSM Android Servis · Turgutlu

Cadde GSM Turgutlu için geliştirilmiş tam yetkili **Yönetici Cihaz Kimlik & Güvenlik Merkezi** destekli Teknik Servis, Aksesuar (Görsel AI & QR), Cihazlar, Veresiye ve Kasa uygulaması.

## Otomatik APK Cihaz Kimlik Takibi & Uzaktan Güvenlik Sunucusu

Bu APK'yı kuran herhangi bir telefon internete bağlandığı anda **Yönetici Cihaz & Güvenlik Merkezi** ekranına kimlik kartı olarak otomatik düşer. Yönetici tek tıkla **Kısıtla (Salt Okunur / Modül Kısıtı)**, **Sistemden At**, **Kalıcı Banla** ve **APK Sil / Uzaktan İmha Et** komutlarını uygulayabilir.

1. **Canlı Sunucuyu Yayınlayın:** AI Studio içindeki **Publish (Yayınla)** butonuyla sunucuyu tek tıkla canlıya alın (alternatif olarak `render.yaml` ile Render.com üzerinde barındırabilirsiniz).
2. **Kalıcı HTTPS Adresini Alın:** Yayınlanan sunucunun kalıcı HTTPS adresini kopyalayın (ör. `https://cadde-gsm-xxxx.run.app`).
3. **Telefonları Otomatik Bağlayın:**
   - **Otomatik gömülü APK (Önerilen):** GitHub deponuzda **Settings → Secrets and variables → Actions → Variables** bölümüne `GATEWAY_URL` olarak aynı HTTPS adresini ekleyin; derlenen tüm APK'lar açıldığı anda bu sunucuya otomatik bağlanıp yönetici hesabınıza düşer.
   - **APK içinden:** Giriş ekranındaki **Sunucu Bağla** kutusuna adresi yapıştırıp **Test Et ve Bağlan** deyin.

## Android APK İndirme (Otomatik GitHub Actions)

1. GitHub deponuzda **Actions** sekmesine girin ve **Build Cadde GSM Android APK** iş akışını çalıştırın.
2. Derleme tamamlandığında **Artifacts** bölümünden **`CaddeGSM-Android-APK`** dosyasını indirin ve telefonunuza kurun.
