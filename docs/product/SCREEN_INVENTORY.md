# CosmosPos — Ekran Envanteri ve Arayüz Kalite Tanımı

7 uygulamanın tüm ekranları, kullandıkları veri, tamamlanacakları faz ve ortak bileşenler. Kapsam küçültülmemiştir.

**Kural (OI-38):** Bir ekran yalnızca gerçek API ve veriyle çalışır hale geldiğinde menüde görünür. Yarım ekran, sahte veri veya işlevsiz düğme yayına alınmaz. Bu yüzden her ekranın "tamamlanma fazı" kendi backend fazıdır; tasarım sistemi ve kabuklar Faz 3'te hazır olur.

## 1. "Premium" kalite tanımı (her ekranın kabul ölçütü)

| Alan            | Ölçüt                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Durumlar        | Her veri bölümünde: yükleniyor (skeleton), boş (açıklama + birincil eylem), hata (yeniden dene), izin yok, çevrimdışı uyarısı                     |
| Düzen           | 8px ızgara, 12–16px radius, tek başlık hiyerarşisi (sayfa başlığı → bölüm → kart), içerik genişliği sınırlı, yoğunluk tutarlı                     |
| Responsive      | 360 px, 768 px, 1280 px, 1440 px kırılımlarında kontrol; mobilde yatay kaydırma yok; tablolar mobilde kart listesine dönüşür                      |
| Erişilebilirlik | WCAG 2.2 AA kontrast, klavye ile tam kullanım, görünür odak, form hata mesajları `aria-describedby`, ikon düğmelerde etiket, 44 px dokunma hedefi |
| Hareket         | 150–350 ms; sayfa geçişi, modal/drawer, toast, liste ekleme/çıkarma, yeni sipariş vurgusu; `prefers-reduced-motion` ile kapanır                   |
| Formlar         | RHF + paylaşılan Zod şeması; satır içi doğrulama; gönderimde düğme kilidi; kaydedilmemiş değişiklik uyarısı; sunucu hataları alanlara eşlenir     |
| Tablolar        | Sıralama, filtre, arama, sayfalama (sunucu tarafı), sütun görünürlüğü, toplu seçim, boş/yükleniyor durumları, CSV dışa aktarma (izin varsa)       |
| Grafikler       | Tutarlı palet, açık/koyu temada okunur, eksen ve birimler (₺, adet, dk), boş veri durumu, ekran okuyucu için tablo alternatifi                    |
| Tema            | Açık/koyu; KDS ve POS için yüksek kontrastlı operasyon teması                                                                                     |
| Dil             | Türkçe, para `tr-TR` biçimi, tarih/saat şube saat diliminde                                                                                       |
| Doğrulama       | Her ekran için Playwright E2E + görsel kontrol (açık/koyu, mobil/masaüstü)                                                                        |

## 2. Tasarım sistemi bileşenleri (Faz 3 — `apps/web/src/components/ui`)

> Faz 3 notu: React bileşenleri tek tüketici olan web uygulamasında tutulur; `packages/ui` tasarım token'larını taşır. Operasyon (KDS, POS) ve QR menü grubu bileşenleri kendi fazlarında, gerçek veriyle birlikte eklenir. Combobox, DatePicker, Tooltip, CommandPalette, LineChart/DonutChart/Heatmap ihtiyaç duyan ilk ekranla gelir.

