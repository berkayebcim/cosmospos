# CosmosPos — Mimari

## 1. Genel yaklaşım

CosmosPos başlangıçta **modüler monolit** olarak geliştirilir: tek bir NestJS API süreci, iş alanlarına göre ayrılmış modüller içerir. Modüller birbirinin veritabanı tablolarına doğrudan değil, servis arayüzleri üzerinden erişir. Böylece ileride bir modül (ör. ödeme, raporlama) ayrı servise taşınabilir; ama bugün dağıtık sistem maliyeti ödenmez.

```mermaid
flowchart LR
  subgraph Clients
    W[www — tanıtım]
    A[admin — platform]
    R[app — restoran paneli]
    K[KDS]
    G[Garson]
    P[POS]
    M[menu — QR menü]
  end
  subgraph web[apps/web — Next.js]
  end
  W & A & R & K & G & P & M --> web
  web -- REST / JSON --> api
  web -- Socket.IO --> api
  subgraph api[apps/api — NestJS modüler monolit]
    auth[Auth/RBAC] --- tenancy[Tenancy]
    menu2[Menu] --- orders[Orders/Checks]
    kitchen[Kitchen] --- service[Service]
    payments[Payments] --- inventory[Inventory]
    reports[Reports] --- notify[Notifications]
    billing[SaaS Billing]
  end
  api --> pg[(PostgreSQL)]
  api --> redis[(Redis: cache, rate limit, jobs, socket adapter)]
  api --> s3[(S3 uyumlu depolama)]
  psp[Ödeme kuruluşu] -- imzalı webhook --> api
  api -- ödeme başlat --> psp
```

## 2. Monorepo yapısı

| Yol                   | İçerik                                                                               |
| --------------------- | ------------------------------------------------------------------------------------ |
| `apps/api`            | NestJS REST + WebSocket API, Prisma şeması, migration ve seed                        |
| `apps/web`            | Next.js (App Router) — 7 arayüzün tamamı tek uygulamada, host/path bazlı yönlendirme |
| `packages/shared`     | Saf TS yardımcıları: para hesapları, vergi, hesap bölme, sabitler, marka             |
| `packages/types`      | API sözleşmesi tipleri, enum'lar (DB'den bağımsız)                                   |
| `packages/validation` | Zod şemaları — hem web formlarında hem API'de kullanılır                             |
| `packages/ui`         | Tasarım token'ları ve paylaşılan bileşenler (Faz 3'te shadcn/ui ile genişler)        |
| `packages/config`     | Ortak `tsconfig` ve ESLint yapılandırmaları                                          |
| `infra/docker`        | Dockerfile'lar ve docker-compose                                                     |
| `infra/scripts`       | Yerel geliştirme betikleri (gömülü PostgreSQL vb.)                                   |
| `docs/`               | Ürün, mimari, veritabanı, API, güvenlik, deployment dokümanları                      |

Paket yöneticisi: **npm workspaces** (Node ≥ 24). Ayrı bir build orkestratörü (Turborepo) bilinçli olarak eklenmedi; paket sayısı azken npm workspace betikleri yeterlidir.

## 3. Teknoloji kararları

