# CosmosPos — Gereksinim Analizi ve İzlenebilirlik

> Kaynak: ana ürün prompt'u (bölüm 01–28). Kapsam **küçültülmemiştir**; her gereksinim bir kimlik, sahip faz ve durumla izlenir.
> Durum: ✅ yapıldı ve test edildi · 🟡 kısmen (veri modeli veya API hazır; eksik kısım durum notunda) · ⬜ başlanmadı · ❓ karar bekliyor (bkz. [OPEN_ISSUES.md](OPEN_ISSUES.md))
> Tarih: 2026-12-09 · Faz 2 sonrası

## Özet

> Not (2026-12-12): Bu tablo planlama aşamasında oluşturuldu; faz ilerleme raporları (`progress/PHASE-*.md`) daha günceldir. Online ödeme bölümü güncellendi.

| Bölüm                                                         | Gereksinim |     ✅ |     🟡 |     ⬜ |    ❓ |
| ------------------------------------------------------------- | ---------: | -----: | -----: | -----: | ----: |
| 01 Marka kimliği                                              |          9 |      2 |      1 |      5 |     1 |
| 02 Tasarım sistemi                                            |         14 |      4 |      0 |     10 |     0 |
| 03 Teknoloji mimarisi                                         |         10 |      5 |      2 |      3 |     0 |
| 04 Uygulama alanları                                          |          8 |      0 |      0 |      7 |     1 |
| 05 SaaS platform paneli                                       |         12 |      1 |      9 |      1 |     1 |
| 06 Restoran yönetim paneli                                    |          4 |      0 |      0 |      4 |     0 |
| 07 Şube yönetimi                                              |          4 |      1 |      2 |      1 |     0 |
| 08 Masa ve QR                                                 |          9 |      1 |      4 |      4 |     0 |
| 09 QR menü ve müşteri arayüzü                                 |          9 |      0 |      3 |      5 |     1 |
| 10 Menü ve ürün yönetimi                                      |          8 |      1 |      5 |      2 |     0 |
| 11 Mutfak (KDS)                                               |          7 |      0 |      5 |      2 |     0 |
| 12 Garson                                                     |          5 |      0 |      2 |      3 |     0 |
| 13 Kasa ve POS                                                |         10 |      2 |      6 |      2 |     0 |
| 14 Online ödeme                                               |          8 |      8 |      0 |      0 |     0 |
| 15 Sipariş ve adisyon                                         |          7 |      1 |      5 |      1 |     0 |
| 16 Stok ve reçete                                             |          5 |      1 |      3 |      1 |     0 |
| 17 Personel ve yetki                                          |          5 |      3 |      2 |      0 |     0 |
| 18 Raporlar                                                   |          4 |      0 |      0 |      4 |     0 |
| 19 Bildirimler                                                |          3 |      0 |      1 |      2 |     0 |
| 20 Veritabanı                                                 |          7 |      7 |      0 |      0 |     0 |
| 21 Güvenlik                                                   |          0 |      0 |      0 |      0 |     0 |
| 22 Landing page                                               |          4 |      0 |      0 |      3 |     1 |
| 23 Demo verileri                                              |          5 |      5 |      0 |      0 |     0 |
| 24–28 Test, faz planı, dokümantasyon, kabul, çalışma talimatı |          0 |      0 |      0 |      0 |     0 |
| **Toplam**                                                    |    **157** | **36** | **52** | **63** | **6** |

Bölüm 21 (güvenlik) ayrıntısı SECURITY.md durum tablosundadır; 24–28 süreç gereksinimleridir.

## 01 — Marka kimliği

