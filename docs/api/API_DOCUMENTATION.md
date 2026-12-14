# CosmosPos — API

- Taban yol: `/{API_GLOBAL_PREFIX}` → varsayılan `/api/v1`
- Canlı OpenAPI: `GET /api/v1/docs` (Swagger UI), `GET /api/v1/docs/openapi.json`
- Biçim: JSON. Para alanları kuruş cinsinden tam sayıdır (`*Minor`), vergi oranları baz puandır (`*Bps`).
- Kimlik doğrulama: `Authorization: Bearer <access token>` (15 dk). Aksi belirtilmedikçe her uç nokta oturum ister; `🔓` herkese açık uçları gösterir.
- Doğrulama: istek gövdeleri `@cosmospos/validation` içindeki Zod şemalarıyla doğrulanır; aynı şemalar OpenAPI gövdesini üretir. Hata: `400` + `details: [{ path, message }]`.
- İdempotency: para hareketi oluşturan uç noktalar `Idempotency-Key` başlığı ister (Faz 6/9).

## Hata gövdesi

Tüm hatalar aynı biçimdedir (`packages/types/src/api.ts` → `ApiErrorBody`):

```json
{ "statusCode": 404, "error": "NOT_FOUND", "message": "Cannot GET /api/v1/x", "requestId": "0193…" }
```

`requestId`, yanıtın `X-Request-Id` başlığıyla aynıdır. İstemci kendi `X-Request-Id` değerini (8–64 karakter, `[A-Za-z0-9._-]`) gönderebilir.

## Durum kodları

| Kod | Anlam                                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 400 | Doğrulama hatası (`details` alanında) veya geçersiz/süresi dolmuş bağlantı                                                                |
| 401 | Oturum yok/geçersiz, yanlış giriş bilgisi veya doğrulama kodu (mesaj bilinçli olarak geneldir)                                            |
| 403 | Yetki yok; `details.code`: `privilege_escalation`, `plan_limit_reached` (`key`, `limit`), `subscription_required`; askıya alınmış işletme |
| 404 | Kayıt yok **veya** başka kiracıya / kapsam dışı şubeye ait (varlığı ifşa edilmez)                                                         |
| 409 | Benzersizlik çakışması, değiştirilemez finansal/denetim kaydı, son sahip kuralı                                                           |
| 429 | Rate limit; `Retry-After` başlığı                                                                                                         |

## Kimlik doğrulama akışı

1. `POST /auth/login` `{login, password}` (`login`: e-posta veya personel kullanıcı adı; eski istemciler için `email` de kabul edilir). Oturumun açacağı alan hesabın görevinden belirlenir: rolleri yalnız garson/mutfak ekranı yetkileri içeren hesap `portal: waiter|kitchen` oturumu alır ve yetkileri o ekranınkilerle sınırlanır; diğerleri `management` → `{ status: "authenticated", accessToken, expiresIn }` + `orb_rt` refresh cookie; ya da 2FA gerekiyorsa `{ status: "mfa_required" | "mfa_enrollment_required", challengeToken }` (5 dk, 5 deneme).
2. `mfa_required` → `POST /auth/mfa/verify` (`code` veya `recoveryCode`). `mfa_enrollment_required` (platform yöneticisi, ilk giriş) → `POST /auth/mfa/enroll/start` → QR/anahtar → `POST /auth/mfa/enroll/confirm` → oturum + 10 kurtarma kodu (bir kez gösterilir).
3. Access token süresi dolunca `POST /auth/refresh` (cookie + `X-Requested-With: cosmospos` başlığı, `credentials: include`). Her çağrı refresh token'ı döndürür.
4. `POST /auth/logout` (cookie) / `POST /auth/logout-all` (bearer).

Web ve API aynı **site** altında olmalıdır (ör. `app.ornek.com` + `api.ornek.com`), aksi halde `SameSite=Strict` cookie gönderilmez.

## Uç noktalar

### Sistem

| Yöntem | Yol                   | Açıklama                                    | Yanıt                     |
| ------ | --------------------- | ------------------------------------------- | ------------------------- |
| GET    | `/api/v1/health`      | Hazır olma: veritabanı erişimi ve gecikmesi | 200 `ok` / 503 `degraded` |
| GET    | `/api/v1/health/live` | Canlılık: bağımlılıklara dokunmaz           | 200 `{ "status": "ok" }`  |

### Kimlik (`/auth`)

| Yöntem       | Yol                                                          | Yetki                         | Açıklama                                                    |
| ------------ | ------------------------------------------------------------ | ----------------------------- | ----------------------------------------------------------- |
| POST         | `/auth/login`                                                | 🔓 (hesap+IP 10/dk, IP 30/dk) | E-posta veya kullanıcı adı + parola                         |
| POST         | `/auth/mfa/verify`                                           | 🔓                            | 2FA kodu veya kurtarma kodu ile girişi tamamlar             |
| POST         | `/auth/mfa/enroll/start`, `/auth/mfa/enroll/confirm`         | 🔓 (challenge)                | Zorunlu 2FA kurulumu                                        |
| POST         | `/auth/refresh`                                              | 🔓 cookie + CSRF başlığı      | Yeni access token, refresh rotasyonu                        |
| POST         | `/auth/logout`                                               | 🔓 cookie + CSRF başlığı      | Bu oturumu kapatır                                          |
| POST         | `/auth/logout-all`                                           | oturum                        | Tüm oturumları kapatır                                      |
| GET          | `/auth/me`                                                   | oturum                        | Kullanıcı, kiracı, izinler, şube kapsamı, rol atamaları     |
| GET / DELETE | `/auth/sessions`, `/auth/sessions/:id`                       | oturum                        | Açık oturumlar / birini sonlandır                           |
| POST         | `/auth/password/change`                                      | oturum                        | Mevcut parola ile değiştirir; diğer oturumları kapatır      |
| POST         | `/auth/mfa/setup`, `/auth/mfa/activate`, `/auth/mfa/disable` | oturum                        | İsteğe bağlı 2FA (platform yöneticisi kapatamaz)            |
| POST         | `/auth/invitations/inspect`, `/auth/invitations/accept`      | 🔓 token                      | Davet bilgisi / parola belirleyip hesabı etkinleştirir      |
| POST         | `/auth/password/reset`                                       | 🔓 token                      | Sıfırlama bağlantısıyla yeni parola; tüm oturumları kapatır |