| Grup      | Bileşenler                                                                                                                                                                                                  |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Marka     | Logo (ana, O sembolü, yatay, dikey, açık/koyu), favicon, uygulama ikonu, "Powered by / A product by Galaxy's Code" imzası                                                                                   |
| Temel     | Button (primary/secondary/ghost/destructive, boyutlar, yükleniyor), IconButton, Link, Badge, StatusPill (sipariş/ödeme/masa/bilet durumları), Avatar, Tooltip, Kbd                                          |
| Form      | Input, Textarea, Select, Combobox, Checkbox, Radio, Switch, NumberInput, MoneyInput (kuruş), PercentInput (bps), DatePicker, TimeRangePicker (açılış saatleri), FileUpload (görsel), FormField, FormSection |
| Yerleşim  | AppShell, Sidebar (beyaz / koyu, turuncu aktif), Topbar (şube seçici, bildirim, kullanıcı menüsü), PageHeader, Breadcrumbs, Tabs, Card, StatCard, Section, EmptyState, ErrorState, Skeleton                 |
| Veri      | DataTable (TanStack Table), Pagination, FilterBar, SearchInput, DescriptionList, Timeline (durum geçmişi)                                                                                                   |
| Grafik    | LineChart, BarChart, DonutChart, Sparkline, Heatmap (saatlik yoğunluk)                                                                                                                                      |
| Katman    | Modal, Drawer, Sheet (mobil), ConfirmDialog (yıkıcı işlemler), DropdownMenu, CommandPalette, Popover, Toast                                                                                                 |
| Operasyon | OrderCard (KDS), TicketTimer (süre aşımı rengi), TableTile (masa planı), FloorPlanCanvas, Keypad (PIN/tutar), TenderSplitter (çoklu ödeme), ReceiptPreview                                                  |
| QR menü   | MenuHeader (restoran markası), CategoryChips, ProductCard, ProductSheet, AllergenList, NutritionTable ("Bilgi yok" durumu), ModifierPicker (min/max), CartBar, CartSheet, OrderTracker                      |

## 3. Ekranlar

Sütunlar: **Veri** = kullandığı tablolar/uç noktalar · **Faz** = gerçek veriyle tamamlanacağı faz.

### 3.1 Kimlik (Faz 2)

| Ekran                                     | Veri                 | Faz |
| ----------------------------------------- | -------------------- | --- |
| Giriş                                     | `users`, `sessions`  | 2   |
| Davet kabul / parola belirleme            | `users`              | 2   |
| Parola sıfırlama                          | `users`              | 2   |
| 2FA kurulum ve doğrulama (platform admin) | `users`              | 2   |
| PIN ile personel değiştirme (KDS/POS)     | `employees.pin_hash` | 2   |
| Yetkisiz / oturum süresi doldu            | —                    | 2   |

### 3.2 Platform paneli (`admin`)

| Ekran                                                                                        | Veri                                     | Faz |
| -------------------------------------------------------------------------------------------- | ---------------------------------------- | --- |
| Dashboard — kiracı, şube, kullanıcı metrikleri, yeni müşteri grafiği                         | `tenants`, `branches`, `users`           | 3   |
| Dashboard — günlük/aylık sipariş, en aktif restoranlar                                       | `orders`                                 | 6   |
| ✅ Dashboard — MRR, abonelik geliri, paket dağılımı                                          | `subscriptions`, `subscription_invoices` | 12  |
| Dashboard — sistem performansı                                                               | metrics                                  | 14  |
| Restoranlar listesi                                                                          | `tenants`                                | 3   |
| Restoran oluştur / düzenle (modal + form)                                                    | `tenants`, `branches`, `users`           | 3   |
| Restoran detayı: şubeler, kullanıcılar, kullanım                                             | `tenants` + ilişkiler                    | 3   |
| Askıya alma / aktif-pasif (onay diyaloğu)                                                    | `tenants.status`, `audit_logs`           | 3   |
| Destek erişimi talepleri                                                                     | OI-27                                    | 3   |
| Paketler ve özellik limitleri (düzenlenebilir matris)                                        | `plans`, `plan_features`                 | 12  |
| ✅ Abonelikler, deneme süreleri, yenilemeler                                                 | `subscriptions`                          | 12  |
| ✅ Abonelik faturaları ve ödeme geçmişi (havale kaydı; online tahsilat entegrasyon bekliyor) | `subscription_invoices`                  | 12  |
| ✅ Demo talepleri                                                                            | `demo_requests`                          | 13  |
| Denetim kayıtları                                                                            | `audit_logs`                             | 3   |

