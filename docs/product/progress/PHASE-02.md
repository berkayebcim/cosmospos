# Faz 2 — İlerleme Raporu

**Kapsam:** Kimlik doğrulama, oturum, kiracı izolasyonu (RLS), rol/izin, yönetim API'leri · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

Hepsi bu makinede, gerçek PostgreSQL 18.7'ye karşı çalıştırıldı. API, testlerde de çalışma zamanında da RLS'e tabi `cosmospos_app` rolüyle bağlanır.

| Kontrol                  | Komut                                                    | Sonuç                                                                               |
| ------------------------ | -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Format                   | `npm run format:check`                                   | ✅                                                                                  |
| Lint                     | `npm run lint` (`--max-warnings=0`)                      | ✅ 0 sorun                                                                          |
| TypeScript               | `npm run typecheck`                                      | ✅                                                                                  |
| Migration uygulama       | `prisma migrate deploy` (6 migration)                    | ✅                                                                                  |
| Migration ↔ şema sapması | `prisma migrate diff --exit-code`                        | ✅ fark yok                                                                         |
| Testler                  | `npm test`                                               | ✅ 107/107 (shared 18, validation 9, api birim 13, api entegrasyon 59, web 8)       |
| Build                    | `npm run build`                                          | ✅ (web: `/`, `/login`, `/accept-invite`, `/reset-password`, `/account`, `/status`) |
| Canlı uçtan uca          | Tarayıcıda davet → parola → giriş → hesap → 2FA kurulumu | ✅ masaüstü ve mobil genişlikte; sayfa yenilemede oturum refresh cookie ile sürüyor |

Docker compose ve GitHub Actions bu makinede çalıştırılmadı (Docker yok); yapılandırmaları yeni rol ve sırlar için güncellendi.

## Tamamlanan işler

- **Kimlik doğrulama:** Argon2id (Node yerleşik), zamanlama eşitleyici sahte doğrulama, 5 hatada 15 dk kilit; 15 dk JWT access token; opak, hash'li, 14 gün kayan refresh token (`HttpOnly`, `SameSite=Strict`, `/api/v1/auth` yolu); rotasyon ve yeniden kullanımda tüm ailenin iptali; CSRF başlığı + Origin allowlist.
- **2FA:** RFC 6238 TOTP, ±1 adım, tekrar kullanım engeli, AES-256-GCM ile şifreli sır, 10 kurtarma kodu; platform yöneticileri için zorunlu (ilk girişte kurulum), diğerleri için isteğe bağlı; 5 dk / 5 denemelik meydan okuma token'ı.
- **Tek kullanımlık bağlantılar:** davet (7 gün), parola sıfırlama (1 saat); token URL fragment'ında, veritabanında yalnızca hash. E-posta sağlayıcısı olmadığından bağlantı yöneticinin yanıtında veya `npm run auth:link` ile verilir.
- **Kiracı izolasyonu:** tüm kiracı tablolarında RLS politikası, sahip olmayan `cosmospos_app` rolü, işlem başına `app.tenant_id`; bağlam yoksa boş sonuç (fail-closed). Uygulama katmanı da her sorguda `tenantId` filtreler (iki katman).
- **Yetkilendirme:** her istekte oturum, kullanıcı, kiracı durumu ve izinlerin veritabanından okunması (pasifleştirme/askıya alma anında etkili); şube kapsamlı izinler; yetki yükseltme engeli; kendini değiştirme ve son sahip koruması; başka kiracının kaynakları 404.
- **Uç noktalar:** auth (giriş, MFA, refresh, çıkış, oturumlar, davet, sıfırlama, parola, `me`), şubeler, kullanıcılar/davetler/rol atama, özel roller, denetim kayıtları, personel PIN, platform işletme oluşturma ve askıya alma.
- **Paket limitleri:** şube ve kullanıcı limitleri, kiracıya özel override, advisory lock ile yarış koşulu engeli.
- **Rate limit:** IP başına global, giriş için e-posta+IP ve IP; bellek veya Redis deposu.
- **Denetim kaydı:** giriş başarısı/başarısızlığı, kilitleme, rol/kullanıcı/şube değişiklikleri, platform işlemleri.
- **Web:** giriş (kimlik bilgisi, 2FA, zorunlu kurulum, kurtarma kodu adımları), davet kabul, parola sıfırlama, hesap sayfası; access token yalnızca bellekte, sekmeler arası tek uçuşlu refresh (`navigator.locks`), açık yönlendirme engeli, yerel QR üretimi.

