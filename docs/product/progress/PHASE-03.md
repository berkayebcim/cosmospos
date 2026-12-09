# Faz 3 — İlerleme Raporu

**Kapsam:** Tasarım sistemi, logo sistemi, platform ve restoran panel kabukları, yönetim ekranları, personel/vardiya/müşteri API'leri, kontrollü destek erişimi (OI-27) · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

Hepsi bu makinede, gerçek PostgreSQL 18'e karşı çalıştırıldı.

| Kontrol                  | Komut                                 | Sonuç                                                                            |
| ------------------------ | ------------------------------------- | -------------------------------------------------------------------------------- |
| Marka taraması           | `npm run brand:check`                 | ✅ eski geçici marka adı hiçbir izlenen dosyada yok (CI adımı olarak da eklendi) |
| Format                   | `npm run format:check`                | ✅                                                                               |
| Lint                     | `npm run lint` (`--max-warnings=0`)   | ✅ 0 sorun                                                                       |
| TypeScript               | `npm run typecheck`                   | ✅                                                                               |
| Migration                | `prisma migrate deploy` (8 migration) | ✅                                                                               |
| Migration ↔ şema sapması | `prisma migrate diff --exit-code`     | ✅ fark yok                                                                      |
| Testler                  | `npm test`                            | ✅ 137/137 (shared 18, validation 11, api birim 13, api entegrasyon 77, web 18)  |
| Build                    | `npm run build`                       | ✅ 25 rota (restoran paneli 10, platform paneli 4 + detay, kimlik ekranları)     |
| Canlı uçtan uca          | Tarayıcıda (aşağıda)                  | ✅                                                                               |

**Canlı kontrol edilen akışlar:** şube düzenleme ve çalışma saatleri (çakışan aralığın reddi ve gün bazlı hata mesajı dahil), işletme ayarları, denetim kayıtları ve ayrıntı penceresi; platform yöneticisi davet → parola → zorunlu 2FA kurulumu → platform paneli; platform tarafından destek erişimi talebi → kiracı bildirimi → kiracı yöneticisinin süreyi 4 saatten 1 saate kısaltarak onaylaması → salt okunur özet (her görüntüleme kiracının denetim kaydında) → platform tarafından sonlandırma. Koyu/açık tema ve 375 px mobil genişlik.

Docker compose ve GitHub Actions bu makinede çalıştırılamadı (Docker/WSL yok). CI'ya tam yığın duman testi eklendi (`docker compose --profile app up --build` → sağlık, veritabanı, 401, web sayfaları); depo GitHub'a gönderildiğinde ilk kez koşacak.

## Tamamlanan işler

- **Marka:** logo sistemi (O sembolü + eğik yörünge + uydu; yatay/dikey; açık/koyu; uygulama ikonu; favicon; Apple ikonu; web manifest) tek kaynaktan üretilir (`npm run brand:assets`); "Powered by Galaxy's Code" imzası; `npm run brand:check` ve CI adımı.
- **Tasarım sistemi (`apps/web/src/components/ui`):** Button, IconButton, Badge, StatusPill, Alert, FormField, Input, Textarea, Select, Checkbox, Switch, PageHeader (konum yolu), StatCard, Skeleton, EmptyState, ErrorState, ForbiddenState, DescriptionList, Avatar, Modal, Drawer, ConfirmDialog, DropdownMenu, Toast, DataTable (mobilde kart düzeni, yatay kaydırma yok), Pagination, SearchInput, FilterBar, NavTabs, Segmented, BarChart (ekran okuyucu tablosuyla), UsageMeter, OneTimeLink. Native `<dialog>` ile odak yönetimi, `prefers-reduced-motion`, görünür odak halkaları.
- **Kabuklar:** restoran paneli (21 hedefli menü; yalnızca hazır ve yetkili ekranlar görünür), platform paneli, şube seçici, bildirim zili, kullanıcı menüsü, tema düğmesi, mobil çekmece menü, "içeriğe geç" bağlantısı.
- **Restoran ekranları (gerçek veriyle):** genel bakış, personel kartları, panel hesapları (davet, roller, bağlantı yenileme), vardiyalar (şube saat diliminde haftalık plan, giriş/çıkış), müşteriler (KVKK izinleri, anonimleştirme), şubeler (adres, vergi, bölge, çalışma saatleri, operasyon ayarları), ayarlar (işletme, roller ve yetkiler, destek erişimi, denetim kayıtları).
- **Platform ekranları:** genel bakış (metrikler, 12 aylık yeni restoran grafiği), restoranlar (arama, durum filtresi, oluşturma + tek kullanımlık sahip daveti), restoran detayı (düzenleme, askıya alma/yeniden etkinleştirme, sahip daveti yenileme, destek erişimi), destek erişimi, denetim kayıtları.
- **API:** personel kartları, vardiyalar (çakışma kontrolü advisory lock ile), müşteriler, bildirimler, işletme profili, platform metrikleri/detay/denetim, destek erişimi.
- **OI-27 kontrollü destek erişimi:** platform yöneticisi kiracı verisini yalnızca kiracının onayladığı, 1–72 saatlik, salt okunur bir izinle görebilir; kiracı süreyi kısaltabilir, istediği an geri alabilir; her görüntüleme kiracının denetim kaydına yazılır; kiracı yöneticilerine bildirim gider.
- **Veritabanı:** `support_access_grants` (CHECK: süre 1–72, onaylıysa bitiş zorunlu; kiracı başına tek bekleyen talep) ve `tenants` tablosuna RLS.

