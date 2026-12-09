# ORBITORA — Deployment

> Durum (Faz 1): Docker imajları ve docker-compose tanımlı; CI imajları derler. **Üretim ortamı, domain ve barındırma sağlayıcısı henüz seçilmedi** (bkz. PRD §8). Bu makinede Docker bulunmadığından imajlar yerelde çalıştırılarak doğrulanmadı; doğrulama CI'daki `docker` job'unda yapılır.

## 1. Bileşenler

| Bileşen        | İmaj / servis                                    | Not                                                            |
| -------------- | ------------------------------------------------ | -------------------------------------------------------------- |
| API            | `infra/docker/api.Dockerfile` (target `runtime`) | Non-root `node` kullanıcısı, healthcheck `/api/v1/health/live` |
| Migration job  | `infra/docker/api.Dockerfile` (target `migrate`) | `prisma migrate deploy`; API'den önce bir kez çalışır          |
| Web            | `infra/docker/web.Dockerfile`                    | Next.js standalone; `NEXT_PUBLIC_API_URL` build argümanı       |
| PostgreSQL     | Yönetilen PostgreSQL 18 önerilir                 | Otomatik yedek + PITR                                          |
| Redis          | Yönetilen Redis 8                                | Faz 2+                                                         |
| Nesne depolama | S3 uyumlu                                        | Özel bucket, imzalı URL                                        |

## 2. Yerel tam yığın (Docker ile)

```powershell
docker compose --env-file .env -f infra/docker/docker-compose.yml --profile app up --build
```

`--env-file .env` zorunludur: compose, `JWT_ACCESS_SECRET` ve `DATA_ENCRYPTION_KEY` olmadan başlamaz. Veritabanı iki rolle kullanılır: `migrate` işi sahip rolüyle (`DATABASE_MIGRATION_URL`), API RLS'e tabi `orbitora_app` rolüyle (`DATABASE_URL`) bağlanır; rol `postgres-init.sql` ile oluşturulur.

- Web: http://localhost:3000 · API: http://localhost:4000/api/v1 · Swagger: http://localhost:4000/api/v1/docs · MinIO konsolu: http://localhost:9001

## 3. Yerel geliştirme (Docker olmadan)

```powershell
npm install
Copy-Item .env.example .env
npm run db:start          # ayrı bir terminalde açık kalır
npm run db:deploy
npm run db:seed
npm run dev:api
npm run dev:web
```

### Üretim için kimlik doğrulama gereksinimleri

- Web ve API **aynı site** altında olmalı (ör. `app.ornek.com` + `api.ornek.com`); refresh cookie `SameSite=Strict`'tir.
- `COOKIE_SECURE=true` (HTTPS), `REDIS_URL` (çok örnekli rate limit) ve joker içermeyen `CORS_ORIGINS` üretimde zorunludur; ortam doğrulaması aksi halde API'yi başlatmaz.
- Ters vekil arkasında `TRUST_PROXY=true`; aksi halde IP bazlı limitler vekilin adresine uygulanır.
- Uygulama rolüne `BYPASSRLS`, süper kullanıcı veya `TRUNCATE` yetkisi verilmez.
- `DATA_ENCRYPTION_KEY` değiştirilirse mevcut 2FA sırları çözülemez; otomatik anahtar rotasyonu henüz yok.

## 4. Yayın akışı (hedef)

1. PR → CI (format, lint, typecheck, migration drift, testler, build, imaj build).
2. `main` → imajlar registry'ye etiketlenir (`APP_VERSION` = git SHA / semver).
3. Migration job → `prisma migrate deploy` (geri alınamaz migration'lar için önce yedek).
4. API ve Web rolling deploy; readiness `/api/v1/health` (DB erişilemezse 503).

## 5. Yedekleme ve geri dönüş

- Hedef: günlük tam yedek + WAL arşivi (PITR), 30 gün saklama. Barındırma seçilince yönetilen PostgreSQL üzerinde açılır.
- `npm run db:backup -- <dosya>`: sahip rolüyle `pg_dump` (PostgreSQL 18 istemcisi gerekir). Yedek kişisel veri içerir; şifreli ve erişimi kısıtlı yerde saklanır.
- `npm run db:drill`: yedek alır, geçici veritabanına yükler; tüm tabloların satır sayısını, para toplamlarını, RLS politikalarını, tetikleyicileri, kısıtları ve yetkileri karşılaştırır, geçici veritabanını siler. CI her çalıştırmada koşar; üretimde ayda bir çalıştırılır.
- Geri yükleme: boş veritabanı oluştur, `orbitora_app` rolünün var olduğunu doğrula, `pg_restore --exit-on-error --dbname <ad> <dosya>`, `node infra/scripts/db-backup.mjs compare <kaynak> <kopya>`, uygulamayı yeni veritabanına yönlendir.
- Migration'lar ileri yönlüdür. Finansal tablolar silinmez. S3: versioning açık.

## 6. Gözlemlenebilirlik

- Yapılandırılmış log + `X-Request-Id` korelasyonu; uptime kontrolü `/api/v1/health`.
- Sentry (API): `SENTRY_DSN` verilince yalnız beklenmeyen hatalar, kişisel veri çıkarılarak gönderilir. Tarayıcı hataları henüz gönderilmiyor.

## 7. Yayın öncesi kontrol listesi

- [ ] CI yeşil (testler, kabul senaryosu, yedek tatbikatı, Docker duman testi)
- [ ] Domain ve HTTPS; web ve API aynı site altında; `COOKIE_SECURE=true`, `TRUST_PROXY=true`
- [ ] Üretim sırları secret manager'da; hiçbiri geliştirme değeri değil
- [ ] `NEXT_PUBLIC_API_URL` üretim adresiyle imaj oluşturuldu (CSP bu adrese göre üretilir)
- [ ] `SWAGGER_ENABLED=false`, demo hesapları yok, platform yöneticisi 2FA kurulu
- [ ] Otomatik yedek açık ve geri yükleme tatbikatı yapıldı
- [ ] Hukuki metinler onaylı; paket fiyatları girildi
- [ ] Ödeme, e-posta ve S3 sağlayıcıları bağlandı
- [ ] OWASP ZAP taraması ve Lighthouse ölçümü test ortamında yapıldı