### 3.3 Restoran paneli (`app`) — sidebar sırasıyla

| Ekran                                                                                                                                                              | Veri                                                                      | Faz                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------- |
| Genel Bakış — açık masa, şube özeti                                                                                                                                | `table_sessions`, `branches`                                              | 5                                            |
| Genel Bakış — günlük sipariş, bekleyen/hazırlanan/hazır/servis bekleyen, ort. hazırlama                                                                            | `orders`, `kitchen_tickets`, `service_deliveries`                         | 6–8                                          |
| Genel Bakış — günlük ciro, satış grafiği, son işlemler                                                                                                             | `payments`, `checks`                                                      | 9                                            |
| Genel Bakış — kritik stok, en çok satan, personel/şube performansı                                                                                                 | `inventory_stocks`, `order_items`                                         | 10–11                                        |
| ✅ Siparişler — liste, filtre, detay drawer'ı (kalemler, durum zaman çizelgesi, ödemeler)                                                                          | `orders`, `order_status_history`                                          | 6                                            |
| ✅ Masalar — görsel masa planı, bölümler, taşıma/birleştirme/bölme                                                                                                 | `tables`, `dining_areas`, `table_sessions`                                | 5 (plan), 6 (işlemler)                       |
| ✅ QR Yönetimi — masa QR listesi, yenile, PNG/PDF, toplu yazdırma                                                                                                  | `qr_codes`                                                                | 5                                            |
| ✅ Kampanyalar — zamanlı indirim ve sabit fiyat                                                                                                                    | `campaigns`                                                               | 13                                           |
| ✅ Entegrasyonlar — yemek platformu bağlantıları (anahtar, test, ürün eşleştirme) ve online ödeme (iyzico, PayTR, Sipay, Garanti BBVA), yazar kasa (ÖKC) cihazları | `delivery_channels`, `payment_accounts`, `fiscal_devices`                 | 14                                           |
| ✅ Personel (tek liste): kart ve giriş hesabı aynı satırda; ekran/girişsiz süzgeçleri, profil oluştur, davet, yeni şifre, PIN, pasife al                           | `employees`, `users`, `user_roles`                                        | 14                                           |
| ✅ Garson girişi (`/garson/giris`) ve garson ekranı (`/garson`); mutfak girişi (`/mutfak/giris`) ve mutfak ekranı (`/mutfak`)                                      | `sessions.portal`                                                         | 14                                           |
| ✅ Menü Yönetimi — kategori ağacı + sıralama (yukarı/aşağı), şube bazında satış durumu                                                                             | `categories`, `branch_products`                                           | 4                                            |
| ✅ Ürünler — liste, ürün formu (genel, fiyat/vergi, varyantlar, ekstralar, içerik ve alerjen, besin, görsel, istasyon), CSV içe-dışa aktarma                       | `products` + ilişkiler                                                    | 4                                            |
| ✅ Kategoriler                                                                                                                                                     | `categories`                                                              | 4                                            |
| ✅ Mutfak — istasyon ayarları ve KDS'ye geçiş                                                                                                                      | `kitchen_stations`                                                        | 7                                            |
| Garsonlar — masa ataması, aktif çağrılar, servis süreleri, masa taşıma/birleştirme                                                                                 | `employees`, `waiter_calls`, `service_deliveries`                         | 8                                            |
| Kasa — POS'a geçiş, açık adisyonlar                                                                                                                                | `checks`                                                                  | 9                                            |
| Ödemeler — tahsilat listesi, iade akışı (onaylı), sandbox etiketi                                                                                                  | `payments`, `refunds`                                                     | 9                                            |
| Gün sonu — beklenen/sayılan nakit, yöntem kırılımı                                                                                                                 | `day_closures`                                                            | 9                                            |
| ✅ Stok — stok kartları (besin değeri, alerjen), şube miktarları, giriş/çıkış/fire/sayım/transfer, hareket geçmişi, tedarikçiler ve cari hesap                     | `inventory_*`, `stock_movements`, `suppliers`                             | 10                                           |
| ✅ Reçeteler — ürün/varyant reçete editörü, maliyet önizleme                                                                                                       | `recipes`, `recipe_items`                                                 | 10                                           |
| Personel — liste, davet, rol/şube ataması, PIN sıfırlama                                                                                                           | `employees`, `users`, `user_roles`                                        | 2–3                                          |
| Vardiyalar — haftalık takvim, giriş/çıkış                                                                                                                          | `shifts`                                                                  | 3                                            |
| ✅ Raporlar — gelir/gider/kâr (günlük, haftalık, aylık), gıda maliyeti, kırılımlar; PDF/Excel sonraki iterasyonda                                                  | `payments`, `refunds`, `stock_movements`, `expenses`, `orders`            | 11                                           |
| ✅ Giderler — işletme gideri kaydı ve gerekçeli iptal                                                                                                              | `expenses`                                                                | 11                                           |
| ✅ Online Siparişler — platform kanalları, ürün eşleştirme, kabul/ret, kuryeye teslim (resmî API bağlantısı ortaklık bekliyor)                                     | `delivery_channels`, `delivery_product_maps`, `delivery_outbox`, `orders` | 12                                           |
| ✅ Müşteriler — kart, sipariş geçmişi, KVKK onayları                                                                                                               | `customers`                                                               | 3 (kart), 6 (geçmiş)                         |
| Bildirimler — merkez, okundu işaretleme, tercih                                                                                                                    | `notifications`                                                           | 11                                           |
| Şubeler — liste, şube formu (adres, vergi, saatler, saat dilimi, para birimi, düşüm anı, mutfak kabulü)                                                            | `branches`                                                                | 2–3                                          |
| ✅ Abonelik — mevcut paket, limit kullanımı, faturalar                                                                                                             | `subscriptions`, `plan_features`                                          | 12                                           |
| Ayarlar — işletme bilgisi, marka (logo/renk, imza), roller ve yetkiler, entegrasyonlar, denetim kayıtları                                                          | `tenants`, `roles`, `integrations`, `audit_logs`                          | 3 (temel), 9 (entegrasyon), 12 (white-label) |

