# CosmosPos — Geliştirme Yol Haritası

**Kurallar**

1. Bir faz; format, lint, TypeScript, ilgili testler, build ve doküman güncellemesi geçmeden tamamlanmış sayılmaz. Her fazın sonunda `docs/product/progress/PHASE-XX.md` raporu yazılır.
2. Kapsam küçültülmez. Her fazın gereksinim kimlikleri [REQUIREMENTS_ANALYSIS.md](REQUIREMENTS_ANALYSIS.md)'de, ekranları [SCREEN_INVENTORY.md](SCREEN_INVENTORY.md)'de izlenir.
3. Bir ekran, backend'i gerçek veriyle çalıştığı fazda tamamlanır ve ancak o zaman menüde görünür (OI-38).
4. Dış karar gerektiren konularda ([OPEN_ISSUES.md](OPEN_ISSUES.md) §A) tahmin yapılmaz; sandbox/yapılandırılabilir altyapı kullanılır.

## Genel bakış

| Faz | Kapsam                                                                                                                | Çıkış kriteri                                                            | Durum                                         |
| --- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------- |
| 1   | Monorepo, araç zinciri, Docker, CI, tam veritabanı şeması + migration, seed, health                                   | `typecheck`, `lint`, `test`, `migrate deploy` gerçek PostgreSQL'de geçer | ✅ Tamamlandı ([rapor](progress/PHASE-01.md)) |
| 2   | Kimlik, oturum, kiracı bağlamı, RLS, RBAC, şube/kullanıcı/rol API                                                     | Tenant izolasyonu ve yetkisiz erişim testleri                            | ✅ Tamamlandı ([rapor](progress/PHASE-02.md)) |
| 3   | Tasarım sistemi, logo sistemi, uygulama kabukları, platform paneli (kiracı yönetimi), personel/vardiya/şube ekranları | Erişilebilirlik ve görsel tutarlılık denetimi                            | ⏭️ Sıradaki                                   |
| 4   | Menü, kategori, ürün, varyant, ekstra, içerik, alerjen, besin, görsel, CSV/Excel                                      | Alerjen/besin gösterimi, içe aktarma testleri                            | ⬜                                            |
| 5   | Masa planı, bölümler, QR (PNG/PDF, toplu), müşteri QR menüsü (sepete kadar)                                           | QR → doğru masa E2E                                                      | ⬜                                            |
| 6   | Sipariş, durum makinesi, masa oturumu, adisyon, masa taşıma/birleştirme, snapshot                                     | Sipariş oluşturma, backend fiyat hesabı, snapshot testleri               | ⬜                                            |
| 7   | Mutfak KDS, istasyon yönlendirme, kısmi hazır, ses, süre aşımı, mutfak fişi                                           | KDS akış testleri                                                        | ⬜                                            |
| 8   | Garson ekranı, teslim alma / servis, garson çağrısı, garsondan sipariş                                                | İki aşamalı servis testleri                                              | ⬜                                            |
| 9   | Kasa/POS, çoklu/kısmi ödeme, bölme/birleştirme, indirim, bahşiş, iade, sandbox online ödeme, webhook, gün sonu        | Finansal akış testleri                                                   | ⬜                                            |
| 10  | Stok, reçete, düşüm, fire, sayım, transfer, tedarikçi                                                                 | Stok düşüm/ters hareket testleri                                         | ⬜                                            |
| 11  | Raporlar (PDF/Excel), bildirimler, WebSocket, dashboard metriklerinin tamamı                                          | Rapor–ödeme tutarlılık testleri                                          | ⬜                                            |
| 12  | SaaS abonelik, paket limitleri, deneme süresi, faturalar, white-label                                                 | Abonelik limit testleri                                                  | ⬜                                            |
| 13  | Tanıtım sitesi, demo talep formu, yasal sayfalar                                                                      | Lighthouse ≥ 90, form uçtan uca                                          | ⬜                                            |
| 14  | Güvenlik sertleştirme, performans, 20 kabul akışı E2E, gözlemlenebilirlik, yedek, deployment                          | Kabul kriterlerinin tamamı                                               | 🟡 Kod tamam; ortam kararları bekliyor        |

## Bağımlılıklar