### İşletme yönetimi

| Yöntem              | Yol                                                            | İzin                          | Açıklama                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET                 | `/branches`                                                    | `branch.view`                 | Kapsamdaki şubeler                                                                                                                                                                                                                                                                                                                                                           |
| GET                 | `/branches/:id`                                                | `branch.view`                 | Kapsam dışıysa 404                                                                                                                                                                                                                                                                                                                                                           |
| POST                | `/branches`                                                    | `branch.manage` (tüm şubeler) | Paket şube limiti uygulanır                                                                                                                                                                                                                                                                                                                                                  |
| PATCH               | `/branches/:id`                                                | `branch.manage` (o şube)      | Düzenle / `isActive` ile pasifleştir                                                                                                                                                                                                                                                                                                                                         |
| GET                 | `/users`                                                       | `employee.view`               | Kiracı kullanıcıları (şube kapsamlı kullanıcı yalnızca kendi şubelerindekileri görür)                                                                                                                                                                                                                                                                                        |
| POST                | `/users/invitations`                                           | `employee.manage`             | Davetli kullanıcı + rol atamaları; tek kullanımlık davet bağlantısı döner. Paket kullanıcı limiti                                                                                                                                                                                                                                                                            |
| POST                | `/users/staff-accounts`                                        | `employee.manage`             | `{fullName, username, password, assignments, employeeId?, createEmployeeCard?, phone?}`: e-postasız personel profili (görev = rol + şube). `employeeId` hesabı mevcut (hesapsız, aktif) personel kartına bağlar (dolu kartta 409); `createEmployeeCard` ilk şubede kart açar. Kullanıcı adı platform genelinde benzersiz (409); sahip rolü verilemez; paket kullanıcı limiti |
| PUT                 | `/users/:id/password`                                          | `employee.manage`             | `{password}`: kullanıcı adıyla giren profile yeni şifre; profilin tüm oturumları kapanır. E-posta hesapları için 400                                                                                                                                                                                                                                                         |
| PATCH               | `/users/:id`                                                   | `employee.manage`             | Ad, `active`/`disabled` (pasifleştirme oturumları kapatır)                                                                                                                                                                                                                                                                                                                   |
| PUT                 | `/users/:id/roles`                                             | `employee.manage`             | Rol atamalarını değiştirir                                                                                                                                                                                                                                                                                                                                                   |
| POST                | `/users/:id/invitation-link`, `/users/:id/password-reset-link` | `employee.manage`             | Yeni davet / sıfırlama bağlantısı (öncekiler geçersiz olur)                                                                                                                                                                                                                                                                                                                  |
| GET                 | `/roles`, `/roles/permissions`                                 | `employee.view`               | Sistem + özel roller / izin kataloğu                                                                                                                                                                                                                                                                                                                                         |
| POST, PATCH, DELETE | `/roles`, `/roles/:id`                                         | `role.manage`                 | Özel roller (sistem rolleri değiştirilemez; atanmış rol silinemez)                                                                                                                                                                                                                                                                                                           |
| GET                 | `/audit-logs?entityType=&action=&page=&pageSize=`              | `audit.view`                  | Kiracının denetim kayıtları                                                                                                                                                                                                                                                                                                                                                  |
| PUT                 | `/employees/:id/pin`                                           | `employee.manage` (o şube)    | Personel PIN'i belirler                                                                                                                                                                                                                                                                                                                                                      |
| POST                | `/employees/pin/verify`                                        | oturum + şube kapsamı         | PIN doğrular (5 hatada 15 dk kilit)                                                                                                                                                                                                                                                                                                                                          |

### Personel, vardiya, müşteri, işletme (Faz 3)

| Yöntem      | Yol                                                                                            | İzin                            | Açıklama                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| GET         | `/employees?branchId=&search=&active=&account=with\|without&pin=with\|without&page=&pageSize=` | `employee.view` (şube kapsamlı) | Personel kartları                                                                                       |
| GET         | `/employees/directory`                                                                         | `employee.view` (şube kapsamlı) | Personel ekranı için kişi başına bir satır: kart + bağlı giriş hesabı, hesapsız kart veya kartsız hesap |
| GET         | `/employees/summary?branchId=`                                                                 | `employee.view` (şube kapsamlı) | Aktif/pasif, hesaplı/hesapsız ve PIN'li kart sayıları                                                   |
| GET         | `/employees/:id`                                                                               | `employee.view`                 | Kapsam dışıysa 404                                                                                      |
| POST, PATCH | `/employees`, `/employees/:id`                                                                 | `employee.manage` (o şube)      | Kart oluştur/düzenle; yalnızca aynı kiracının kullanıcısına bağlanır; pasifleştirme PIN'i siler         |
| DELETE      | `/employees/:id/pin`                                                                           | `employee.manage`               | PIN'i kaldırır                                                                                          |
| GET         | `/shifts?branchId=&from=&to=`                                                                  | `shift.view`                    | En fazla 62 günlük aralık                                                                               |
| POST, PATCH | `/shifts`, `/shifts/:id`                                                                       | `shift.manage`                  | En fazla 24 saat; aynı personelde çakışan vardiya 409                                                   |
| POST        | `/shifts/:id/cancel`, `/clock-in`, `/clock-out`                                                | `shift.manage`                  | Giriş: başlangıçtan 2 saat önce ile bitiş arasında                                                      |
| GET         | `/customers?search=&page=&pageSize=`                                                           | `customer.view`                 | Müşteri kartları                                                                                        |
| POST, PATCH | `/customers`, `/customers/:id`                                                                 | `customer.manage`               | KVKK aydınlatma ve pazarlama izni zaman damgasıyla                                                      |
| DELETE      | `/customers/:id`                                                                               | `customer.manage`               | Kişisel veriyi siler (anonimleştirme); denetim kaydına kişisel veri yazılmaz                            |
| GET         | `/tenant`                                                                                      | oturum                          | İşletme profili, abonelik, kullanım/limitler                                                            |
| PATCH       | `/tenant`                                                                                      | `tenant.settings.manage`        | Ad, unvan, iletişim, web sitesi (yalnızca https)                                                        |
| GET         | `/tenant/support-access`                                                                       | `tenant.settings.manage`        | Destek erişimi talepleri                                                                                |
| POST        | `/tenant/support-access/:id/decision`, `/:id/revoke`                                           | `tenant.settings.manage`        | Onay (süre kısaltılabilir, uzatılamaz) / ret / geri alma                                                |
| GET         | `/notifications?unread=&page=`                                                                 | oturum                          | Kullanıcının bildirimleri ve okunmamış sayısı                                                           |
| POST        | `/notifications/:id/read`, `/notifications/read-all`                                           | oturum                          | Okundu işaretle                                                                                         |