| ID    | Gereksinim                                                                          | Faz   | Durum                                                                             |
| ----- | ----------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------- |
| BR-01 | CosmosPos ana marka, Galaxy's Code geliştirici marka; tutarlı kullanım              | 1→14  | ✅ `packages/shared/src/brand.ts` tek kaynak                                      |
| BR-02 | Login/tanıtımda "A product by Galaxy's Code"                                        | 2, 13 | 🟡 giriş/davet ekranlarında ✅ (Faz 2); tanıtım sitesi Faz 13                     |
| BR-03 | Panel footer'ında "Powered by Galaxy's Code"                                        | 3     | ⬜                                                                                |
| BR-04 | QR menüde restoran markası önde, CosmosPos imzası küçük                             | 5     | ⬜                                                                                |
| BR-05 | White-label: imza paket özelliğine göre gizlenebilir                                | 5, 12 | ❓ OI-21 (özel domain kapsamı) — `feature.white_label` + `tenants.branding` hazır |
| BR-06 | Logo sistemi: ana, O sembolü, yatay, dikey, açık/koyu, favicon, uygulama ikonu, SVG | 3     | ⬜                                                                                |
| BR-07 | Logo özgün, yörünge/bağlantı temalı, küçük boyutta okunur                           | 3     | ⬜                                                                                |
| BR-08 | Eski geçici marka adları (önceki ürün ve firma adları) hiçbir yerde yok             | 1→    | ✅ CI'da kontrol eklenmeli (bkz. Faz 3 görevleri)                                 |
| BR-09 | Marka imzası tüm sayfalarda tutarlı                                                 | 3     | ⬜                                                                                |

## 02 — Tasarım sistemi

| ID    | Gereksinim                                                                                                                                             | Faz  | Durum                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | -------------------------------------------------------------------- |
| DS-01 | Renk paleti CSS değişkenleri / merkezi tema                                                                                                            | 1    | ✅ `packages/ui/src/tokens.css`                                      |
| DS-02 | Inter fontu                                                                                                                                            | 1    | ✅ `next/font`                                                       |
| DS-03 | Light/dark altyapısı                                                                                                                                   | 1    | ✅ `prefers-color-scheme` + `data-theme`                             |
| DS-04 | 8px spacing, 12–16px radius, ince border, hafif gölge                                                                                                  | 3    | ⬜ token var, bileşenlere uygulanmadı                                |
| DS-05 | shadcn/ui bileşen kütüphanesi, Lucide ikonlar                                                                                                          | 3    | ⬜                                                                   |
| DS-06 | Temayı izleyen sidebar (beyaz / koyu), turuncu aktif öğe                                                                                               | 3    | ⬜                                                                   |
| DS-07 | KDS ve kasa için yüksek kontrastlı operasyon teması                                                                                                    | 7, 9 | ⬜                                                                   |
| DS-08 | QR menü: restoran markasını destekleyen, mobil öncelikli, görsel ağırlıklı                                                                             | 5    | ⬜                                                                   |
| DS-09 | Responsive (mobil, tablet, masaüstü)                                                                                                                   | 3→   | ⬜                                                                   |
| DS-10 | WCAG 2.2 AA                                                                                                                                            | 3→   | ⬜                                                                   |
| DS-11 | Motion: sayfa geçişi, modal/drawer, basma geri bildirimi, hover, grafik yükleme, yeni sipariş vurgusu, toast, sepete ekleme, skeleton, durum geçişleri | 3→   | ⬜                                                                   |
| DS-12 | `prefers-reduced-motion`                                                                                                                               | 1    | ✅ global CSS kuralı; Motion bileşenleri Faz 3'te `useReducedMotion` |
| DS-13 | Gereksiz gradient yok, tek tasarım dili                                                                                                                | 3    | ⬜                                                                   |
| DS-14 | Animasyonlar kısa ve dikkat dağıtmayan                                                                                                                 | 3    | ⬜ token: 150/220/350 ms                                             |

## 03 — Teknoloji mimarisi

| ID    | Gereksinim                                                   | Faz   | Durum                                                                            |
| ----- | ------------------------------------------------------------ | ----- | -------------------------------------------------------------------------------- |
| TA-01 | Next.js, React, TypeScript, Tailwind                         | 1     | ✅                                                                               |
| TA-02 | shadcn/ui, Lucide, Motion, RHF, Zod, TanStack Query, Zustand | 3     | ⬜ Zod ✅, diğerleri Faz 3                                                       |
| TA-03 | NestJS, REST, Swagger                                        | 1     | ✅                                                                               |
| TA-04 | WebSocket / Socket.IO                                        | 6, 11 | ⬜                                                                               |
| TA-05 | PostgreSQL, Prisma, migration, transaction                   | 1     | ✅                                                                               |
| TA-06 | Redis, background job                                        | 2, 11 | 🟡 Redis rate limit ✅ (Faz 2, bellek içi geliştirme yedeği); job kuyruğu Faz 11 |
| TA-07 | S3 uyumlu depolama                                           | 4     | 🟡 compose'da S3Mock                                                             |
| TA-08 | Docker, Compose, GitHub Actions                              | 1     | ✅ (Docker yerelde çalıştırılamadı)                                              |
| TA-09 | Sentry, otomatik yedek                                       | 14    | ⬜                                                                               |
| TA-10 | Modüler monolit, belirtilen monorepo yapısı                  | 1     | ✅                                                                               |