```mermaid
flowchart LR
  F1[1 Altyapı] --> F2[2 Kimlik/RBAC]
  F2 --> F3[3 Tasarım sistemi + kabuklar]
  F3 --> F4[4 Menü]
  F4 --> F5[5 Masa/QR + QR menü]
  F5 --> F6[6 Sipariş/adisyon]
  F6 --> F7[7 KDS]
  F7 --> F8[8 Garson]
  F6 --> F9[9 Kasa/ödeme]
  F8 --> F9
  F6 --> F10[10 Stok]
  F9 --> F11[11 Rapor/bildirim]
  F10 --> F11
  F3 --> F12[12 Abonelik]
  F12 --> F13[13 Landing]
  F11 --> F14[14 Sertleştirme/kabul]
  F13 --> F14
```

## Faz ayrıntıları

### Faz 2 — Kimlik, kiracı, yetki ✅

> Teslim edildi; ayrıntılar ve ertelenenler [PHASE-02.md](progress/PHASE-02.md)'de. Plandan sapmalar: Prisma extension yerine açık `withTenant(tenantId, tx)` + RLS (sızıntı riski daha düşük); personel kartı CRUD'u ve OI-27 destek erişimi Faz 3'e (ekranlarıyla birlikte); PIN ile kullanıcı değiştirme arayüzü KDS/POS kabuklarıyla (Faz 7/9); self-servis "parolamı unuttum" e-posta sağlayıcısı (OI-04) seçilince.

- **Backend:** argon2id parola; 15 dk access token + `HttpOnly` refresh cookie, rotasyon ve yeniden kullanım tespiti (`sessions.family_id`); davet ve parola sıfırlama bağlantıları; platform admin TOTP 2FA; personel PIN; hesap kilitleme; `TenantContext` + Prisma extension ile zorunlu `tenant_id`; PostgreSQL RLS (`SET LOCAL app.tenant_id`); `@RequirePermissions` guard ve şube kapsamı; Redis rate limit; audit log yazıcısı; şube, kullanıcı, rol, personel CRUD uç noktaları; OI-27 destek erişimi.
- **Arayüz:** yalnızca giriş, davet kabul, parola sıfırlama, 2FA, PIN ekranları (Faz 3 bileşenleri gelene kadar minimal ama erişilebilir).
- **Testler:** kiracılar arası erişim (her uç nokta), izin matrisi, refresh token yeniden kullanımı, kilitleme, RLS'in uygulama filtresi olmadan da koruması.
- **Karar noktası:** e-posta sağlayıcısı (OI-04) — yoksa davet bağlantısı panelde gösterilir.

### Faz 3 — Tasarım sistemi ve kabuklar

> Teslim edildi; ayrıntılar [PHASE-03.md](progress/PHASE-03.md)'de. Plandan sapmalar: bileşenler `apps/web/src/components/ui`'de (tek tüketici); ayrı bileşen kataloğu sayfası yapılmadı (her bileşen gerçek ekranda kullanılıyor, göstermelik sayfa kuralı); KDS/POS/QR menü kabukları veri fazlarına (5, 7, 9); host bazlı yönlendirme alan adı kararı (OI-05) sonrasına.

- **Marka:** logo sistemi (ana, O sembolü, yatay, dikey, açık/koyu, favicon, uygulama ikonu, SVG), imza bileşenleri, CI'da eski marka adı taraması.
- **Bileşenler:** [SCREEN_INVENTORY.md §2](SCREEN_INVENTORY.md) listesinin tamamı; Storybook benzeri bir bileşen kataloğu sayfası (yalnızca geliştirme ortamında).
- **Kabuklar:** platform paneli, restoran paneli (21 öğeli sidebar, şube seçici, bildirim zili, kullanıcı menüsü, "Powered by Galaxy's Code" footer), KDS/POS operasyon kabukları, QR menü kabuğu; host bazlı yönlendirme.
- **Faz 2'den devreden:** personel kartı CRUD API'si (`employees`), OI-27 süreli destek erişimi (kiracı sahibinin verdiği izin + denetim kaydı + bildirim).
- **Ekranlar (gerçek veriyle):** platform dashboard (kiracı/şube/kullanıcı metrikleri), restoranlar listesi/oluştur/detay/askıya al, denetim kayıtları, şubeler, personel, vardiyalar, müşteri kartları, temel ayarlar, roller.
- **Denetim:** tüm ekranlar için açık/koyu × mobil/masaüstü görsel kontrol, klavye ve kontrast denetimi.