Atama kuralları (yetki yükseltme yasağı vb.) için bkz. [PERMISSIONS.md](../security/PERMISSIONS.md).

### Menü (Faz 4)

| Yöntem      | Yol                                                     | İzin                            | Açıklama                                                                                                                |
| ----------- | ------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| GET         | `/categories`                                           | `menu.view`                     | Tüm kategoriler (sıralı), ürün sayısı, görsel                                                                           |
| POST, PATCH | `/categories`, `/categories/:id`                        | `category.edit` (kiracı geneli) | En fazla iki seviye; aynı üst kategoride aynı ad 409                                                                    |
| DELETE      | `/categories/:id`                                       | `category.edit`                 | Yumuşak silme; ürün veya alt kategori varsa 409                                                                         |
| POST        | `/categories/reorder` `{ ids }`                         | `category.edit`                 | Bir seviyenin tamamı, yeni sırayla                                                                                      |
| PUT, DELETE | `/categories/:id/image`                                 | `category.edit`                 | `multipart/form-data`, alan `file`                                                                                      |
| GET         | `/modifier-groups`                                      | `menu.view`                     | Ekstra grupları ve seçenekleri                                                                                          |
| POST, PUT   | `/modifier-groups`, `/modifier-groups/:id`              | `product.edit` (kiracı geneli)  | Seçenek listesi bütün olarak gönderilir; `id`'si olan seçenek güncellenir, olmayan eklenir, listede olmayan kaldırılır  |
| DELETE      | `/modifier-groups/:id`                                  | `product.edit`                  | Üründe kullanılıyorsa 409; siparişte kullanıldıysa pasife alınır                                                        |
| GET         | `/allergens`                                            | `menu.view`                     | 14 alerjen (kod, Türkçe/İngilizce ad)                                                                                   |
| GET         | `/products?search=&categoryId=&active=&page=&pageSize=` | `menu.view`                     | Sayfalı ürün özeti                                                                                                      |
| GET         | `/products/:id`                                         | `menu.view`                     | Varyant, ekstra, alerjen, malzeme, besin dahil                                                                          |
| POST, PUT   | `/products`, `/products/:id`                            | `product.edit` (kiracı geneli)  | Tam ürün; kısa ad çakışması 409 (`details[0].path = slug`)                                                              |
| PATCH       | `/products/:id`                                         | `product.edit`                  | Hızlı değişiklik: `isActive`, `stockStatus`, `categoryId`                                                               |
| DELETE      | `/products/:id`                                         | `product.edit`                  | Yumuşak silme; geçmiş siparişler etkilenmez                                                                             |
| POST        | `/products/reorder` `{ ids }`                           | `product.edit`                  | Bir kategorinin tüm ürünleri, yeni sırayla                                                                              |
| PUT, DELETE | `/products/:id/image`                                   | `product.edit`                  | JPEG/PNG/WebP ≤ 5 MB → WebP ≤ 1600 px, meta veri silinir; 400 geçersiz dosya, 413 büyük dosya                           |
| GET         | `/products/export`                                      | `menu.view`                     | CSV (`;`, UTF-8 BOM)                                                                                                    |
| POST        | `/products/import?dryRun=true`                          | `product.edit`                  | CSV (≤ 2 MB, ≤ 1000 satır); `dryRun=false` yalnızca hiç hata yoksa uygular                                              |
| GET         | `/branches/:branchId/menu`                              | `menu.view` (şube kapsamı)      | Kategorilere göre ürünler + şube durumu; kapsam dışı şube 404                                                           |
| PUT         | `/branches/:branchId/products/:productId`               | `product.edit` (o şube)         | `isAvailable`, `priceOverrideMinor` (null = genel fiyat; varyantlı üründe 400), `stockStatus`                           |
| GET         | `/media/t/:owner/:name.webp`                            | herkese açık                    | Menü görselleri; `Cache-Control: immutable`, `nosniff`, `default-src 'none'`. `MediaRef.url` API taban adresine göredir |

### Masalar ve QR (Faz 5)

