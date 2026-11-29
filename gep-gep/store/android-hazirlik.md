# Gep Gep — Google Play'e çıkış listesi

Bu liste, arkadaşın Google Play geliştirici hesabını açtıktan sonra yapılacakları sırayla anlatır.
Teknik adımların hepsini Claude yapar; arkadaşın yapması gerekenler **(SEN)** diye işaretli.

## Şu an hazır olanlar
- Uygulama adresi: https://okuzey3-cmyk.github.io/gep-gep/
- Uygulama bilgileri (ad, açıklama, renkler, dikey ekran): hazır
- Simgeler: 192, 512 ve Android'in yuvarlak/kare kesimine uygun 512 sürümü hazır
- Çevrimdışı çalışma (service worker): hazır
- Gizlilik sayfası: https://okuzey3-cmyk.github.io/gep-gep/gizlilik.html
- İletişim e-postası: oyunlaricin1905t@gmail.com
- Mağaza metinleri (TR/EN), anahtar kelimeler, kategori, yaş: `store/magaza-metinleri.md`
- Mağaza simgesi 1024×1024: `store/icon-1024.png`

## 1. Hesap (SEN)
1. play.google.com/console adresinden geliştirici hesabı aç (tek seferlik 25 dolar).
2. Kimlik doğrulamasını tamamla (Google kimlik ve adres belgesi istiyor, birkaç gün sürebilir).
3. Kişisel hesap açılırsa: Google, yayından önce en az 12 kişinin 14 gün boyunca kapalı testte uygulamayı denemesini istiyor. Test kişileri 14 gün boyunca kesintisiz katılımda kalmalı; biri ayrılırsa süre baştan başlayabilir. Bu yüzden 12 değil 15–20 kişinin Gmail adresini şimdiden topla.

## 2. Paket (Claude)
1. PWABuilder ile Android paketi (.aab) üretilir.
   - Paket adı önerisi: `io.github.okuzey3cmyk.gepgep` (sonradan değiştirilemez)
   - Uygulama adı: Gep Gep
2. İmzalama anahtarı üretilir. **Bu dosya ve şifresi kaybolursa uygulama bir daha güncellenemez.** İki ayrı yerde saklanacak (SEN + Claude'un verdiği dosya).
3. Anahtarın parmak izi, sitenin `/.well-known/assetlinks.json` dosyasına eklenir.
   - Dikkat: bu dosyada Filmoda'nın kaydı da var. Gep Gep **yanına eklenecek**, Filmoda silinmeyecek.
   - Bu adım yapılmazsa uygulama açılınca üstte adres çubuğu görünür.

## 3. Mağaza sayfası (SEN onaylar, Claude doldurur)
- Kısa ve uzun açıklama, simge, öne çıkan görsel (1024×500)
- Ekran görüntüleri: en az 2, ideal 6–8 (telefondan çekilecek: Gezi listesi, harita, durak anlatımı, Gökyüzü)
- Kategori: Seyahat ve Yerel
- İçerik derecelendirme anketi
- Veri güvenliği formu: taslak cevaplar `magaza-metinleri.md` içinde (konum, fotoğraf, yurt dışı servisler)
- Gizlilik politikası adresi (yukarıda)

## 4. Yayından önce şart olanlar
- [ ] **Kamera kararı:** Ücretsiz Gemini ile mağazaya çıkılmaz (fotoğraflar Google'ın gelişimine kullanılabiliyor, kota çok düşük). Ya ücretli hesap + aylık harcama sınırı, ya da kamera kapalı çıkış.
- [ ] Fatih/Zeytinburnu yazılarının ve durak konumlarının yerinde son kontrolü
- [ ] Avukat/mali müşavire gizlilik metni ve gelir modeli kontrolü
- [ ] Kapalı test (kişisel hesapsa 12 kişi × 14 gün)

## 5. Sonra
- Her güncellemede sadece site güncellenir, çoğu değişiklik için mağazaya yeni paket yüklemek gerekmez.
- App Store (iPhone) ayrı iş: Apple geliştirici hesabı yıllık 99 dolar ve paketleme için bir Mac gerekir.