### Faz 4 — Menü ve ürün yönetimi

> Teslim edildi; ayrıntılar [PHASE-04.md](progress/PHASE-04.md)'de. Plandan sapmalar: sürükle-bırak yerine erişilebilir yukarı/aşağı sıralama; Excel yerine CSV; üretim depolama sağlayıcısı kararı OI-40'ta.

### Faz 5 — Masalar ve QR

> Teslim edildi; ayrıntılar [PHASE-05.md](progress/PHASE-05.md)'de. Sepet ve sipariş gönderme Faz 6'da sipariş API'siyle birlikte gelir (sahte buton bırakılmadı).

### Faz 6 — Siparişler

> Teslim edildi; ayrıntılar [PHASE-06.md](progress/PHASE-06.md)'de. Mutfak fişleri ve istasyon yönlendirmesi Faz 7 (KDS) ile birlikte; garsonun sipariş alma ekranı Faz 8'de.

### Faz 7 — Mutfak ekranı (KDS)

> Teslim edildi; ayrıntılar [PHASE-07.md](progress/PHASE-07.md)'de.

### Faz 8 — Garson ekranı

> Teslim edildi; ayrıntılar [PHASE-08.md](progress/PHASE-08.md)'de.

### Faz 9 — Kasa ve ödemeler

> Teslim edildi; ayrıntılar [PHASE-09.md](progress/PHASE-09.md)'de. Online ödeme ve mali belge "entegrasyon bekliyor".

### Faz 10 — Stok ve reçeteler

> Teslim edildi; ayrıntılar [PHASE-10.md](progress/PHASE-10.md)'de.

### Faz 11 — Raporlar ve giderler

> Teslim edildi; ayrıntılar [PHASE-11.md](progress/PHASE-11.md)'de. PDF/Excel dışa aktarma sonraki iterasyonda.

### Faz 12 — Abonelik ve paket limitleri

> Teslim edildi; ayrıntılar [PHASE-12.md](progress/PHASE-12.md)'de. Online abonelik ödemesi "entegrasyon bekliyor".

### Faz 13 — Tanıtım sitesi

> Teslim edildi; ayrıntılar [PHASE-13.md](progress/PHASE-13.md)'de. Yasal metinler hukuk onayı bekliyor; Lighthouse ölçümü Faz 14'te.

Her fazın ekranları SCREEN_INVENTORY.md'deki "Faz" sütunuyla, gereksinimleri REQUIREMENTS_ANALYSIS.md'deki kimliklerle eşlenir. Her faz şu sırayla ilerler: şema/migration değişikliği (gerekirse) → servis + uç noktalar + yetki → entegrasyon testleri → arayüz (tüm durumlarıyla) → E2E → doküman.

### Faz 14 — Kabul

PRD'deki 20 kabul akışı (restoran oluşturma → rapor) tek bir Playwright senaryo setinde gerçek API + DB ile koşar; güvenlik taraması (OWASP ZAP baseline), yük testi (k6: sipariş ve KDS akışı), yedekten geri yükleme tatbikatı, Sentry, yayın kontrol listesi.

> Teslim edildi; ayrıntılar [PHASE-14.md](progress/PHASE-14.md)'de. ZAP ve Lighthouse test ortamı bekliyor.

## Karar takvimi

| Faz başlamadan önce | Gerekli karar                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------- |
| 2                   | E-posta sağlayıcısı (önerilir, engelleyici değil)                                           |
| 9 (canlı ödeme)     | Ödeme kuruluşu (OI-01), mali belge yaklaşımı (OI-06)                                        |
| 12                  | Paket fiyatları (OI-03), abonelik tahsilat sağlayıcısı (OI-02), white-label kapsamı (OI-21) |
| 13                  | KVKK metinleri (OI-04, OI-07)                                                               |
| 14                  | Domain, barındırma, bölge (OI-05)                                                           |