## 04 — Uygulama alanları

| ID    | Gereksinim                                                                 | Faz   | Durum                                 |
| ----- | -------------------------------------------------------------------------- | ----- | ------------------------------------- |
| AP-01 | Tanıtım sitesi                                                             | 13    | ⬜                                    |
| AP-02 | Platform yönetim paneli                                                    | 3, 12 | ⬜                                    |
| AP-03 | Restoran yönetim paneli                                                    | 3→11  | ⬜                                    |
| AP-04 | Mutfak ekranı                                                              | 7     | ⬜                                    |
| AP-05 | Garson ekranı                                                              | 8     | ⬜                                    |
| AP-06 | Kasa/POS ekranı                                                            | 9     | ⬜                                    |
| AP-07 | Müşteri QR menüsü                                                          | 5     | ⬜                                    |
| AP-08 | Yapılandırılabilir domainler ve `menu/{restaurant}/{branch}/{table-token}` | 3, 5  | ❓ OI-22 (slug ile token uyuşmazlığı) |

## 05 — SaaS platform paneli

| ID    | Gereksinim                                                            | Faz    | Durum                                                                                                   |
| ----- | --------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| PA-01 | Dashboard: toplam/aktif/deneme/pasif restoran, şube, kullanıcı        | 3      | 🟡 tablolar hazır                                                                                       |
| PA-02 | Dashboard: günlük/aylık sipariş                                       | 6      | 🟡                                                                                                      |
| PA-03 | Dashboard: MRR, abonelik geliri, paket dağılımı, yeni müşteri grafiği | 12     | 🟡                                                                                                      |
| PA-04 | En aktif restoranlar, sistem bildirimleri, sistem performansı         | 11, 14 | ⬜                                                                                                      |
| PA-05 | Restoran ekleme, düzenleme, aktif/pasif, askıya alma                  | 3      | 🟡 API ✅ oluştur (deneme + şube + sahip daveti), askıya al / yeniden etkinleştir (testli); ekran Faz 3 |
| PA-06 | Abonelik değiştirme                                                   | 12     | 🟡                                                                                                      |
| PA-07 | Restoran şube/kullanıcı/kullanım istatistiklerini görme               | 3      | 🟡 API: kiracı listesinde şube/kullanıcı sayıları; ekran Faz 3                                          |
| PA-08 | Kontrollü destek erişimi                                              | 3      | ❓ OI-27                                                                                                |
| PA-09 | Starter/Pro/Enterprise paketleri                                      | 1      | ✅ seed                                                                                                 |
| PA-10 | Paket özellikleri ve limitleri panelden değişebilir, koda sabit değil | 12     | 🟡 `plan_features` (test: limitler veri)                                                                |
| PA-11 | Abonelik durumları, ödeme geçmişi, deneme süresi, yenileme            | 12     | 🟡                                                                                                      |
| PA-12 | Kiracı bazında özellik override                                       | 12     | 🟡 `subscriptions.feature_overrides`                                                                    |

## 06 — Restoran yönetim paneli

| ID    | Gereksinim                                                                                                  | Faz   | Durum                                              |
| ----- | ----------------------------------------------------------------------------------------------------------- | ----- | -------------------------------------------------- |
| RP-01 | 21 öğeli sidebar (Genel Bakış … Ayarlar)                                                                    | 3     | ⬜ bkz. [SCREEN_INVENTORY.md](SCREEN_INVENTORY.md) |
| RP-02 | Dashboard: günlük ciro/sipariş, açık masa, bekleyen/hazırlanan/hazır/servis bekleyen, ort. hazırlama süresi | 6–9   | ⬜                                                 |
| RP-03 | Dashboard: en çok satan, satış grafiği, şube/personel performansı, kritik stok, son işlemler                | 10–11 | ⬜                                                 |
| RP-04 | Dashboard gerçek verilerle                                                                                  | 3→11  | ⬜ widget'lar ilgili backend fazında canlanır      |