### 3.4 Mutfak — KDS (Faz 7)

| Ekran                                                                                                                                                       | Veri                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| ✅ İstasyon seçimi (cihaz kurulumu)                                                                                                                         | `kitchen_stations`                        |
| ✅ Bilet panosu — sütunlar: Yeni / Kabul edildi / Hazırlanıyor / Hazır; kart: no, masa, saat, geçen süre, kalemler, ekstralar, not, alerjen vurgusu, garson | `kitchen_tickets`, `kitchen_ticket_items` |
| ✅ Bilet detayı ve ret nedeni                                                                                                                               | aynı                                      |
| ✅ Tamamlananlar (son 30 dk; geri alma yok — bkz. PHASE-08)                                                                                                 | aynı                                      |
| ✅ Ayarlar: ses, süre aşımı eşiği, yazı boyutu                                                                                                              | `kitchen_stations`                        |

### 3.5 Garson (Faz 8, mobil öncelikli)

| Ekran                                                         | Veri                       |
| ------------------------------------------------------------- | -------------------------- |
| ✅ Masalarım — durum renkleriyle masa ızgarası                | `tables`, `table_sessions` |
| ✅ Hazır ürünler — "Teslim al" → "Masaya teslim et"           | `service_deliveries`       |
| ✅ Çağrılar — garson/hesap çağrısı, onayla/çöz                | `waiter_calls`             |
| ✅ Masa detayı — açık siparişler, müşteri notları, ek sipariş | `orders`                   |
| ✅ Sipariş al — menü, varyant/ekstra seçimi, not              | `products`                 |