| Katman      | Seçim                                                             | Not                                                                                       |
| ----------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Dil         | TypeScript 6.0                                                    | TS 7 (native) mevcut, ancak NestJS CLI `~6.0` bekliyor; decorator metadata uyumu için 6.0 |
| Web         | Next.js 16, React 19, Tailwind CSS 4                              | shadcn/ui, Motion, TanStack Query, RHF + Zod (Faz 3+)                                     |
| API         | NestJS 12, Express                                                | Swagger/OpenAPI, Socket.IO gateway (Faz 6+)                                               |
| ORM         | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`)       | Prisma 8 henüz RC — kullanılmadı                                                          |
| DB          | PostgreSQL 18                                                     | Kritik kısıtlar (append-only, kısmi unique) migration SQL'inde                            |
| Cache/Queue | Redis 8 + BullMQ (Faz 11)                                         | Rate limit deposu, Socket.IO adapter                                                      |
| Depolama    | S3 uyumlu (yerelde S3Mock)                                        | Ürün görselleri, QR PDF çıktıları                                                         |
| Test        | Vitest (+ SWC, decorator metadata için), Playwright (E2E, Faz 14) | Entegrasyon testleri gerçek PostgreSQL'e karşı                                            |
| Hata izleme | Sentry (DSN ortam değişkeniyle, opsiyonel)                        | Faz 14                                                                                    |

## 4. Çok kiracılık (multi-tenancy)

**Model:** paylaşılan veritabanı, paylaşılan şema, her kiracıya ait satırda `tenant_id`.

Katmanlı koruma:

1. **Kimlik doğrulama**: Erişim token'ı `tenantId`, `userId`, izinler ve şube kapsamını taşır. Token içeriği istemciden gelen `tenantId` parametrelerine tercih edilir — istemci kiracı seçemez.
2. **Uygulama katmanı**: Tüm kiracı kapsamlı sorgular `TenantContext` üzerinden `tenantId` filtresi alır (Faz 2: Prisma client extension ile otomatik ve zorunlu).
3. **Veritabanı katmanı**: Kiracı kapsamlı tablolarda `tenant_id NOT NULL` + index. Faz 2'de PostgreSQL **Row Level Security** (RLS) politikaları savunma derinliği olarak eklenir (`SET LOCAL app.tenant_id`).
4. **Testler**: Her modül için "başka kiracının kaydına erişim" negatif testleri zorunludur.

Şube izolasyonu: şube kapsamlı kullanıcı rolleri (`user_roles.branch_id`) yalnızca kendi şubelerinin verisini görür. Restoran sahibi rolü kiracı genelidir.

## 5. Modül sınırları (API)

| Modül           | Sorumluluk                                            | Faz    |
| --------------- | ----------------------------------------------------- | ------ |
| `health`        | Canlılık/hazır olma kontrolü (DB ping)                | 1 ✅   |
| `config`        | Zod ile doğrulanan ortam değişkenleri                 | 1 ✅   |
| `prisma`        | Prisma client yaşam döngüsü                           | 1 ✅   |
| `auth`          | Giriş, oturum, refresh token rotasyonu, PIN girişi    | 2      |
| `tenancy`       | Kiracı, şube, kullanıcı, rol, izin                    | 2      |
| `platform`      | Platform admin: kiracılar, paketler, abonelikler      | 3 / 12 |
| `menu`          | Kategori, ürün, varyant, modifier, alerjen, besin     | 4      |
| `tables`        | Bölüm, masa, QR, masa oturumu                         | 5      |
| `public-menu`   | Kimlik doğrulamasız QR menü uçları (token ile)        | 5      |
| `orders`        | Sipariş, durum makinesi, geçmiş                       | 6      |
| `checks`        | Adisyon, bölme, birleştirme, indirim                  | 6 / 9  |
| `kitchen`       | İstasyon, bilet, KDS akışı                            | 7      |
| `service`       | Teslim alma, servis, garson çağrısı                   | 8      |
| `payments`      | Tahsilat, iade, ödeme sağlayıcı adaptörleri, webhook  | 9      |
| `inventory`     | Stok kartı, stok, hareket, reçete, tedarikçi          | 10     |
| `reports`       | Raporlar, PDF/Excel dışa aktarma                      | 11     |
| `notifications` | WebSocket gateway, bildirim kayıtları                 | 11     |
| `billing`       | SaaS abonelik ödemeleri (restoran ödemelerinden ayrı) | 12     |

## 6. Durum makineleri

Sipariş ve ödeme durumları ayrıdır (bkz. `DATABASE.md`). Sipariş geçişleri tek bir merkezi geçiş tablosuyla doğrulanır (`packages/shared` → `ORDER_STATUS_TRANSITIONS`); geçersiz geçiş API'de 409 döner ve her geçiş `order_status_history`'ye yazılır.

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> placed
  placed --> pending_acceptance
  pending_acceptance --> accepted
  pending_acceptance --> rejected
  accepted --> preparing
  preparing --> partially_ready
  partially_ready --> ready
  preparing --> ready
  ready --> picked_up
  picked_up --> served
  served --> completed
  draft --> cancelled
  placed --> cancelled
  pending_acceptance --> cancelled
  accepted --> cancelled
  preparing --> cancelled
```

## 7. Gerçek zamanlı iletişim

- Socket.IO namespace'leri: `/kitchen`, `/service`, `/pos`, `/guest`.
- Odalar: `tenant:{id}:branch:{id}:station:{id}`, `...:table:{id}` vb. Odaya katılım sunucuda yetki kontrolüyle yapılır.
- Olaylar yalnızca "değişti" sinyalidir ve minimal veri taşır; istemci yeniden bağlanınca REST ile güncel durumu çeker (kaynak gerçeklik veritabanıdır).
- Yatay ölçekte `@socket.io/redis-adapter`.

## 8. Ödeme mimarisi (özet)

`PaymentProvider` arayüzü: `initiate`, `verifyWebhook`, `parseWebhook`, `refund`. Gerçek sağlayıcı anahtarı yokken `SandboxPaymentProvider` kullanılır ve arayüzde **"Sandbox"** etiketi görünür. Ayrıntı: `PAYMENT_INTEGRATION.md`.

SaaS abonelik ödemeleri (`billing` modülü, `subscription_invoices`) ile misafir yemek ödemeleri (`payments` modülü) farklı tablolarda ve farklı sağlayıcı hesaplarıyla yürür.

## 9. Mimari karar kayıtları (ADR özeti)

| ADR | Karar                                                                                   |
| --- | --------------------------------------------------------------------------------------- |
| 001 | Modüler monolit; mikroservis yok                                                        |
| 002 | npm workspaces; Turborepo yok (şimdilik)                                                |
| 003 | Para = tam sayı minor unit; vergi = baz puan                                            |
| 004 | Paylaşılan şema + `tenant_id` + (Faz 2) RLS                                             |
| 005 | Finansal ve denetim tabloları DB trigger'ı ile append-only                              |
| 006 | UUIDv7 birincil anahtar (zaman sıralı, tahmin edilmesi zor, index dostu)                |
| 007 | Docker bulunmayan geliştirme makinelerinde `embedded-postgres` ile gerçek PostgreSQL 18 |
| 008 | Tek Next.js uygulaması, host/path bazlı arayüz ayrımı (middleware ile)                  |