## 07 — Şube yönetimi

| ID     | Gereksinim                                                                                      | Faz  | Durum                                                                          |
| ------ | ----------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------ |
| BRN-01 | Şube alanları: ad, adres, telefon, vergi, açılış/kapanış, saat dilimi, para birimi, vergi ayarı | 2    | 🟡 API ✅ oluştur/düzenle/pasifleştir (testli); açılış saatleri ve ekran Faz 3 |
| BRN-02 | Şubeye bağlı masa planı, menü, istasyon, personel, stok                                         | 2→10 | 🟡                                                                             |
| BRN-03 | Şubeler birbirinden izole                                                                       | 2    | ✅ RLS + şube kapsamı guard (testli)                                           |
| BRN-04 | Sahip tüm şubeleri tek panelden yönetir                                                         | 3    | ⬜ şube seçici                                                                 |

## 08 — Masa ve QR

| ID    | Gereksinim                                                                               | Faz | Durum                               |
| ----- | ---------------------------------------------------------------------------------------- | --- | ----------------------------------- |
| TB-01 | Görsel masa planı                                                                        | 5   | 🟡 `pos_x/pos_y/width/height/shape` |
| TB-02 | Masa alanları (numara, ad, kapasite, bölüm, şube, QR, aktiflik, garson, oturum, adisyon) | 5   | 🟡                                  |
| TB-03 | 6 masa durumu                                                                            | 5   | 🟡 `TableStatus` enum               |
| TB-04 | Masa taşıma, birleştirme, bölme                                                          | 6   | 🟡 `table_sessions.merged_into_id`  |
| TB-05 | Güvenli, tahmin edilemez, yenilenebilir QR token                                         | 1   | ✅ 192 bit, tek aktif (test)        |
| TB-06 | QR PNG, PDF, toplu ve tekil yazdırma                                                     | 5   | ⬜                                  |
| TB-07 | QR okununca restoran/şube/masa otomatik tanınır                                          | 5   | ⬜                                  |
| TB-08 | Masa durumunun sipariş akışından türetilmesi                                             | 6   | ⬜                                  |
| TB-09 | QR ile sahte/uzaktan sipariş koruması                                                    | 5   | ⬜ bkz. OI-33                       |

## 09 — QR menü ve müşteri arayüzü

| ID    | Gereksinim                                                                                                                             | Faz     | Durum                             |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------- |
| QR-01 | Uygulama indirmeden kullanım                                                                                                           | 5       | ⬜                                |
| QR-02 | Ekranlar: ana sayfa, kategori, ürün listesi, detay, sepet, onay, ödeme, takip, geçmiş                                                  | 5, 6, 9 | ⬜                                |
| QR-03 | Ürün detayı: fotoğraf, ad, açıklama, fiyat, gramaj, kalori, makrolar, alerjen, içerik, porsiyon, ekstralar, çıkarılabilir malzeme, not | 4, 5    | 🟡 şema hazır                     |
| QR-04 | Bilinmeyen besin değeri 0 gösterilmez                                                                                                  | 1, 5    | 🟡 DB `NULL` (test); arayüz Faz 5 |
| QR-05 | Alerjenler açık metinle                                                                                                                | 5       | 🟡 14 alerjen TR adlarıyla seed   |
| QR-06 | Ürün seçimi / sepete ekleme animasyonu                                                                                                 | 5       | ⬜                                |
| QR-07 | Sepet: ürün, adet, ekstra, not, ara toplam, vergi, toplam                                                                              | 5       | ⬜ hesap yardımcıları ✅          |
| QR-08 | Siparişi masaya gönderme                                                                                                               | 6       | ⬜                                |
| QR-09 | Önce öde / sonra öde ve anonim sipariş geçmişi kapsamı                                                                                 | 6, 9    | ❓ OI-10, OI-11                   |

## 10 — Menü ve ürün yönetimi

