# Faz 5 — İlerleme Raporu

**Kapsam:** Bölümler, masa planı, masa başına QR kod (oluşturma, yenileme, PNG, yazdırılabilir PDF), herkese açık mobil QR menüsü · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

Hepsi bu makinede, gerçek PostgreSQL 18'e karşı çalıştırıldı.

| Kontrol         | Komut                               | Sonuç                                                                            |
| --------------- | ----------------------------------- | -------------------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`               | ✅                                                                               |
| Format          | `npm run format:check`              | ✅                                                                               |
| Lint            | `npm run lint` (`--max-warnings=0`) | ✅ 0 sorun                                                                       |
| TypeScript      | `npm run typecheck`                 | ✅                                                                               |
| Migration       | Şema değişikliği yok                | ✅ Faz 1'de kurulan tablolar ve kısıtlar kullanıldı                              |
| Testler         | `npm test`                          | ✅ 175/175 (shared 18, validation 11, api birim 24, api entegrasyon 102, web 20) |
| Build           | `npm run build`                     | ✅ yeni rotalar: `/app/tables`, `/app/qr`, `/q/[token]`                          |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                | ✅                                                                               |

**Canlı kontrol edilen akışlar:** müdür hesabıyla masa planı (demo verisi: Salon/Bahçe, 8 masa), masa çekmecesi ve QR bağlantısı, QR Yönetimi listesi; masa QR bağlantısı mobil görünümde (375 px) açıldı: kategori çipleri, arama, ürün detayı (alerjen, içindekiler, besin değerleri), "şu an kapalı" rozeti; geçersiz kodla açılan sayfa "QR kod geçersiz" gösterdi. PDF kartları örnek veriyle üretilip görüntülendi (Ç, Ş, Ğ, İ, ı doğru basılıyor).

## Tamamlanan işler

- **Bölümler:** salon, bahçe, teras gibi alanlar; şube içinde benzersiz ad; silinince masaları bölümsüz kalır.
- **Masalar:** numara (şube içinde benzersiz), ad, kişi sayısı, bölüm, şekil (kare/yuvarlak/dikdörtgen), plandaki boyut, aktiflik. Plan 24×16'lık ızgaradır; masa ızgara dışına taşamaz, aynı bölümde üst üste gelemez (sunucu da kontrol eder).
- **Yerleşim düzenleme:** masalar fareyle/dokunarak sürüklenir veya seçilip ok tuşlarıyla taşınır; değişiklikler tek seferde kaydedilir ya da iptal edilir.
- **Silme:** sipariş/oturum geçmişi olan masa silinmez, pasife alınır ve QR'ı iptal edilir; açık oturumlu masa silinemez/pasife alınamaz.
- **QR:** her yeni masa otomatik kod alır; yenileme eskisini anında geçersiz kılar; 768 px PNG; A4'e 6 kart (restoran, şube · bölüm, QR, masa etiketi, kısa yönerge), Geist yazı tipiyle Türkçe karakter desteği.
- **Misafir menüsü (`/q/[token]`):** girişsiz; restoran ve şube adı, masa, açık/kapalı (şubenin kendi saat diliminde, gece yarısını geçen vardiyalar dahil), yapışkan arama ve kategori çipleri (kaydırmayla senkron), ürün kartları (şube fiyatı, tükendi / son birkaç porsiyon), alttan açılan ürün detayı (varyantlar, ekstralar, içindekiler, 14 alerjen "içerir/iz", besin değerleri). Gizli kategoriler, şubede satışa kapalı ve silinmiş ürünler gösterilmez.
- **Denetim kaydı:** bölüm ekle/düzenle/sil, masa ekle/düzenle/sil/pasife al, yerleşim kaydı, QR yenileme.

## Alınan profesyonel kararlar

| Karar                                           | Gerekçe                                                                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Sepet ve "Sipariş ver" Faz 6'ya bırakıldı       | Sipariş API'si olmadan çalışmayan buton koymamak (kural: göstermelik buton yok). Faz 6'da sipariş durum makinesiyle birlikte gelir |
| Plan sabit ızgara (24×16), serbest piksel değil | Farklı ekran boyutlarında aynı görünür, çakışma kontrolü basit ve sunucuda doğrulanabilir; dokunmatikte hassas yerleşim kolay      |
| Geçersiz/iptal/pasif kod için aynı 404          | Geçerli kodların keşfedilmesine yardımcı olacak bir ayrım sızdırılmaz                                                              |
| Belirteç 144 bit, kimlik içermez                | Tahmin edilemez; masa veya kiracı kimliğini dışarı vermez                                                                          |
| PDF'te ₺ yerine "TL"                            | Kullanılan yazı tipinde ₺ glifi yok; PDF'te para birimi şu an yazılmıyor, ileride fiyat basılırsa "TL" kullanılacak                |
| Masa durumu elle değiştirilemez                 | Durum sipariş/hesap akışından türetilecek (Faz 6–9); elle değiştirmek gerçek durumla çelişir                                       |

## Bilinen sınırlamalar

- Masa birleştirme/bölme/taşıma ve masa oturumu işlemleri Faz 6'da (siparişle birlikte).
- Misafir menüsünde sepet ve sipariş gönderme Faz 6'da.
- Restoran logosu (white-label markalama) Faz 12'de; şimdilik restoran adı gösterilir.
- Docker compose ve CI yerelde çalıştırılamadı.
