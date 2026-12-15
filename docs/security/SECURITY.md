# CosmosPos — Güvenlik

Güvenlik, görsel tasarımdan önceliklidir. Bu doküman **uygulanmış** önlemleri ve **planlanan** önlemleri ayrı ayrı listeler; uygulanmamış bir önlem uygulanmış gibi gösterilmez.

## 1. Durum özeti

| Kontrol                                               | Durum          | Nerede                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ortam değişkeni doğrulama (fail-fast)                 | ✅ Faz 1       | `packages/validation/src/env.ts` — JWT ve şifreleme anahtarı her ortamda zorunlu; üretimde `COOKIE_SECURE`, Redis zorunlu, wildcard CORS yasak                                                                                                                                                                           |
| Güvenlik başlıkları                                   | ✅ Faz 1       | API: `helmet` (CSP, nosniff, HSTS…); Web: `next.config.ts` başlıkları, `X-Powered-By` kapalı                                                                                                                                                                                                                             |
| CORS allowlist                                        | ✅ Faz 1       | `CORS_ORIGINS`; izin verilmeyen origin'e başlık dönmez (test)                                                                                                                                                                                                                                                            |
| Hata mesajı sızıntısı önleme                          | ✅ Faz 1       | `HttpExceptionFilter` — 500'lerde iç mesaj/stack istemciye gitmez (test)                                                                                                                                                                                                                                                 |
| İstek kimliği                                         | ✅ Faz 1       | `X-Request-Id`, yalnızca güvenli formatlı gelen değer kabul edilir (test)                                                                                                                                                                                                                                                |
| SQL injection                                         | ✅             | Prisma parametreli sorgular; ham SQL yalnızca tagged template (`$queryRaw\`...\``)                                                                                                                                                                                                                                       |
| Finansal kayıtların değiştirilemezliği                | ✅ Faz 1       | PostgreSQL trigger'ları (bkz. `DATABASE.md` §2) (test)                                                                                                                                                                                                                                                                   |
| Para bütünlüğü                                        | ✅ Faz 1       | Tam sayı kuruş, CHECK kısıtları, idempotency key unique (test)                                                                                                                                                                                                                                                           |
| QR token                                              | ✅ Faz 1       | 192 bit rastgele, base64url, masa başına tek aktif, yenilenebilir (test)                                                                                                                                                                                                                                                 |
| Varsayılan parola yok                                 | ✅ Faz 1       | Seed kullanıcıları `invited` durumunda, parolasız (test)                                                                                                                                                                                                                                                                 |
| Parola hashleme                                       | ✅ Faz 2       | Argon2id (Node yerleşik `crypto.argon2`, m=19 MiB, t=2, p=1), PHC formatı, parametre yükseltmede şeffaf yeniden hash — `apps/api/src/security/password.ts` (test)                                                                                                                                                        |
| Parola politikası                                     | ✅ Faz 2       | 8–128 karakter, karmaşıklık kuralı yok (NIST 800-63B); kolay tahmin edilen şifreler yerel kurallarla reddedilir (Faz 14, test); dış sızıntı servisine veri gönderilmez                                                                                                                                                   |
| Kullanıcı sayımı (enumeration) önleme                 | ✅ Faz 2       | Bilinmeyen e-posta, yanlış parola ve kilitli hesap aynı mesaj ve sahte hash doğrulamasıyla aynı süreyi alır (test)                                                                                                                                                                                                       |
| Hesap kilitleme                                       | ✅ Faz 2       | 5 hatalı denemede 15 dk; kilitliyken doğru parola da reddedilir; `auth.account_locked` denetim kaydı (test)                                                                                                                                                                                                              |
| Access token                                          | ✅ Faz 2       | HS256 JWT, 15 dk, `iss`/`aud`/`alg` sabit; yalnızca bellekte tutulur (localStorage yok). İptal oturum satırı üzerinden her istekte kontrol edilir (test)                                                                                                                                                                 |
| Refresh token rotasyonu + yeniden kullanım tespiti    | ✅ Faz 2       | 256 bit opak token, yalnızca SHA-256 hash saklanır; her yenilemede yeni token; döndürülmüş token tekrar gelirse tüm aile iptal (test). Sekmeler arası eşzamanlı yenileme Web Locks ile sıralanır                                                                                                                         |
| Refresh cookie                                        | ✅ Faz 2       | `HttpOnly; SameSite=Strict; Path=/api/v1/auth`; üretimde `Secure` zorunlu (`COOKIE_SECURE`) (test)                                                                                                                                                                                                                       |
| CSRF                                                  | ✅ Faz 2       | Cookie kullanan uçlar (`/auth/refresh`, `/auth/logout`) `X-Requested-With: cosmospos` başlığı ister ve `Origin` izin listesinde olmalı; diğer uçlar `Authorization` başlığıyla çalışır (test)                                                                                                                            |
| İki adımlı doğrulama (TOTP)                           | ✅ Faz 2       | RFC 6238; tüm kullanıcılar için isteğe bağlı (platform yöneticileri dahil; 2026-12-15 itibarıyla zorunlu değil, platform sahibinin kararı). Sır AES-256-GCM ile şifreli (`DATA_ENCRYPTION_KEY`), aynı kod iki kez kabul edilmez, meydan okuma 5 yanlış denemede yanar, 10 tek kullanımlık kurtarma kodu (hash'li) (test) |
| Davet / parola sıfırlama bağlantıları                 | ✅ Faz 2       | 256 bit tek kullanımlık token, yalnızca hash saklanır, bağlantıda URL fragment'ında (`#token=`) taşınır, okunduktan sonra adres çubuğundan silinir; davet 7 gün, sıfırlama 1 saat; sıfırlama tüm oturumları kapatır (test)                                                                                               |
| RBAC guard'ları                                       | ✅ Faz 2       | Global `AuthGuard` + `@RequirePermissions`; izinler her istekte veritabanından, şube bazlı (test). Katalog: `PERMISSIONS.md`                                                                                                                                                                                             |
| Yetki yükseltme engeli                                | ✅ Faz 2       | Sahip olunmayan izni içeren rol atanamaz/oluşturulamaz; üst yetkili kullanıcı yönetilemez/sıfırlanamaz; kendi rolü değiştirilemez; son sahip korunur (test)                                                                                                                                                              |
| Tenant izolasyonu: uygulama filtresi + PostgreSQL RLS | ✅ Faz 2       | Uygulama `cosmospos_app` rolüyle bağlanır (sahip değil, `NOBYPASSRLS`); `withTenant` işlem başına `app.tenant_id` ayarlar, bağlam yoksa kiracı tabloları boş döner. Başka kiracının kaydı 404 (test)                                                                                                                     |
| Askıya alınan kiracı                                  | ✅ Faz 2       | Tüm oturumlar anında iptal, giriş ve yenileme reddedilir (test)                                                                                                                                                                                                                                                          |
| Rate limiting                                         | ✅ Faz 2       | IP başına genel limit + giriş (hesap+IP 10/dk, IP 30/dk), 2FA, bağlantı ve PIN uçlarına özel limit; Redis (üretimde zorunlu), geliştirmede bellek içi. QR menü sipariş ve demo formu limitleri ilgili fazlarda (test)                                                                                                    |
| Personel PIN                                          | ✅ Faz 2 (API) | 4–6 hane, Argon2id, 5 hatada 15 dk kilit; yalnızca oturum açık cihazda ve kiracı/şube kapsamında doğrulanır (test). Hızlı kullanıcı değiştirme arayüzü Faz 7/9                                                                                                                                                           |
| Güvenli dosya yükleme                                 | ⏳ Faz 4       | MIME + magic byte kontrolü, boyut limiti, yeniden kodlama, S3'te özel bucket + imzalı URL                                                                                                                                                                                                                                |
| Webhook imza doğrulama + idempotency                  | ⏳ Faz 9       | `webhook_events (provider, event_id)` unique hazır                                                                                                                                                                                                                                                                       |
| Entegrasyon sırlarının şifrelenmesi                   | ⏳ Faz 9       | `integrations.encrypted_secret` (AES-256-GCM, anahtar secret manager'da)                                                                                                                                                                                                                                                 |
| Denetim kaydı                                         | ✅ Faz 2       | `audit_logs` append-only (trigger); giriş/başarısız giriş/kilit/2FA/oturum/parola/davet/rol/şube/kiracı işlemleri IP, user agent ve request id ile yazılır; kiracı yalnızca kendi kayıtlarını görür (test)                                                                                                               |
| Kontrollü destek erişimi (OI-27)                      | ✅ Faz 3       | Platform yöneticisi kiracı verisini varsayılan olarak göremez; kiracının onayladığı 1–72 saatlik, salt okunur izinle görür. Kiracı süreyi kısaltabilir, istediği an geri alabilir; her görüntüleme kiracının denetim kaydına `support_access.data_viewed` olarak yazılır (test)                                          |
| Müşteri verisi silme                                  | ✅ Faz 3       | Silme = anonimleştirme (ad, telefon, e-posta, not temizlenir); denetim kaydına kişisel veri yazılmaz (test)                                                                                                                                                                                                              |
| Yedekleme                                             | ✅ Faz 14      | Yedek ve geri yükleme tatbikatı: `DEPLOYMENT.md` §5                                                                                                                                                                                                                                                                      |

## 2. Sırlar (secret management)

- Kod deposunda gerçek anahtar yoktur. `.env` git'e girmez; şablon `.env.example`.
- `docker-compose.yml` içindeki parolalar yalnızca **yerel geliştirme** içindir ve öyle etiketlenmiştir.
- Üretimde sırlar barındırma sağlayıcısının secret manager'ından ortam değişkeni olarak verilir.
- `JWT_ACCESS_SECRET` değişirse tüm access token'lar geçersiz olur (kullanıcılar refresh ile yeni token alır). `DATA_ENCRYPTION_KEY` değişirse kayıtlı TOTP sırları çözülemez: anahtar rotasyonu için yeniden şifreleme betiği Faz 14'te eklenecek; o zamana kadar anahtar **değiştirilmemelidir**.
- E-posta sağlayıcısı yok (OI-04): davet ve sıfırlama bağlantıları yetkili yöneticiye gösterilir ya da `npm run auth:link -w @cosmospos/api -- <e-posta>` ile sunucuda üretilir. Bağlantılar güvenli kanaldan iletilmelidir.

## 3. Veritabanı rolleri

| Rol                                         | Kullanan                           | Yetki                                                                                                                                                        |
| ------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sahip / migrator (`DATABASE_MIGRATION_URL`) | migration job'u, seed, `auth:link` | DDL; RLS zorlanmadığı (`ENABLE`, `FORCE` değil) için kiracı filtresi uygulanmaz. Uygulama çalışma zamanında **kullanılmaz**                                  |
| `cosmospos_app` (`DATABASE_URL`)            | API                                | `SELECT, INSERT, UPDATE, DELETE`; **TRUNCATE yok, DDL yok**, `_prisma_migrations` erişimi yok, `NOSUPERUSER NOBYPASSRLS`. RLS politikaları bu role uygulanır |
| `cosmospos_readonly`                        | raporlama replikası                | ⏳ Faz 14                                                                                                                                                    |

Migration, `cosmospos_app` rolü yoksa onu `NOLOGIN` olarak oluşturur ve yetkileri verir; parola ve `LOGIN` operatör tarafından ayarlanır (yerelde `npm run db:start`, Docker'da `postgres-init.sql`, CI'da iş akışı adımı).

**RLS politikası:** `tenant_id` sütunu olan her tabloda `cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()`. `tenant_id`'si olmayan alt tablolara (ör. `order_item_modifiers`, `check_items`) yalnızca kiracı kapsamlı üst kayıt üzerinden erişilir. `roles` tablosunda sistem rolleri (tenant_id NULL) okunabilir ama yalnızca sistem bağlamında yazılabilir. `withSystem` (RLS bypass) yalnızca kimlik doğrulama aramaları ve platform yönetimi için kullanılır.

**Bilinen ödünleşim:** refresh token rotasyonu katıdır: yeni token'ı taşıyan yanıt ağda kaybolursa bir sonraki yenileme "yeniden kullanım" sayılır ve kullanıcı tekrar giriş yapar. Güvenlik lehine bilinçli tercihtir.

## 4. Kart verisi

CosmosPos kart numarası (PAN), CVV veya son kullanma tarihi **saklamaz, işlemez, loglamaz**. Online ödemede kullanıcı ödeme kuruluşunun güvenli sayfasına yönlendirilir. `payment_transactions.response` yalnızca sanitize edilmiş sağlayıcı yanıtı tutar.

## 5. Dependency audit

Faz 1 itibarıyla `npm audit --omit=dev` 3 "high" bulgu raporluyor; hepsi aynı zincir: `prisma` CLI → `@prisma/config` → `effect` (Schema.TemplateLiteral ReDoS). Prisma CLI yalnızca geliştirme/migration aracıdır, API çalışma zamanına girmez (çalışma zamanı imajında yer almaz). `@nestjs/cli` → `minimatch` bulgusu da yalnızca geliştirme aracıdır. Prisma'nın düzeltilmiş sürümü yayımlandığında güncellenecek. CI bu kontrolü uyarı olarak çalıştırır.

## 6. Mevzuat (bilgi amaçlı, hukuki görüş değildir)

| Alan         | Teknik hazırlık                                                                                                  | Gerekli dış karar                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| KVKK         | Müşteri tablosunda aydınlatma/onay zaman damgaları; QR misafiri için kişisel veri toplanmaz (`guest_key` anonim) | Aydınlatma metni, VERBİS, saklama süreleri, yurt dışı aktarım — hukuk danışmanı |
| Ödeme        | Lisanslı ödeme kuruluşu üzerinden, kart verisine dokunmadan                                                      | Ödeme kuruluşu seçimi ve sözleşmesi                                             |
| Mali mevzuat | Adisyon/ön bilgi fişi ile mali belge ayrımı tasarımda korunur                                                    | e-Arşiv/ÖKC gereklilikleri — mali müşavir                                       |

CosmosPos hukuki uyumluluk garantisi vermez.

## 7. Güvenlik açığı bildirimi

Güvenlik açıkları Galaxy's Code'a özel kanaldan bildirilmelidir (iletişim adresi yayın öncesi belirlenecek). Açık issue olarak paylaşılmamalıdır.

## 8. Dosya yükleme (Faz 4)

- Dosya türü istemcinin bildirdiği ad/Content-Type'a göre değil, içeriğin ilk baytlarına göre belirlenir; yalnızca JPEG, PNG, WebP. SVG ve diğer biçimler reddedilir.
- Her görsel sharp ile çözülüp yeniden kodlanır (WebP); piksel sınırı 40 MP (sıkıştırma bombası koruması); EXIF/GPS, XMP, ICC dahil meta veri silinir.
- İstek sınırı 5 MB (multer, bellek içi; tek dosya, ek alan yok). CSV için 2 MB / 1000 satır.
- Depolama anahtarı sunucuda rastgele üretilir (128 bit); istemci dosya yolunu belirleyemez; yol geçişi (path traversal) desen kontrolü ve kök dizin kontrolüyle engellenir.
- `/media` yalnızca `is_public` işaretli dosyaları sunar; yanıtlar `nosniff`, `Content-Security-Policy: default-src 'none'`.
- CSV dışa aktarmada `= + - @` ile başlayan hücreler önüne `'` eklenerek formül enjeksiyonu engellenir.

## 9. QR kodlar ve misafir menüsü (Faz 5)

- QR bağlantısındaki belirteç 18 bayt (144 bit) kriptografik rastgele değerdir; tahmin edilemez ve masa/kiracı kimliği içermez.
- Belirteç tek başına yalnızca **bir** kiracının **bir** şubesinin **bir** masasına çözülür; menü verisi o kiracının RLS kapsamında okunur. Başka kiracının verisine erişim yolu yoktur.
- Geçersiz, iptal edilmiş, pasif masaya ait veya askıdaki işletmeye ait kodlar aynı 404 yanıtını alır (geçerli kodlar için ipucu sızdırılmaz). Biçimsiz belirteç 400.
- Misafir uç noktası IP başına dakikada 60 istekle sınırlıdır; sayfa `noindex` olarak işaretlenir.
- Kod yenilendiğinde eski kod anında geçersizdir (kopyalanan/fotoğraflanan kartlara karşı). Masa başına aynı anda en fazla bir aktif kod veritabanı kısıtıyla garanti edilir.
- PNG/PDF çıktıları yetki ister (`qr.manage`) ve önbelleğe alınmaz (`Cache-Control: no-store`).

## Faz 14 denetimi

`apps/api/test/security.int-spec.ts` OpenAPI'deki her uç noktayı dolaşır: oturumsuz istek 401, restoran sahibine platform uçları 403, yetkisiz personel hiçbir yazma ucunda başarı veya 500 almaz; her kiracı tablosunda RLS ve politika vardır.

- **CSP:** istek başına nonce'lı `script-src` (`apps/web/src/proxy.ts`); bu nedenle tüm sayfalar istek anında üretilir. `style-src` satır içi stile izin verir.
- **İstek limitleri:** restorandaki herkes aynı IP'yi kullandığı için QR limitleri masa başınadır; IP toplamı dakikada 3000.
- **Yapılmadı:** OWASP ZAP taraması, bağımsız sızma testi, şifreleme anahtarı rotasyonu.