| ID    | Gereksinim                                              | Faz | Durum                 |
| ----- | ------------------------------------------------------- | --- | --------------------- |
| MN-01 | Ürün alanları (20 alan, doymuş yağ/şeker/lif/tuz dahil) | 4   | 🟡                    |
| MN-02 | Varyantlar (boyut/porsiyon)                             | 4   | 🟡                    |
| MN-03 | Ekstralar, min/max seçim kuralı                         | 4   | 🟡 CHECK min ≤ max    |
| MN-04 | CSV/Excel içe ve dışa aktarma                           | 4   | ⬜                    |
| MN-05 | Fiyat/açıklama değişikliği geçmiş siparişi etkilemez    | 6   | 🟡 snapshot alanları  |
| MN-06 | Sipariş anında ürün snapshot'ı                          | 6   | 🟡                    |
| MN-07 | Ürün fotoğrafı yükleme                                  | 4   | ⬜                    |
| MN-08 | Şube bazında satış durumu/fiyat                         | 4   | ✅ şema (A-04 kararı) |

## 11 — Mutfak (KDS)

| ID    | Gereksinim                                                                                    | Faz | Durum                               |
| ----- | --------------------------------------------------------------------------------------------- | --- | ----------------------------------- |
| KD-01 | 5 istasyon tipi                                                                               | 1   | 🟡 enum + seed                      |
| KD-02 | Sipariş kartı alanları (no, masa, saat, geçen süre, ürün, adet, ekstra, not, alerjen, garson) | 7   | ⬜                                  |
| KD-03 | 8 bilet durumu                                                                                | 7   | 🟡 enum + geçiş tablosu ✅          |
| KD-04 | Kabul, ret, başlat, ürünü hazırla, siparişi hazırla                                           | 7   | ⬜                                  |
| KD-05 | İstasyona yönlendirme, kısmi hazır                                                            | 7   | 🟡                                  |
| KD-06 | Sesli bildirim seçeneği                                                                       | 7   | 🟡 `kitchen_stations.sound_enabled` |
| KD-07 | Süre aşımı uyarısı                                                                            | 7   | 🟡 `warn_after_minutes`             |

## 12 — Garson

| ID    | Gereksinim                                                                 | Faz | Durum                                          |
| ----- | -------------------------------------------------------------------------- | --- | ---------------------------------------------- |
| WT-01 | Mobil/tablet öncelikli                                                     | 8   | ⬜                                             |
| WT-02 | Masalar, açık siparişler, hazır ürünler, notlar, çağrılar                  | 8   | 🟡                                             |
| WT-03 | Ek sipariş açma                                                            | 8   | ⬜                                             |
| WT-04 | "Mutfaktan teslim alındı" ve "Masaya teslim edildi" ayrı, personel + zaman | 8   | 🟡 `service_deliveries`; durum makinesi testli |
| WT-05 | Garson çağrısı                                                             | 8   | ⬜ `waiter_calls`                              |

## 13 — Kasa ve POS

| ID    | Gereksinim                                               | Faz  | Durum                                      |
| ----- | -------------------------------------------------------- | ---- | ------------------------------------------ |
| PS-01 | Masa planı, açık hesap, adisyon, sipariş geçmişi         | 9    | ⬜                                         |
| PS-02 | Hesap bölme/birleştirme, ürün bazlı, kişi bazlı ödeme    | 9    | 🟡 alt adisyon modeli; `allocate()` ✅     |
| PS-03 | Nakit, kart kaydı, online, çoklu, kısmi ödeme            | 9    | 🟡                                         |
| PS-04 | 1.000 TL = 300 + 400 + 300 → 3 kayıt                     | 1    | ✅ DB testi                                |
| PS-05 | İade (yetkili), iptal, indirim, vergi, bahşiş            | 9    | 🟡                                         |
| PS-06 | Gün sonu                                                 | 9    | 🟡 `day_closures`; ❓ OI-18 iş günü sınırı |
| PS-07 | Finansal hareketler silinmez                             | 1    | ✅ trigger (test)                          |
| PS-08 | Fiziksel POS yoksa otomatik tahsil edilmiş gibi davranma | 9    | 🟡 `card_manual` tanımı                    |
| PS-09 | İade yetkilendirmesi                                     | 2, 9 | 🟡 izin kataloğu testli                    |
| PS-10 | Adisyon/fiş yazdırma                                     | 9    | ⬜ bkz. OI-29                              |

## 14 — Online ödeme

