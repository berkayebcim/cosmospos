# Faz 7 — İlerleme Raporu

**Kapsam:** Mutfak ekranı (KDS), istasyon fişleri, istasyon yönetimi, mutfağa göre sipariş durumu · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

| Kontrol         | Komut                               | Sonuç                                                                  |
| --------------- | ----------------------------------- | ---------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`               | ✅                                                                     |
| Format          | `npm run format:check`              | ✅                                                                     |
| Lint            | `npm run lint` (`--max-warnings=0`) | ✅ 0 sorun                                                             |
| TypeScript      | `npm run typecheck`                 | ✅                                                                     |
| Migration       | Şema değişikliği yok                | ✅ Faz 1'deki `kitchen_*` ve `service_deliveries` tabloları kullanıldı |
| Testler         | `npm test`                          | ✅ 187/187 (shared 18, validation 11, api 138, web 20)                 |
| Build           | `npm run build`                     | ✅ yeni rota: `/app/kitchen`                                           |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                | ✅                                                                     |

**Canlı kontrol edilen akış (gerçek veritabanı):** QR menüden 2 Cheeseburger ("Az pişmiş" notuyla), 2 Limonata ve 1 Tiramisu siparişi → mutfak ekranında "Onay bekleyen QR siparişleri" kutusunda göründü → "Onayla" → Sıcak Mutfak, Bar / İçecek ve Tatlı için üç ayrı fiş açıldı (not sarı kutuda, alerjenler Türkçe adlarıyla) → Sıcak fişte "Başla" ("Hazırlanıyor") → "Hazır" → Limonata'ya dokunarak tek ürün hazır → Tatlı "Hazır" → "Son 30 dakikada hazırlananlar (3)" → müşterinin "Siparişlerim" ekranında durum "Hazır". İstasyon çekmecesinde Tatlı istasyonunun gecikme eşiği değiştirildi ve kaydedildi.

> Test için demo şubenin saatleri geçici olarak açıldı ve test sonrası eski haline getirildi.

## Tamamlanan işler

- **Yönlendirme:** sipariş onaylandığında (QR onayı veya personel siparişinin otomatik onayı) kalemler istasyon türüne göre aynı türdeki ilk aktif istasyona, karşılığı olmayan tür (ör. "diğer") ilk aktif istasyona gider; her istasyon için bir fiş açılır. Şubede hiç istasyon yoksa dört varsayılan istasyon (Sıcak, Soğuk, Bar / İçecek, Tatlı) otomatik açılır. Tüm istasyonlar pasifse sipariş kaybolmaz, yine bir istasyona düşer.
- **Fiş akışı:** "Başla" (kalemler hazırlanıyor), ürün bazında veya toplu "Hazır". Eşzamanlı dokunuşlar satır kilidiyle sıralanır; ikinci "Başla" veya zaten hazır ürün 409.
- **Sipariş durumu mutfaktan türetilir:** onaylandı → hazırlanıyor → kısmen hazır → hazır; atlanan ara adımlar da geçmişe yazılır (zaman çizelgesi eksiksiz). Kalem bazında "hazır" geçişleri de geçmişte tutulur. Hazır olan her kalem için garson teslim kaydı (`service_deliveries`) açılır; masa durumu "servis bekliyor" olur.
- **İptal/ret:** açık fişler ve bitmemiş fiş kalemleri iptal edilir; mutfak ekranından düşer.
- **Mutfak ekranı:** istasyon sekmeleri (cihaz başına hatırlanır), sipariş verildiğinden beri geçen süre (saniyelik), istasyonun eşiğinde sarı, iki katında kırmızı kart; ekstra (yeşil), çıkarılan malzeme (kırmızı), not, alerjen; onay bekleyen QR siparişlerini onaylama ve gerekçeyle reddetme; yeni fişte sesli uyarı (cihazda açılıp kapatılır, istasyon ayarına uyar); tam ekran; büyük yazı; son 30 dakikada hazırlananlar. 5 saniyede bir yenilenir.
- **İstasyon yönetimi** (`branch.manage`): ad, tür, gecikme eşiği, ses, aktiflik; son aktif istasyon pasifleştirilemez; her değişiklik denetim kaydına yazılır.

## Alınan profesyonel kararlar

| Karar                                         | Gerekçe                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Süre, siparişin verildiği andan ölçülür       | Müşterinin beklediği süre budur; mutfak onayı gecikse bile kart doğru aciliyeti gösterir                |
| Ses dosyası yerine Web Audio ile kısa uyarı   | Ek dosya ve lisans gerekmez; tarayıcılar ses için kullanıcı etkileşimi istediğinden ses düğmeyle açılır |
| Mutfak kalem bazında hazır işaretleyebilir    | Aynı fişte erken çıkan ürün (ör. içecek) bekletilmeden servise gidebilir                                |
| Durum geriye alınmaz ("hazır"ı geri alma yok) | Hazır kaydı garson teslim listesini açar; geri alma, garson ekranıyla birlikte (Faz 8) tasarlanmalı     |

## Bilinen sınırlamalar

- "Hazır"ı geri alma Faz 8'de, garson teslim akışıyla birlikte ele alınacak.
- Fiş yazıcısı (termal yazıcı) entegrasyonu: **entegrasyon bekliyor** (donanım ve sürücü seçimi işletmeye bağlı).
- Anlık bildirim (WebSocket) Faz 11'de; şu an 5 saniyelik yenileme.
