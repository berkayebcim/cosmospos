# CosmosPos

**Restaurant Management Platform** — _Restoranınızı tek ekrandan yönetin._
Sipariş, mutfak, kasa, stok ve raporlar tek panelde.

> A product by **Galaxy's Code**

CosmosPos; QR menüden siparişe, mutfaktan garsona, kasadan stok ve raporlamaya kadar restoran operasyonunu tek platformda birleştiren çok kiracılı bir SaaS ürünüdür.

## Durum

| Faz                           | Durum                                                      |
| ----------------------------- | ---------------------------------------------------------- |
| 1 — Altyapı, veritabanı, CI   | ✅ Tamamlandı ([rapor](docs/product/progress/PHASE-01.md)) |
| 2 — Kimlik, kiracı, rol/izin  | ✅ Tamamlandı ([rapor](docs/product/progress/PHASE-02.md)) |
| 3 — Tasarım sistemi, kabuklar | ✅ Tamamlandı ([rapor](docs/product/progress/PHASE-03.md)) |
| 4 — Menü ve ürünler           | Sıradaki                                                   |

Tam plan: [Geliştirme yol haritası](docs/product/DEVELOPMENT_ROADMAP.md).

## Monorepo

```
apps/
  api/          NestJS API, Prisma şeması, migration, seed
  web/          Next.js — landing, paneller, KDS, garson, POS, QR menü
packages/
  shared/       para/vergi/bölme, durum makineleri, izin kataloğu, marka
  types/        domain enum'ları ve API tipleri
  validation/   Zod şemaları (web + API)
  ui/           tasarım token'ları
  config/       ortak tsconfig
infra/
  docker/       Dockerfile'lar, docker-compose
  scripts/      gömülü PostgreSQL (Docker'sız geliştirme)
docs/           ürün, mimari, veritabanı, API, güvenlik, deployment
```

## Hızlı başlangıç

Gereksinim: Node.js ≥ 24, npm ≥ 11. Docker isteğe bağlı.

```powershell
npm install
Copy-Item .env.example .env
npm run db:start
```

`db:start` açık kalır; diğer komutlar için yeni bir terminal açın:

```powershell
npm run db:deploy
```

```powershell
npm run db:seed
```

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

`db:start`, API'nin kullandığı RLS'e tabi `cosmospos_app` rolünü de oluşturur. `.env` içindeki `JWT_ACCESS_SECRET` ve `DATA_ENCRYPTION_KEY` değerlerini kendiniz üretin (bkz. [ENVIRONMENT](docs/deployment/ENVIRONMENT.md)).

Seed kullanıcıları parolasızdır. Giriş için bir davet bağlantısı üretip tarayıcıda açın:

```powershell
npm run auth:link -w @cosmospos/api -- sahip@demo.cosmospos.local
```

- Web: http://localhost:3000 · Giriş: http://localhost:3000/login · Sistem durumu: http://localhost:3000/status
- API: http://localhost:4000/api/v1/health · Swagger: http://localhost:4000/api/v1/docs

Docker ile tüm yığın: `docker compose -f infra/docker/docker-compose.yml --profile app up --build` (bkz. [DEPLOYMENT](docs/deployment/DEPLOYMENT.md)).

## Kalite komutları

| Komut                  | Ne yapar                                               |
| ---------------------- | ------------------------------------------------------ |
| `npm run lint`         | ESLint (uyarı da hata sayılır)                         |
| `npm run format:check` | Prettier                                               |
| `npm run typecheck`    | Tüm workspace'ler                                      |
| `npm test`             | Birim + gerçek PostgreSQL'e karşı entegrasyon testleri |
| `npm run build`        | Paketler, API, Web                                     |

## Dokümantasyon

[PRD](docs/product/PRODUCT_REQUIREMENTS.md) · [Gereksinim analizi](docs/product/REQUIREMENTS_ANALYSIS.md) · [Açık konular](docs/product/OPEN_ISSUES.md) · [Roller](docs/product/USER_ROLES.md) · [Ekranlar](docs/product/SCREEN_INVENTORY.md) · [Yol haritası](docs/product/DEVELOPMENT_ROADMAP.md) · [Mimari](docs/architecture/ARCHITECTURE.md) · [Veritabanı](docs/database/DATABASE.md) · [API](docs/api/API_DOCUMENTATION.md) · [Güvenlik](docs/security/SECURITY.md) · [Yetkiler](docs/security/PERMISSIONS.md) · [Ödeme](docs/PAYMENT_INTEGRATION.md) · [Ortam](docs/deployment/ENVIRONMENT.md) · [Deployment](docs/deployment/DEPLOYMENT.md) · [Test](docs/TESTING.md) · [Changelog](CHANGELOG.md)

---

© Galaxy's Code. Tüm hakları saklıdır.