| ID    | Gereksinim                           | Faz | Durum                                      |
| ----- | ------------------------------------ | --- | ------------------------------------------ |
| OP-01 | Provider adapter mimarisi            | 9   | ✅ iyzico, PayTR (`apps/api/src/payments`) |
| OP-02 | 9 adımlı akış, backend toplam        | 9   | ✅ test: payments.int-spec                 |
| OP-03 | Kart/CVV saklama yok                 | 1   | ✅ şemada alan yok                         |
| OP-04 | Webhook imza doğrulama               | 9   | ✅ PayTR hash, iyzico sorgu ile teyit      |
| OP-05 | Idempotency ve tekrar webhook engeli | 1   | ✅ unique kısıtlar (test)                  |
| OP-06 | Başarı tarayıcı dönüşüne bağlı değil | 9   | ✅ sunucu sorgusu + mutabakat              |
| OP-07 | Anahtar yoksa sandbox                | 9   | ✅ sandbox yalnızca demo işletmede         |
| OP-08 | SaaS ve yemek ödemeleri ayrı akış    | 1   | ✅ ayrı tablolar ve hesaplar               |

Canlı ödeme gerçek üye işyeri anahtarıyla denenmedi (PAYMENT_INTEGRATION.md).

## 15 — Sipariş ve adisyon

| ID    | Gereksinim                                            | Faz  | Durum                           |
| ----- | ----------------------------------------------------- | ---- | ------------------------------- |
| OR-01 | 12 sipariş durumu                                     | 1    | ✅ enum + geçiş makinesi (test) |
| OR-02 | 7 ödeme durumu, sipariş durumundan ayrı               | 1    | 🟡 ayrı sütun                   |
| OR-03 | Masada birden çok sipariş, açık oturumda aynı adisyon | 6    | 🟡                              |
| OR-04 | Adisyon bölme/birleştirme                             | 9    | 🟡                              |
| OR-05 | Tüm durum değişiklikleri geçmişe                      | 6    | 🟡 append-only tablo            |
| OR-06 | İstasyon biletlerinden sipariş durumunun türetilmesi  | 6, 7 | ⬜ bkz. OI-08                   |
| OR-07 | Şube bazında sıralı sipariş numarası                  | 6    | 🟡 `branch_sequences`           |

## 16 — Stok ve reçete

| ID    | Gereksinim                                              | Faz | Durum                                 |
| ----- | ------------------------------------------------------- | --- | ------------------------------------- |
| ST-01 | Malzeme, birim, alış fiyatı, miktar, minimum, tedarikçi | 10  | 🟡                                    |
| ST-02 | Giriş, çıkış, fire, sayım, transfer, hareket geçmişi    | 10  | 🟡 append-only (test)                 |
| ST-03 | Reçete bazlı düşüm                                      | 10  | 🟡 hamburger reçetesi seed (test)     |
| ST-04 | Düşüm anı işletme ayarı                                 | 10  | ✅ `branches.stock_deduction`         |
| ST-05 | İptal/iadede ters hareket                               | 10  | ⬜ ❓ OI-15 (hazırlanmış ürün iptali) |

## 17 — Personel ve yetki

| ID    | Gereksinim                          | Faz  | Durum                                                                                                      |
| ----- | ----------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------- |
| RB-01 | 9 rol                               | 1    | ✅ seed + test                                                                                             |
| RB-02 | İzin bazlı RBAC                     | 2    | ✅ `@RequirePermissions` + şube bazlı izin (testli)                                                        |
| RB-03 | Backend seviyesinde zorunlu kontrol | 2    | ✅ global guard, izinler her istekte DB'den (testli)                                                       |
| RB-04 | Personel yönetimi                   | 2, 3 | 🟡 kullanıcı davet/rol/durum API ✅ (yetki yükseltme yasağı testli); personel kartı CRUD ve ekranlar Faz 3 |
| RB-05 | Vardiya sistemi                     | 3    | 🟡 `shifts` ❓ OI-25 kapsamı                                                                               |

## 18 — Raporlar