## Alınan profesyonel kararlar

| Karar                                                            | Gerekçe                                                                                                                                                            |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bileşenler `packages/ui` yerine `apps/web/src/components/ui`'de  | Tek tüketici web uygulaması; React bileşenlerini ayrı pakete derlemek build zinciri ekler, fayda getirmez. `packages/ui` tasarım token'larını tutmaya devam ediyor |
| Menüde yalnızca hazır ekranlar (OI-38)                           | "İşlevsiz ekran yok" kuralı: 21 hedefin 6'sı bu fazda gerçek veriyle hazır, kalanı kendi fazında açılır; ölü bağlantı yok                                          |
| Ayrı bileşen kataloğu sayfası yapılmadı                          | Her bileşen gerçek bir ekranda kullanılıyor ve canlı kontrol edildi; yalnızca gösterim amaçlı bir sayfa "göstermelik ekran" kuralıyla çelişirdi                    |
| KDS, POS ve QR menü kabukları kendi fazlarına                    | Arkasında sipariş/adisyon verisi olmayan kabuk işlevsiz kalırdı (Faz 5, 7, 9)                                                                                      |
| Host bazlı yönlendirme ertelendi                                 | Alan adları (panel, QR menü) henüz belirlenmedi; tahmin yapılmadı (OI-05)                                                                                          |
| Platform yöneticisi kiracı verisini yalnızca onaylı izinle görür | Varsayılan erişim yok; izin süreli, kiracı kontrolünde ve denetlenebilir                                                                                           |
| Müşteri silme = anonimleştirme                                   | Sipariş geçmişindeki finansal kayıtlar silinemez; kişisel veri temizlenir                                                                                          |

## Canlı testte bulunan ve düzeltilen hatalar

- Aynı gündeki çakışan çalışma saatleri kabul ediliyordu → doğrulama şemasına çakışma kontrolü ve testleri eklendi; hata ilgili günün adıyla formda gösteriliyor.
- Şube kartında gün kısaltmaları çakışıyordu (Pazartesi/Pazar, Cuma/Cumartesi) → Pzt/Sal/Çar/Per/Cum/Cmt/Paz.
- Sekme çubuğunda gereksiz dikey kaydırma çubuğu → taşma düzeltildi.
- İşletme formu dar sütunda sıkışıyordu → düzen sadeleştirildi.
- Onaylanan destek erişiminde süre "istendi" diye gösteriliyordu → "saatlik erişim".
- Yönetim komutuyla üretilen bağlantıların denetim kaydı etiketsizdi → Türkçe etiket eklendi.

## Bilinen sınırlamalar

- E-posta sağlayıcısı (OI-04) olmadığından davet bağlantıları yöneticiye tek seferlik gösterilir.
- Abonelik/faturalandırma ekranı Faz 12'de; paket ve kullanım şimdilik ayarlar sayfasında salt okunur.
- Docker compose ve CI yerelde çalıştırılamadı; depo GitHub'a gönderildiğinde koşacak.

## Sıradaki: Faz 4

Menü, kategori ve ürün yönetimi (görsel yükleme, alerjen ve besin bilgisi, varyant/ek seçenekler).