## Alınan profesyonel kararlar

| Karar                                                   | Gerekçe                                                                                                    |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Prisma extension yerine açık `withTenant(tenantId, tx)` | Bağlam her işlemde görünür; havuzdaki bağlantıya ayar sızmaz (`set_config(..., true)`); RLS asıl güvence   |
| RLS `ENABLE` (FORCE değil) + ayrı uygulama rolü         | Migration/seed sahip rolüyle çalışabilir; uygulama rolü politikadan kaçamaz                                |
| Refresh token opak + hash (JWT değil)                   | Sunucuda iptal edilebilir, `JWT_REFRESH_SECRET` gereksiz                                                   |
| Yeniden kullanımda katı aile iptali                     | Çalınmış token tespiti; bedeli: çok nadir ağ yarışında kullanıcının yeniden giriş yapması (SECURITY.md §3) |
| İzinlerin her istekte DB'den okunması                   | Rol değişikliği/pasifleştirme anında etkili; maliyet küçük, Faz 14'te önbellek değerlendirilecek           |
| Şube müdürüne `kitchen.process`, `service.process`      | Yetki yükseltme kuralı, müdürün garson/mutfak personeli davet etmesini engelliyordu                        |

## Ertelenenler (kapsam küçültme değil, yer değiştirme)

| Konu                                  | Yeni faz | Neden                                                                                    |
| ------------------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| Personel kartı CRUD'u (`employees`)   | 3        | Personel/vardiya ekranlarıyla birlikte; Faz 2'de yalnızca PIN API'si                     |
| OI-27 kontrollü destek erişimi        | 3        | Kiracı sahibinin izin ekranı gerekiyor; şimdilik platform admin kiracı verisine erişemez |
| PIN ile hızlı kullanıcı değiştirme UI | 7 / 9    | KDS ve POS kabuklarının parçası                                                          |
| Self-servis "parolamı unuttum"        | OI-04    | E-posta sağlayıcısı seçilmeden kullanıcıya bağlantı ulaştırılamaz                        |
| `DATA_ENCRYPTION_KEY` rotasyonu       | 14       | Anahtar sürümlemesi gerekiyor                                                            |

## Canlı testte bulunan ve düzeltilen hatalar

- **Davet token'ı kayboluyordu:** React StrictMode'daki çift efekt, hash'i ikinci okumadan önce temizliyordu → token ref'te tutuluyor.
- **API hiç dinlemeye başlamıyordu:** `REDIS_URL` tanımlı ama Redis çalışmıyordu, istemci sonsuz yeniden deniyordu → bağlantı zaman aşımı; geliştirmede bellek deposuna geri düşme, üretimde hata. `.env.example`'da `REDIS_URL` artık boş.
- **2FA kutusu yalnızca ilk rakamı alıyordu:** otomatik doldurma/yapıştırmada tüm kod tek kutuya geliyordu → kod kutulara dağıtılıyor.

## Bilinen sınırlamalar

- Web ve API aynı sitede olmalı (`SameSite=Strict` cookie); farklı sitelerde giriş çalışmaz.
- Tasarım geçici: Faz 3 tasarım sistemi ve logo sistemi gelene kadar auth ekranları minimal ama erişilebilir.
- Docker compose ve CI iş akışı yerelde çalıştırılmadı.

## Sıradaki: Faz 3

Tasarım sistemi, logo sistemi, uygulama kabukları, platform paneli, şube/personel/vardiya/rol ekranları ve Faz 2'den devreden personel CRUD'u ile OI-27.