| Yöntem      | Yol                                              | İzin                          | Açıklama                                                                                                                                                                                                           |
| ----------- | ------------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET         | `/branches/:branchId/floor-plan`                 | `table.view` (şube kapsamı)   | Bölümler (masa sayısıyla) + masalar (konum, boyut, şekil, durum, aktif QR bağlantısı); kapsam dışı şube 404                                                                                                        |
| POST, PATCH | `/branches/:branchId/areas`, `/areas/:areaId`    | `table.manage` (o şube)       | Bölüm adı şube içinde benzersiz (409)                                                                                                                                                                              |
| DELETE      | `/branches/:branchId/areas/:areaId`              | `table.manage`                | Bölümün masaları silinmez, bölümsüz kalır                                                                                                                                                                          |
| POST, PUT   | `/branches/:branchId/tables`, `/tables/:tableId` | `table.manage`                | Numara şube içinde benzersiz (409, `details[0].path = number`); 24×16 plan ızgarası dışına taşma 400; yeni masaya QR                                                                                               |
| PUT         | `/branches/:branchId/tables/layout`              | `table.manage`                | Toplu konum kaydı; aynı bölümde çakışan masalar 400                                                                                                                                                                |
| DELETE      | `/branches/:branchId/tables/:tableId`            | `table.manage`                | Geçmişi olan masa pasife alınır ve QR'ı iptal edilir (`{deactivated:true}`); açık oturum varsa 409                                                                                                                 |
| POST        | `/branches/:branchId/tables/:tableId/qr/rotate`  | `qr.manage`                   | Eski kodu iptal eder, yenisini üretir (144 bit rastgele)                                                                                                                                                           |
| POST        | `/branches/:branchId/tables/:tableId/transfer`   | `order.update`                | `{targetTableId}`; hedef boşsa açık oturum taşınır (`moved`), doluysa birleştirilir (`merged`): ödemesiz ve indirimsiz adisyon hedef adisyona katılır, diğerleri ayrı kalır (`separateChecks`). Açık hesap yok 409 |
| GET         | `/branches/:branchId/tables/:tableId/qr.png`     | `qr.manage`                   | 768 px PNG, hata düzeltme M                                                                                                                                                                                        |
| GET         | `/branches/:branchId/qr-sheet.pdf?tableIds=a,b`  | `qr.manage`                   | A4, sayfa başına 6 kesilebilir masa kartı; `tableIds` boşsa tüm aktif masalar                                                                                                                                      |
| GET         | `/public/qr/:token/menu`                         | herkese açık, IP başına 60/dk | Misafir menüsü: restoran, şube (açık mı), masa, kategoriler, şube fiyatlı ürünler. Geçersiz/iptal/pasif kod 404                                                                                                    |

### Abonelik (Faz 12)