| ID    | Gereksinim                                                                                                                                                                            | Faz | Durum                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------------------------------- |
| RE-01 | 22 rapor (ciro dönemleri, sipariş, sepet, ürün, kategori, saatlik, masa, şube, personel, hazırlama/servis süresi, ödeme yöntemi, iade, iptal, stok tüketimi, fire, maliyet, kârlılık) | 11  | ⬜                                                   |
| RE-02 | PDF ve Excel dışa aktarma                                                                                                                                                             | 11  | 🟡 Excel uyumlu CSV ve yazdır/PDF; .xlsx dosyası yok |
| RE-03 | Yalnızca gerçek verilerden                                                                                                                                                            | 11  | ⬜                                                   |
| RE-04 | Şube saat dilimine göre gün/saat gruplaması                                                                                                                                           | 11  | ⬜                                                   |

## 19 — Bildirimler

| ID    | Gereksinim                      | Faz | Durum   |
| ----- | ------------------------------- | --- | ------- |
| NT-01 | 10 bildirim tipi                | 1   | 🟡 enum |
| NT-02 | WebSocket gerçek zamanlı        | 11  | ⬜      |
| NT-03 | Kopmada API'den yeniden senkron | 11  | ⬜      |

## 20 — Veritabanı

| ID    | Gereksinim                               | Faz  | Durum                                                                   |
| ----- | ---------------------------------------- | ---- | ----------------------------------------------------------------------- |
| DB-01 | Prompt'taki 46 tablo (+ gerekçeli 14 ek) | 1    | ✅ 60 tablo                                                             |
| DB-02 | İlişki ve index'ler                      | 1    | ✅                                                                      |
| DB-03 | Tenant izolasyonu zorunlu                | 1, 2 | ✅ `tenant_id NOT NULL` + PostgreSQL RLS (`cosmospos_app` rolü, testli) |
| DB-04 | Para alanında float yok                  | 1    | ✅                                                                      |
| DB-05 | UTC + şube saat dilimi                   | 1    | ✅                                                                      |
| DB-06 | Finansal geçmiş silinmez                 | 1    | ✅ trigger                                                              |
| DB-07 | Migration                                | 1    | ✅ 3 migration + drift kontrolü                                         |

## 21 — Güvenlik

Ayrıntılı durum: [SECURITY.md](../security/SECURITY.md) §1. Uygulanmış: input/env doğrulama, SQL injection koruması, XSS başlıkları (CSP), CORS, secret yönetimi, `.env.example`, append-only audit tablosu (Faz 1); argon2id parola, kısa ömürlü access token + refresh rotasyonu ve yeniden kullanım tespiti, hesap kilitleme, TOTP 2FA, rate limit, CSRF koruması, RBAC guard, PostgreSQL RLS, denetim kaydı yazımı (Faz 2). Bekleyen: dosya yükleme (Faz 4), webhook imzası (Faz 9), yedek ve sertleştirme (Faz 14).

## 22 — Landing page

| ID    | Gereksinim                                          | Faz | Durum           |
| ----- | --------------------------------------------------- | --- | --------------- |
| LP-01 | Başlık, alt başlık, iki buton (demo talebi, keşfet) | 13  | ⬜              |
| LP-02 | 14 bölüm (hero … footer)                            | 13  | ⬜              |
| LP-03 | Gerçek dışı yorum/istatistik yok                    | 13  | ⬜              |
| LP-04 | Paket fiyatları ve demo formu                       | 13  | ❓ OI-03, OI-04 |

## 23 — Demo verileri

| ID    | Gereksinim                                        | Durum                                  |
| ----- | ------------------------------------------------- | -------------------------------------- |
| DM-01 | "CosmosPos Demo Restaurant", Merkez ve Sahil Şube | ✅                                     |
| DM-02 | 6 kategori, 6 ürün                                | ✅                                     |
| DM-03 | Sahip, Müdür, Kasa, Mutfak, Garson kullanıcıları  | ✅                                     |
| DM-04 | Açıkça demo işaretli                              | ✅ `is_demo`, "DEMO" etiketleri (test) |
| DM-05 | Geçici eski marka adı yok                         | ✅                                     |

## 24–28 — Test, faz planı, dokümantasyon, kabul, çalışma talimatı

- 24 kalemlik test listesi ve 27'deki 20 kabul akışı [TESTING.md](../TESTING.md) ve yol haritasında fazlara dağıtılmıştır; Faz 14'te tamamı birlikte koşulur.
- 13 dokümanın tamamı mevcuttur ve her faz sonunda güncellenir.
- Faz kuralı: bir faz, `format + lint + typecheck + test + build` geçmeden kapatılmaz.