### 3.6 Kasa / POS (Faz 9, yüksek kontrast, dokunmatik)

| Ekran                                                                             | Veri                                         |
| --------------------------------------------------------------------------------- | -------------------------------------------- |
| ✅ Açık / ödenen adisyonlar                                                       | `checks`                                     |
| ✅ Adisyon — kalemler, indirim (geri alma), satır iptali, KDV matrahı, bahşiş     | `checks`, `check_items`, `check_adjustments` |
| ✅ Ödeme al — nakit (para üstü), kart kaydı, diğer, çoklu/kısmi, eşit bölme       | `payments`, `payment_transactions`           |
| ✅ İade (yetkili, gerekçeli)                                                      | `refunds`                                    |
| ✅ Bilgi fişi yazdırma                                                            | OI-06, OI-29                                 |
| ✅ Ödemeler listesi                                                               | `payments`                                   |
| ✅ Gün sonu                                                                       | `day_closures`                               |
| ✅ Online ödeme — iyzico, PayTR, Sipay, Garanti BBVA; diğer bankalar hazırlanıyor | `payments`, `payment_accounts`               |
| Ürün bazlı hesap bölme, masa taşıma/birleştirme                                   | `checks.parent_check_id`                     |
| Masasız sipariş (gel-al)                                                          | `orders` (OI-30)                             |

### 3.7 QR menü (Faz 5–6, 9; mobil öncelikli)

| Ekran                                                                  | Veri                                        | Faz   |
| ---------------------------------------------------------------------- | ------------------------------------------- | ----- |
| ✅ Restoran ana sayfası (marka, şube, masa, çalışma saatleri)          | `tenants.branding`, `branches`              | 5     |
| ✅ Kategori listesi ve ürün listesi                                    | `categories`, `products`, `branch_products` | 5     |
| ✅ Ürün detayı (alerjen, besin "Bilgi yok", ekstra/çıkarılabilir, not) | menü tabloları                              | 5     |
| ✅ Sepet                                                               | istemci + fiyatın sunucuda doğrulanması     | 5     |
| ✅ Sipariş onayı ve gönderim                                           | `orders`                                    | 6     |
| ✅ Sipariş takip (canlı)                                               | `orders`, WebSocket                         | 6, 11 |
| ✅ Garson çağır / hesap iste                                           | `waiter_calls`                              | 8     |
| Ödeme (sandbox / sağlayıcı sayfasına yönlendirme) ve sonuç             | `payments`                                  | 9     |
| ✅ Sipariş geçmişi (oturum boyunca)                                    | OI-11                                       | 6     |
| ✅ Geçersiz/eskimiş QR, kapalı şube                                    | —                                           | 5     |

### 3.8 Tanıtım sitesi (`www`, Faz 13) — ✅ teslim edildi (yasal metinler hukuk onayı bekliyor)

Hero, ürün özellikleri, QR menü, sipariş, mutfak, garson, kasa, stok, raporlama, çoklu şube, paketler (OI-03), SSS, demo formu (OI-04), footer; ayrıca KVKK aydınlatma, gizlilik ve çerez sayfaları (Hukuk metni gelince). Gerçek dışı yorum/istatistik yok; ekran görüntüleri gerçek ürün arayüzünden ve demo kiracıdan alınır, "Demo verisi" etiketiyle.

## 4. Sayım

| Uygulama        |                              Ekran |
| --------------- | ---------------------------------: |
| Kimlik          |                                  6 |
| Platform paneli |                                 14 |
| Restoran paneli |                                 25 |
| KDS             |                                  5 |
| Garson          |                                  5 |
| POS             |                                  8 |
| QR menü         |                                 10 |
| Tanıtım sitesi  | 1 site (14 bölüm + yasal sayfalar) |