| Yöntem      | Yol                                                | İzin                            | Açıklama                                                                                                                                                               |
| ----------- | -------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET         | `/subscription`                                    | `subscription.view`             | Abonelik, modüller, kullanım (şube/kullanıcı/masa), satıştaki paketler, faturalar, talepler                                                                            |
| POST        | `/subscription/change-requests`                    | `subscription.manage`           | `{planId, billingCycle, note?}`; bekleyen talep varken 409                                                                                                             |
| POST        | `/subscription/change-requests/:id/cancel`         | `subscription.manage`           | Bekleyen talebi geri çeker                                                                                                                                             |
| POST        | `/subscription/renewal`                            | `subscription.manage`           | `{cancelAtPeriodEnd}` dönem sonunda yenilemeyi durdurur/açar                                                                                                           |
| GET         | `/platform/billing/summary`                        | `platform.metrics.view`         | MRR, ARR, durum ve paket dağılımı, bekleyen talep, açık fatura, son 30 gün tahsilat                                                                                    |
| GET         | `/platform/subscriptions?status=&pending=&search=` | `platform.subscriptions.manage` | Restoranların abonelikleri                                                                                                                                             |
| GET / PATCH | `/platform/tenants/:id/subscription`               | `platform.subscriptions.manage` | Ayrıntı / değişiklik: `{planId?, billingCycle?, status?, trialEndsAt?, currentPeriodEnd?, cancelAtPeriodEnd?, featureOverrides?, reason}` (`null` override'ı kaldırır) |
| POST        | `/platform/change-requests/:id/decision`           | `platform.subscriptions.manage` | `{approve, note?}`; onay paketi hemen uygular                                                                                                                          |
| GET / PATCH | `/platform/plans/full`, `/platform/plans/:id`      | `platform.plans.manage`         | Paket fiyatı, deneme süresi, limit ve modüller                                                                                                                         |
| POST        | `/platform/tenants/:id/invoices`                   | `platform.subscriptions.manage` | `{periodStart, periodEnd, subtotalMinor, taxRatePercent, dueAt?, note?}` → `CSM-YYYY-000001`                                                                           |
| POST        | `/platform/invoices/:id/paid`                      | `platform.subscriptions.manage` | `{paymentMethod, reference, paidAt?}` havale vb. elle ödeme kaydı; aboneliği aktif eder ve uzatır                                                                      |
| POST        | `/platform/invoices/:id/void`                      | `platform.subscriptions.manage` | `{reason}`; fatura silinmez                                                                                                                                            |

Paket modülüne bağlı uç noktalar (mutfak, garson, kasa, stok, raporlar) pakette modül yoksa `403 {details.code: "module_not_in_plan"}`, abonelik aktif değilse `403 {details.code: "subscription_required"}` döner. `GET /auth/me` yanıtında `plan` alanı (paket, durum, modüller, deneme/dönem sonu) bulunur.

### Raporlar ve giderler (Faz 11)

| Yöntem | Yol                                                      | İzin                                                          | Açıklama                                                                                                                                                                                                                                                                                                                     |
| ------ | -------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/reports/financial?from=&to=&granularity=&branchId=`    | `report.financial`                                            | `granularity`: `day`/`week`/`month`; en fazla 366 gün. Gelir (tahsilat − iade, bahşiş ayrı), gider (tedarik + işletme), kâr, gıda maliyeti, fire, sipariş sayısı ve ortalama hesap, dönem serisi, ödeme yöntemi/kaynak kırılımı, en çok satanlar, saatlik yoğunluk. `branchId` yoksa kullanıcının yetkili olduğu tüm şubeler |
| GET    | `/expenses?from=&to=&branchId=&category=&includeVoided=` | `report.financial`                                            | Giderler, toplam ve kategori kırılımı (iptaller hariç)                                                                                                                                                                                                                                                                       |
| POST   | `/expenses`                                              | `expense.manage` (şube; `branchId: null` için işletme geneli) | `{branchId, category, description, amountMinor, incurredOn, supplierId?, reference?}`; gelecek tarih 400                                                                                                                                                                                                                     |
| POST   | `/expenses/:id/void`                                     | `expense.manage`                                              | `{reason}`; gider silinmez, iptal edilir; ikinci iptal 409                                                                                                                                                                                                                                                                   |

### Stok ve reçeteler (Faz 10)

| Yöntem     | Yol                                                | İzin                                            | Açıklama                                                                                                                                                                              |
| ---------- | -------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET        | `/suppliers`                                       | `stock.view`                                    | Tedarikçiler ve bağlı kart sayısı                                                                                                                                                     |
| POST/PATCH | `/suppliers`, `/suppliers/:id`                     | `supplier.manage` (işletme)                     | `{name, contactName?, phone?, email?, taxNumber?, notes?, isActive}`; aynı ad 409                                                                                                     |
| GET        | `/inventory-items?search=&includeInactive=`        | `stock.view`                                    | Stok kartları (reçetede kullanıldığı ürün sayısı)                                                                                                                                     |
| POST/PATCH | `/inventory-items`, `/inventory-items/:id`         | `stock.manage` (işletme)                        | `{name, unit, unitCostMinor, sku?, supplierId?, nutrition?, allergens?, isActive}`; hareketi/reçetesi olan kartın birimi değişmez (409)                                               |
| GET        | `/branches/:branchId/stock?filter=&search=`        | `stock.view` (şube)                             | Şube stoğu: miktar, kritik seviye, `level` (`ok`/`low`/`out`), değer; toplamlar ve şubenin düşüm ayarı                                                                                |
| PATCH      | `/branches/:branchId/stock/:itemId`                | `stock.manage` (şube)                           | `{minimumQuantity}`                                                                                                                                                                   |
| POST       | `/branches/:branchId/stock/movements`              | `stock.manage` (şube)                           | `type`: `purchase_in` (`quantity`, `unitCostMinor?`), `waste` (`quantity`, `note`), `manual_adjustment` (± `quantity`, `note`), `count` (`countedQuantity`). `idempotencyKey` zorunlu |
| POST       | `/branches/:branchId/stock/transfers`              | `stock.manage` (kaynak şube)                    | `{idempotencyKey, toBranchId, inventoryItemId, quantity}`; yetersiz stok 409                                                                                                          |
| GET        | `/branches/:branchId/stock/movements`              | `stock.view` (şube)                             | Hareket geçmişi (`inventoryItemId`, `type` filtresi; sipariş ve transfer karşı şubesi)                                                                                                |
| GET        | `/recipes`                                         | `stock.view`                                    | Ürünler, reçeteleri ve maliyetleri                                                                                                                                                    |
| GET / PUT  | `/products/:productId/recipe`                      | görüntüleme `stock.view`; kayıt `recipe.manage` | `{variantId?, items:[{inventoryItemId, quantity}], modifiers:[{modifierId, inventoryItemId, inventoryQuantity}]}`; boş `items` reçeteyi kaldırır                                      |
| GET        | `/products/:productId/recipe-nutrition?variantId=` | `stock.view`                                    | Reçeteden porsiyon başına besin değeri ve alerjenler; bir kalemde eksik olan besin `null` (kısmi toplam yok), `missing` besin verisi olmayan kartlar                                  |
| POST       | `/products/:productId/recipe-nutrition/apply`      | `product.edit`                                  | Hesaplananı ürün etiketine yazar (porsiyon başına); elle girilmiş alerjenler korunur. Reçete yoksa veya hiç besin verisi yoksa 409                                                    |
| GET        | `/suppliers/balances`                              | `report.financial`                              | Hareketi olan tedarikçilerin cari bakiyesi ve vadesi geçen borcu                                                                                                                      |
| GET        | `/suppliers/:id/ledger?includeVoided=`             | `report.financial`                              | Fatura/ödeme hareketleri (yeniden eskiye), yürüyen bakiye, toplamlar; ödemeler en eski vadeyi kapatır                                                                                 |
| POST       | `/suppliers/:id/transactions`                      | `expense.manage`                                | `{type: invoice\|payment, amountMinor, occurredOn, dueOn? (yalnız fatura), method? (yalnız ödeme), branchId?, reference?, description}`; ileri tarih 400                              |
| POST       | `/supplier-transactions/:id/void`                  | `expense.manage`                                | `{reason}`; kayıt silinmez (veritabanı tetikleyicisi), tekrar iptal 409                                                                                                               |

Stok düşümü şube ayarı `stockDeduction`'a göre (`on_accept`, `on_ready`, `on_payment`, `manual`) otomatik yapılır; iptal/ret edilen siparişin düşümü bir kez geri alınır. Hareketler silinemez ve değiştirilemez.

### Kasa ve ödemeler (Faz 9)

| Yöntem | Yol                                              | İzin                        | Açıklama                                                                                                                                                |
| ------ | ------------------------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/branches/:branchId/checks?status=open\|closed` | `check.view` (şube kapsamı) | `open`: açık / kısmen ödenmiş (tutarı > 0); `closed`: ödenmiş ve kapanmış. Kalan tutar ve serviste sipariş sayısı                                       |
| GET    | `/checks/:id`                                    | `check.view`                | Satırlar, indirim defteri, KDV oranına göre matrah/vergi, ödemeler ve iadeler                                                                           |
| POST   | `/checks/:id/discounts`                          | `check.discount`            | `{kind: "percent"\|"amount", value, reason}`; kalan tutarı aşarsa 409                                                                                   |
| POST   | `/checks/:id/discounts/:adjustmentId/reverse`    | `check.discount`            | Karşı kayıt (`discount_reversal`); bir indirim bir kez geri alınır (409)                                                                                |
| POST   | `/checks/:id/items/:itemId/void`                 | `check.manage`              | `{reason}`; satır iptal olarak kalır; ödenen yeni toplamı aşarsa 409                                                                                    |
| POST   | `/checks/:id/payments`                           | `payment.collect`           | `{idempotencyKey, method: "cash"\|"card_manual"\|"other", amountMinor, tipMinor?, tenderedMinor?, reference?}`. Kalanı aşarsa 409; nakit yetersizse 400 |
| POST   | `/payments/:id/refunds`                          | `payment.refund`            | `{idempotencyKey, amountMinor, reason}`; iade toplamı ödeme + bahşişi aşamaz (409)                                                                      |
| GET    | `/branches/:branchId/payments?date=YYYY-MM-DD`   | `payment.view`              | Günün ödemeleri (şube saat dilimi), adisyon ve masa bilgisiyle                                                                                          |
| GET    | `/branches/:branchId/day?date=YYYY-MM-DD`        | `payment.view`              | Gün özeti: yönteme göre tahsilat/iade, bahşiş, indirim, iptal satırı, siparişler, beklenen nakit, açık adisyon, gün sonu kaydı                          |
| POST   | `/branches/:branchId/day/close`                  | `day_end.close`             | `{date, countedCashMinor, note?}`; değiştirilemez kayıt; aynı gün 409, gelecek tarih 400                                                                |

Tüm yazma işlemleri denetim kaydına yazılır. Adisyon ödenip masadaki tüm siparişler servis edildiğinde (veya iptal edildiğinde) siparişler tamamlanır, adisyon ve masa oturumu kapanır, masa boşalır.

### Online ödeme (sanal POS)

Sağlayıcılar: `iyzico`, `paytr`, `sipay`, `garanti`. Ayrıntı: [PAYMENT_INTEGRATION.md](../PAYMENT_INTEGRATION.md).

| Yöntem   | Yol                                     | İzin                              | Açıklama                                                                                                                                   |
| -------- | --------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| GET      | `/payment-accounts`                     | `tenant.settings.manage`          | Hesaplar (anahtarlar asla dönmez), panelde girilecek bildirim adresleri (yalnızca gereken sağlayıcılar), HTTPS hazır mı, demo mu           |
| PUT      | `/payment-accounts`                     | `tenant.settings.manage`          | `{provider, isSandbox, credentials}`; sağlayıcıya göre alanlar. Kayıttan sonra hesap `pending` olur                                        |
| POST     | `/payment-accounts/:provider/test`      | `tenant.settings.manage`          | Anahtarları para çekmeden sağlayıcıda dener; `{ok, message}`                                                                               |
| POST     | `/payment-accounts/:provider/status`    | `tenant.settings.manage`          | `{status: active\|disabled}`; açmadan önce test yeniden çalışır, tek hesap açık kalır                                                      |
| GET      | `/public/qr/:token/payments?guestKey=`  | herkese açık                      | Misafirin ödeyebileceği adisyonlar ve açık sağlayıcı                                                                                       |
| POST     | `/public/qr/:token/payments`            | herkese açık, 6/dk                | Ödemeyi başlatır: `{paymentId, kind: redirect\|iframe\|form, url}`. `form` için tarayıcı `/odeme/:id?git=1` sayfasına gider                |
| GET      | `/public/payments/:id`                  | herkese açık                      | Sonuç sayfası verisi; bekleyen ödemede PayTR için `frameUrl`, banka için imzalı `form` (`{action, fields}`, banka dönüşünden sonra `null`) |
| POST/GET | `/public/payments/:provider/return/:id` | herkese açık (`sipay`, `garanti`) | Tarayıcının sağlayıcıdan dönüşü; imzalı sonuç işlenir, değilse sağlayıcıya sorulur; 303 ile sonuç sayfasına                                |
| POST     | `/public/payments/iyzico/return/:id`    | herkese açık                      | iyzico dönüşü (sonuç iyzico'ya sorulur)                                                                                                    |
| POST     | `/public/payments/iyzico/webhook`       | herkese açık                      | İmzalı bildirim yalnızca yeniden sorgu tetikler                                                                                            |
| POST     | `/public/payments/paytr/callback`       | herkese açık                      | İmzalı PayTR bildirimi; yanıt düz metin `OK`                                                                                               |

### Yazar kasa (ÖKC)

Ayrıntı ve köprü protokolü: [FISCAL_BRIDGE.md](../FISCAL_BRIDGE.md).

| Yöntem | Yol                                 | İzin                        | Açıklama                                                                                                     |
| ------ | ----------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET    | `/fiscal-devices`                   | `tenant.settings.manage`    | Marka listesi (`ready`) ve cihazlar (köprü durumu; anahtar asla dönmez)                                      |
| POST   | `/fiscal-devices`                   | `tenant.settings.manage`    | `{branchId, name, brand, model?, serialNo, connection: gmp3\|tsm, departments, isActive}`; aynı sicil no 409 |
| PUT    | `/fiscal-devices/:id`               | `tenant.settings.manage`    | Güncelleme; sonuçlanmamış fişi olan cihazın şubesi/sicil no'su değişmez (409)                                |
| POST   | `/fiscal-devices/:id/bridge-token`  | `tenant.settings.manage`    | Yeni köprü anahtarı `{token, hint}` (bir kez gösterilir, eskisi geçersiz olur)                               |
| POST   | `/fiscal-devices/:id/bridge-revoke` | `tenant.settings.manage`    | Köprü anahtarını iptal eder                                                                                  |
| GET    | `/checks/:id/fiscal`                | `check.view` (şube kapsamı) | Şubenin köprüsü eşlenmiş cihazları (`online`) ve adisyonun fişleri                                           |
| POST   | `/checks/:id/fiscal`                | `payment.collect`           | `{deviceId}`; tamamı ödenmiş adisyonu kuyruğa alır. Köprü çevrim dışı / sepet geçersiz 422, bekleyen fiş 409 |
| POST   | `/fiscal-receipts/:id/resolve`      | `payment.refund`            | Sonucu bilinmeyen fiş: `{outcome:"printed", fiscalNo}` ya da `{outcome:"failed"}`                            |
| POST   | `/fiscal-bridge/heartbeat`          | köprü anahtarı              | Köprü bildirimi                                                                                              |
| POST   | `/fiscal-bridge/jobs/claim`         | köprü anahtarı              | Sıradaki fiş (`200`) ya da `204`                                                                             |
| POST   | `/fiscal-bridge/jobs/:id/result`    | köprü anahtarı              | Basıldı / basılamadı sonucu                                                                                  |

### Garson ve servis (Faz 8)

| Yöntem | Yol                              | İzin                          | Açıklama                                                                                                                                                                                                          |
| ------ | -------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/branches/:branchId/service`    | `service.view` (şube kapsamı) | Masalar (durum, açık oturum, sipariş sayısı, hesap tutarı, hazır ürün ve çağrı sayısı), servis bekleyen ürünler, açık çağrılar                                                                                    |
| GET    | `/branches/:branchId/order-menu` | `order.create` (o şube)       | Garson/kasa için şube menüsü (şube fiyatı, varyant, ekstra, çıkarılabilir malzeme); QR menüyle aynı yapı, masa bilgisi yok                                                                                        |
| POST   | `/service/deliveries/actions`    | `service.process`             | `{action: "pickup"\|"serve", ids}` (en fazla 50). Hepsi aynı adıma uygun olmalı, yoksa toplu işlem 409 ile reddedilir; sipariş ve masa durumu ilerler                                                             |
| POST   | `/service/calls/:id/actions`     | `service.process`             | `{action: "acknowledge"\|"resolve"}`; tekrar 409                                                                                                                                                                  |
| POST   | `/public/qr/:token/calls`        | herkese açık, IP başına 6/dk  | `{guestKey, reason: "waiter"\|"bill"\|"pay_card"\|"pay_cash"\|"other", note?}`; `pay_card` garsondan POS cihazı, `pay_cash` nakit ödeme ister. Aynı masa ve nedenle açık çağrı varsa yenisi açılmaz, mevcut döner |
| GET    | `/public/qr/:token/calls`        | herkese açık, IP başına 60/dk | Masanın açık çağrıları (personel adı içermez)                                                                                                                                                                     |

### Mutfak — KDS (Faz 7)

| Yöntem | Yol                                      | İzin                          | Açıklama                                                                                                                                                    |
| ------ | ---------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/branches/:branchId/kitchen?stationId=` | `kitchen.view` (şube kapsamı) | Pano: istasyonlar, açık fişler, son 30 dk hazırlananlar, (`kitchen.process` varsa) onay bekleyen QR siparişleri. Şubede istasyon yoksa varsayılanlar açılır |
| POST   | `/kitchen/tickets/:id/start`             | `kitchen.process`             | Fişi hazırlamaya başlat; kalemler "hazırlanıyor", sipariş durumu ilerler. Başlamış fişte 409                                                                |
| POST   | `/kitchen/tickets/:id/ready`             | `kitchen.process`             | `{itemIds?}`: seçilen ya da kalan tüm kalemler hazır. Her kalem için garson teslim kaydı açılır; sipariş kısmi hazır / hazır olur. Zaten hazırsa 409        |
| GET    | `/branches/:branchId/stations`           | `kitchen.view`                | İstasyon listesi                                                                                                                                            |
| POST   | `/branches/:branchId/stations`           | `branch.manage`               | `{name, type, warnAfterMinutes, soundEnabled, isActive}`; aynı ad 409                                                                                       |
| PATCH  | `/branches/:branchId/stations/:id`       | `branch.manage`               | Güncelleme; son aktif istasyon pasifleştirilemez (409). Denetim kaydı yazılır                                                                               |

Yönlendirme: sipariş onaylandığında kalemler istasyon türüne göre aynı türdeki ilk aktif istasyona, karşılığı olmayan tür ilk aktif istasyona gider; her istasyon için bir fiş açılır. İptal/ret edilen siparişin açık fişleri de iptal olur.

### Siparişler (Faz 6)

| Yöntem | Yol                                        | İzin                                                                   | Açıklama                                                                                                                                                      |
| ------ | ------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/public/qr/:token/orders`                 | herkese açık, IP başına 10/dk                                          | Misafir siparişi. `idempotencyKey` (UUID) aynıysa aynı sipariş döner. Fiyat sunucuda hesaplanır; istemcinin gönderdiği fiyat yok sayılır. Şube kapalıyken 409 |
| GET    | `/public/qr/:token/orders?guestKey=`       | herkese açık, IP başına 60/dk                                          | Bu cihazın, masanın açık oturumundaki siparişleri (durum takibi)                                                                                              |
| GET    | `/branches/:branchId/orders?status=&page=` | `order.view` (şube kapsamı)                                            | `status`: `active` · `pending_acceptance` · `ready` · `closed` · `all`; yanıtta sekme sayıları (`counts`)                                                     |
| POST   | `/branches/:branchId/orders`               | `order.create` (o şube)                                                | Garson/kasa siparişi (`source`: `waiter`/`pos`, `tableId` null olabilir); otomatik onaylanır                                                                  |
| GET    | `/orders/:id`                              | `order.view`                                                           | Kalemler (fiyat/KDV anlık görüntüsü, ekstralar, çıkarılan malzemeler, alerjenler) ve durum geçmişi                                                            |
| POST   | `/orders/:id/actions`                      | onay/ret: `kitchen.process` veya `order.update`; iptal: `order.cancel` | `{action:"accept"}`, `{action:"reject"\|"cancel", reason}`. Durum makinesi dışı geçiş 409; ret/iptalde adisyon satırları düşülür ve denetim kaydı yazılır     |

Sipariş kalemi doğrulaması: ürün aktif, kategorisi görünür ve şubede satışta olmalı; tükenmiş ürün 409; varyantlı üründe varyant zorunlu; ekstra seçimleri grubun en az/en fazla kuralına uymalı ve ürüne bağlı gruptan olmalı; yalnızca "çıkarılabilir" işaretli malzeme çıkarılabilir. Hata yanıtında `details[0].path` hatalı satırı gösterir (`items.0.modifierIds`).

### Tanıtım sitesi (Faz 13)

| Yöntem | Yol                           | İzin                      | Açıklama                                                                                                                     |
| ------ | ----------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/public/plans`               | herkese açık, IP 120/dk   | Satıştaki aktif paketler (fiyat, deneme, limit, modül)                                                                       |
| POST   | `/public/demo-requests`       | herkese açık, IP 5/saat   | `{fullName, companyName, email, phone?, branchCount?, message?, kvkkConsent:true}`; bot tuzağı `website` doluysa kaydedilmez |
| GET    | `/platform/demo-requests`     | `platform.tenants.manage` | `?status=&page=&pageSize=`                                                                                                   |
| PATCH  | `/platform/demo-requests/:id` | `platform.tenants.manage` | `{status}`; denetim kaydı                                                                                                    |

### Kampanyalar

| Yöntem    | Yol                            | İzin                     | Açıklama                                                                                                                                   |
| --------- | ------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| GET       | `/campaigns`                   | `menu.view`              | Kampanyalar; `activeNow` şube saatine göre                                                                                                 |
| POST, PUT | `/campaigns`, `/campaigns/:id` | `product.edit` (işletme) | `kind`: `percent` (1–90) veya `fixed_price` (yalnız seçeneksiz ürün); gün, saat, tarih, şube. En düşük fiyat geçerli, ekstralar indirimsiz |
| POST      | `/checks/:id/customer`         | `payment.collect`        | `{customerId}` veya `null`; açık adisyonun siparişlerini müşteriye bağlar                                                                  |

`GET /customers/:id` yanıtında `stats`, `GET /reports/financial` yanıtında `byStaff` bulunur.

### Online sipariş platformları (`module.integrations`)

| Yöntem | Yol                                    | İzin                            | Açıklama                                                                                                                                         |
| ------ | -------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/delivery/board?branchId=`            | `order.view`                    | Kanallar, aktif platform siparişleri, son 24 saat                                                                                                |
| GET    | `/delivery/channels`                   | `order.view`                    | Kanal listesi (API bilgileri hiçbir zaman dönmez, yalnızca `hasCredentials`)                                                                     |
| POST   | `/delivery/channels`                   | `delivery.manage`               | `{branchId, provider, externalStoreId, autoAccept, commissionBps, credentials?}`; webhook anahtarı yanıtta bir kez döner; aynı şube+platform 409 |
| PATCH  | `/delivery/channels/:id`               | `delivery.manage`               | Mağaza kodu, otomatik kabul, komisyon, `status` (`active`/`disabled`), `credentials` (`null` siler)                                              |
| POST   | `/delivery/channels/:id/rotate-secret` | `delivery.manage`               | Yeni webhook anahtarı; eskisi hemen geçersiz                                                                                                     |
| GET    | `/delivery/channels/:id/mappings`      | `order.view`                    | Platform ürün kodu → menü ürünü/varyant                                                                                                          |
| PUT    | `/delivery/channels/:id/mappings`      | `delivery.manage`               | Eşleştirmenin tamamını değiştirir; varyantlı üründe varyant zorunlu                                                                              |
| POST   | `/delivery/channels/:id/orders`        | `order.create`                  | Tabletteki siparişin elle girilmesi; aynı platform sipariş no 409                                                                                |
| POST   | `/delivery/orders/:id/accept`          | `order.update`                  | Kabul → mutfak; platform bildirimi sıraya                                                                                                        |
| POST   | `/delivery/orders/:id/reject`          | `order.cancel`                  | `{reason}`; onaydan önce ret, sonra iptal; stok iadesi                                                                                           |
| POST   | `/delivery/orders/:id/handoff`         | `order.update`                  | Yalnızca hazır sipariş; platform ön ödemesi (`online`) kaydedilir, sipariş tamamlanır                                                            |
| POST   | `/webhooks/delivery/:channelId`        | herkese açık, imzalı, IP 120/dk | `order.created` / `order.cancelled`; imza ve biçim için `docs/DELIVERY_INTEGRATION.md`. Eşleşmeyen ürün 422, kapalı kanal 503                    |

### Platform (`/platform`)

| Yöntem     | Yol                                                          | İzin                                      | Açıklama                                                                                 |
| ---------- | ------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| GET        | `/platform/plans`                                            | `platform.tenants.manage`                 | Aktif paketler                                                                           |
| GET        | `/platform/tenants`                                          | `platform.tenants.manage`                 | İşletmeler, abonelik, şube/kullanıcı sayıları                                            |
| POST       | `/platform/tenants`                                          | `platform.tenants.manage`                 | İşletme + ilk şube + deneme aboneliği + sahip daveti                                     |
| POST       | `/platform/tenants/:id/suspend`, `/reactivate`               | `platform.tenants.manage`                 | Askıya alma tüm oturumları kapatır                                                       |
| GET        | `/platform/metrics`                                          | `platform.metrics.view`                   | Kiracı durumları, şube/kullanıcı sayıları, 12 aylık yeni kiracı serisi                   |
| GET        | `/platform/tenants?search=&status=&page=`                    | `platform.tenants.manage`                 | Sayfalı liste                                                                            |
| GET, PATCH | `/platform/tenants/:id`                                      | `platform.tenants.manage`                 | Detay (sahipler, platform işlemleri) / ad ve unvan                                       |
| POST       | `/platform/tenants/:id/owners/:userId/invitation-link`       | `platform.tenants.manage`                 | Kabul edilmemiş sahip davetini yeniler                                                   |
| GET        | `/platform/audit-logs?tenantId=&platformOnly=&action=&page=` | `platform.tenants.manage`                 | Tüm denetim kayıtları                                                                    |
| GET        | `/platform/support-access`                                   | `platform.support_access`                 | Tüm destek erişimi talepleri                                                             |
| POST       | `/platform/tenants/:id/support-access`                       | `platform.support_access`                 | Süreli erişim talebi (1–72 saat, gerekçe zorunlu); kiracı yöneticilerine bildirim        |
| POST       | `/platform/support-access/:id/cancel`                        | `platform.support_access`                 | Bekleyen talebi iptal eder / açık erişimi sonlandırır                                    |
| GET        | `/platform/tenants/:id/support/overview`                     | `platform.support_access` + onaylı erişim | Salt okunur özet; her çağrı kiracının denetim kaydına `support_access.data_viewed` yazar |

Sonraki fazlarda eklenen her uç nokta bu tablolara ve Swagger'a eklenir.
