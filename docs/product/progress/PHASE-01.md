# Faz 1 — İlerleme Raporu

**Kapsam:** Proje altyapısı, monorepo, Docker, veritabanı · **Tarih:** 2026-12-08 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

Hepsi bu makinede, gerçek PostgreSQL 18.7'ye karşı çalıştırıldı.

| Kontrol                  | Komut                                                                     | Sonuç                                                                      |
| ------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Format                   | `npm run format:check`                                                    | ✅                                                                         |
| Lint                     | `npm run lint` (50 dosya, `--max-warnings=0`)                             | ✅ 0 sorun                                                                 |
| TypeScript               | `npm run typecheck` (7 workspace)                                         | ✅                                                                         |
| Migration uygulama       | `prisma migrate deploy` (3 migration)                                     | ✅                                                                         |
| Migration ↔ şema sapması | `prisma migrate diff --exit-code`                                         | ✅ fark yok                                                                |
| Testler                  | `npm test`                                                                | ✅ 60/60 (shared 18, validation 8, api birim 5, api entegrasyon 26, web 3) |
| Build                    | `npm run build` (paketler, Nest, Next)                                    | ✅                                                                         |
| Canlı uçtan uca          | API + Web birlikte; `/status` sayfası canlı API ve DB durumunu gösteriyor | ✅                                                                         |

## Tamamlanan işler

- Monorepo (npm workspaces), ortak TypeScript/ESLint/Prettier yapılandırması.
- 60 tablo / 41 enum içeren tam veritabanı şeması (sonraki fazların tamamını kapsar) + ERD.
- Veritabanı seviyesinde iş kuralları: finansal ve denetim tablolarının silinemezliği/değiştirilemezliği, tek aktif QR, tek açık masa oturumu, para/vergi/miktar CHECK'leri.
- İdempotent seed: referans veriler + açıkça işaretli demo kiracı.
- NestJS API iskeleti: ortam doğrulama, health, güvenlik başlıkları, CORS, hata formatı, request id, Swagger.
- Next.js iskeleti: tasarım token'ları (açık/koyu, reduced-motion), Inter, sistem durumu sayfası.
- Docker imajları, docker-compose, Docker'sız gömülü PostgreSQL, GitHub Actions CI.
- 13 doküman.

## Alınan profesyonel kararlar

| Karar                                       | Gerekçe                                                                                                              |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| TypeScript 6.0 (7.0 değil)                  | NestJS CLI `~6.0` bekliyor; decorator metadata uyumu                                                                 |
| Prisma 7.10 (8 RC değil)                    | Yalnızca kararlı sürümler                                                                                            |
| npm workspaces (pnpm/Turborepo yok)         | Makinede pnpm yok; paket sayısı az                                                                                   |
| Para = kuruş tam sayı, vergi = bps          | Kayan nokta hatası yok                                                                                               |
| Ürün bazlı/kişi bazlı ödeme = adisyon bölme | Tek mutabakat modeli                                                                                                 |
| Vitest + Oxc decorator metadata             | SWC native modülü bu Windows ortamında yüklenemedi; Oxc yerleşik ve native bağımlılık gerektirmiyor                  |
| Test kurulumu yıkıcı değil                  | Prisma, AI ajanlarının `migrate reset` çalıştırmasını onaysız engelliyor; testler tekrar çalıştırılabilir tasarlandı |
| Seed kullanıcıları parolasız                | Varsayılan parola güvenlik açığıdır; davet akışı Faz 2'de                                                            |
| Paket fiyatları 0 (demo)                    | Ticari fiyat Galaxy's Code kararıdır; panelden girilir                                                               |

## Eksik işler / bilinen sınırlamalar

- **Docker imajları bu makinede çalıştırılmadı** (Docker kurulu değil). CI'daki `docker` job'u imajları derler; ilk push'ta doğrulanacak.
- **CI henüz hiç çalışmadı** — depo bir GitHub remote'una bağlı değil.
- Logo sistemi ve tam tasarım sistemi Faz 3'te; Faz 1 sayfası yalnızca metin wordmark kullanıyor.
- Host bazlı yönlendirme (www/app/admin/menu) Faz 3'te.
- `npm audit --omit=dev`: Prisma CLI → `effect` zincirinde 3 "high" bulgu (yalnızca CLI/geliştirme aracı; çalışma zamanı imajında yok). Ayrıntı: `SECURITY.md` §5.
- Kimlik doğrulama, RBAC guard'ları, RLS, rate limiting → Faz 2.

## Dış karar bekleyenler (Galaxy's Code)

Ödeme kuruluşu, domainler, barındırma sağlayıcısı/bölgesi, KVKK metinleri, mali belge (e-Arşiv/ÖKC) yaklaşımı, paket fiyatları. Bunlar olmadan ilgili fazlarda sandbox/yapılandırılabilir altyapı kullanılır.

## Sıradaki faz (Faz 2)

argon2id parola, kısa ömürlü access token + refresh rotasyonu (yeniden kullanım tespiti), davet ile hesap aktivasyonu, `TenantContext` + Prisma extension ile zorunlu `tenant_id` filtresi, PostgreSQL RLS, `@RequirePermissions` guard, şube/kullanıcı/rol CRUD uç noktaları, Redis tabanlı rate limiting, audit log bağlantısı; tenant izolasyonu ve yetkisiz erişim testleri.
