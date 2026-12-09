# CosmosPos — Veritabanı

Kaynak gerçeklik: [`apps/api/prisma/schema.prisma`](../../apps/api/prisma/schema.prisma) ve [`apps/api/prisma/migrations`](../../apps/api/prisma/migrations). Bu doküman kararları ve ilişkileri açıklar.

## 1. Kurallar

| Kural                | Uygulama                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Birincil anahtar     | UUIDv7 (`@default(uuid(7))`), `uuid` sütun tipi                                                                                                                               |
| Para                 | `INTEGER` minor unit (kuruş). Alan adları `*_minor` ile biter. Float/real yok                                                                                                 |
| Vergi                | Baz puan (`*_bps`, 1000 = %10). Menü fiyatları KDV dahil                                                                                                                      |
| Miktar (stok/reçete) | `NUMERIC(14,3)` — para değil, ölçü                                                                                                                                            |
| Besin değerleri      | `NUMERIC(8,2)` ve **nullable**: bilinmeyen = `NULL`, asla 0                                                                                                                   |
| Zaman                | `timestamptz(3)`, UTC. Gösterim `branches.timezone` ile                                                                                                                       |
| Kiracı               | Kiracıya ait her tabloda `tenant_id NOT NULL` + index. İstisnalar: `users`, `roles`, `notifications`, `audit_logs`, `files` (platform seviyesi kayıtlar için `NULL` olabilir) |
| Silme                | Katalog verisinde soft delete (`deleted_at`). Finansal/denetim verisinde silme **yasak**                                                                                      |
| Snapshot             | Sipariş kalemi; ürün adı, fiyat, vergi, alerjen ve tam ürün snapshot'ını saklar                                                                                               |

## 2. Veritabanı seviyesinde kurallar (migration SQL)

`prisma/migrations/*_integrity_constraints` ve `*_ledger_error_codes`:

| Tür                                | Tablolar / kural                                                                                                                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UPDATE + DELETE yasak** (ledger) | `payment_transactions`, `order_status_history`, `stock_movements`, `audit_logs`, `check_adjustments`, `day_closures`                                                                                                               |
| **DELETE yasak** (kalıcı kayıt)    | `payments`, `refunds`, `subscription_invoices`, `orders`, `order_items`, `order_item_modifiers`, `checks`, `check_items`, `webhook_events`                                                                                         |
| Kısmi unique                       | Masa başına tek aktif QR; masa başına tek açık oturum; ürün başına tek varsayılan varyant; ürün başına tek genel reçete; sistem rol anahtarı; kiracı geneli rol ataması                                                            |
| CHECK                              | Küçük harf e-posta; negatif olmayan fiyat/tutar; vergi 0–10000 bps; ödeme > 0 ve iade ≤ ödeme + bahşiş; fatura toplamı = ara toplam + vergi; reçete miktarı > 0; stok hareketi ≠ 0; vardiya bitişi > başlangıç; modifier min ≤ max |

Tetikleyiciler `COSMOSPOS_IMMUTABLE:` önekli `raise_exception` hatası üretir; API'nin hata filtresi bunu 409'a çevirir. `TRUNCATE` satır tetikleyicilerini atlar — bu yüzden uygulama rolü `cosmospos_app`'e TRUNCATE yetkisi verilmez.

### 2.1 Satır seviyesi güvenlik (RLS) — `*_row_level_security`

- API, sahip olmayan `cosmospos_app` rolüyle bağlanır (`DATABASE_URL`); migration ve seed sahip rolüyle (`DATABASE_MIGRATION_URL`) çalışır.
- `tenant_id` sütunu olan her tabloda RLS **etkin** (zorlanmamış; sahip rolü etkilenmez) ve tek politika: `cosmospos_rls_bypass() OR tenant_id = cosmospos_current_tenant()` (hem okuma hem yazma).
- `cosmospos_current_tenant()` = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`. API her kiracı işlemini `PrismaService.withTenant(tenantId, tx => …)` içinde yapar; bu, işlem başına `set_config('app.tenant_id', …, true)` çalıştırır (havuzdaki bağlantıya sızmaz).
- Bağlam yoksa kiracı tabloları **boş** döner (fail-closed). `withSystem` (`app.bypass_rls = on`) yalnızca kimlik doğrulama aramaları ve platform yönetimi içindir.
- `roles`: sistem rolleri (`tenant_id NULL`) okunabilir, yalnızca sistem bağlamında yazılabilir. `users`, `audit_logs`, `notifications`, `files`: `NULL` kiracılı satırlar yalnızca sistem bağlamında görünür.
- `tenant_id`'si olmayan alt tablolar (`order_item_modifiers`, `check_items`, `kitchen_ticket_items`, `recipe_items`, `user_roles`, `sessions`, `auth_tokens` …) yalnızca kiracı kapsamlı üst kayıt üzerinden kullanılır.

### 2.2 Kimlik tabloları (Faz 2)

| Tablo / alan                                                 | Amaç                                                                                                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth_tokens`                                                | Davet (7 gün), parola sıfırlama (1 saat), 2FA meydan okuması (5 dk) için tek kullanımlık token'lar; yalnızca SHA-256 hash, `attempts` ile deneme sayısı      |
| `sessions`                                                   | Refresh token oturumları; `family_id` ile rotasyon zinciri, `revoked_reason` (`rotated`, `logout`, `reuse_detected`, `password_reset`, `tenant_suspended` …) |
| `users.mfa_secret_encrypted`                                 | AES-256-GCM ile şifreli TOTP sırrı; `mfa_last_totp_step` aynı kodun tekrar kullanımını engeller; `mfa_recovery_code_hashes`                                  |
| `users.failed_login_count`, `locked_until`                   | Hesap kilitleme                                                                                                                                              |
| `employees.pin_hash`, `pin_failed_count`, `pin_locked_until` | Personel PIN'i (Argon2id) ve kilidi                                                                                                                          |

### 2.3 Destek erişimi ve kiracı tablosu (Faz 3)

| Tablo / kural                                           | Amaç                                                                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `support_access_grants`                                 | Platform yöneticisinin kiracı verisine süreli erişim talebi: `requested → approved / rejected / cancelled`, `approved → revoked`; gerekçe, süre, karar notu, son görüntüleme |
| CHECK `duration_hours BETWEEN 1 AND 72`                 | Talep ve onay süresi sınırı                                                                                                                                                  |
| CHECK onaylı ⇒ `expires_at`, `decided_at` dolu          | Süresiz onay olamaz                                                                                                                                                          |
| Kısmi unique (`tenant_id`) `WHERE status = 'requested'` | Kiracı başına tek bekleyen talep                                                                                                                                             |
| RLS                                                     | Standart kiracı politikası; kiracı yalnızca kendi taleplerini görür                                                                                                          |
| `tenants` RLS                                           | `cosmospos_rls_bypass() OR id = cosmospos_current_tenant()` — kiracı bağlamında yalnızca kendi kiracı satırı görünür                                                         |

## 3. ERD (çekirdek ilişkiler)

```mermaid
erDiagram
  plans ||--o{ plan_features : has
  plans ||--o{ subscriptions : "subscribed by"
  tenants ||--o{ subscriptions : has
  subscriptions ||--o{ subscription_invoices : bills
  tenants ||--o{ branches : owns
  tenants ||--o{ users : employs
  users ||--o{ sessions : "refresh sessions"
  users ||--o{ user_roles : granted
  roles ||--o{ user_roles : "assigned via"
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : "part of"
  branches ||--o{ user_roles : "scopes (optional)"
  users |o--o| employees : "is"
  employees ||--o{ shifts : works

  branches ||--o{ dining_areas : has
  branches ||--o{ tables : has
  dining_areas ||--o{ tables : groups
  tables ||--o{ qr_codes : "1 active"
  tables ||--o{ table_sessions : "1 open"
  tables ||--o{ waiter_calls : raises

  tenants ||--o{ categories : has
  categories ||--o{ products : contains
  products ||--o{ product_variants : has
  products ||--o{ product_modifier_groups : offers
  modifier_groups ||--o{ product_modifier_groups : "attached to"
  modifier_groups ||--o{ product_modifiers : contains
  products ||--o{ product_allergens : declares
  allergens ||--o{ product_allergens : "referenced by"
  products ||--o| nutrition_facts : "nullable values"
  products ||--o{ product_ingredients : lists
  ingredients ||--o{ product_ingredients : "used in"
  branches ||--o{ branch_products : "availability / price"
  products ||--o{ branch_products : "per branch"

  table_sessions ||--o{ orders : collects
  orders ||--o{ order_items : contains
  order_items ||--o{ order_item_modifiers : "snapshot of"
  orders ||--o{ order_status_history : "append-only"
  branches ||--o{ kitchen_stations : has
  kitchen_stations ||--o{ kitchen_tickets : receives
  orders ||--o{ kitchen_tickets : "split by station"
  kitchen_tickets ||--o{ kitchen_ticket_items : contains
  order_items ||--o| kitchen_ticket_items : "routed as"
  order_items ||--o| service_deliveries : "pickup + serve"

  table_sessions ||--o{ checks : bills
  checks ||--o{ checks : "split children"
  checks ||--o{ check_items : contains
  order_items ||--o{ check_items : "billed as"
  checks ||--o{ check_adjustments : "discount / service"
  checks ||--o{ payments : "paid by"
  payments ||--o{ payment_transactions : "ledger"
  payments ||--o{ refunds : "refunded by"
  branches ||--o{ day_closures : "end of day"

  tenants ||--o{ inventory_items : catalog
  suppliers ||--o{ inventory_items : supplies
  inventory_items ||--o{ inventory_stocks : "per branch"
  inventory_items ||--o{ stock_movements : "append-only"
  products ||--o{ recipes : "has"
  recipes ||--o{ recipe_items : lists
  inventory_items ||--o{ recipe_items : consumed
  order_items ||--o{ stock_movements : "deducts"
```

## 4. Tablo grupları

| Grup            | Tablolar                                                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SaaS            | `plans`, `plan_features`, `tenants`, `subscriptions`, `subscription_invoices`, `demo_requests`                                                                                                                                |
| Kimlik & yetki  | `users`, `sessions`, `auth_tokens`, `roles`, `permissions`, `role_permissions`, `user_roles`                                                                                                                                  |
| Şube & personel | `branches`, `branch_sequences`, `employees`, `shifts`                                                                                                                                                                         |
| Masa & QR       | `dining_areas`, `tables`, `qr_codes`, `table_sessions`, `waiter_calls`                                                                                                                                                        |
| Menü            | `categories`, `products`, `branch_products`, `product_variants`, `modifier_groups`, `product_modifier_groups`, `product_modifiers`, `ingredients`, `product_ingredients`, `allergens`, `product_allergens`, `nutrition_facts` |
| Sipariş         | `orders`, `order_items`, `order_item_modifiers`, `order_status_history`                                                                                                                                                       |
| Mutfak & servis | `kitchen_stations`, `kitchen_tickets`, `kitchen_ticket_items`, `service_deliveries`                                                                                                                                           |
| Adisyon & ödeme | `checks`, `check_items`, `check_adjustments`, `payments`, `payment_transactions`, `refunds`, `webhook_events`, `day_closures`                                                                                                 |
| Stok            | `suppliers`, `inventory_items`, `inventory_stocks`, `stock_movements`, `recipes`, `recipe_items`                                                                                                                              |
| Diğer           | `customers`, `notifications`, `audit_logs`, `files`, `integrations`                                                                                                                                                           |

Prompt'taki tablo listesine ek olarak eklenen tablolar ve gerekçeleri: `sessions` (refresh token rotasyonu), `auth_tokens` (davet/sıfırlama/2FA token'ları), `branch_sequences` (şube bazında boşluksuz sipariş/adisyon numarası), `dining_areas` (masa bölümleri), `waiter_calls`, `branch_products` (şube fiyat/stok farkı), `modifier_groups` + `product_modifier_groups` (min/max seçim kuralları), `product_ingredients` (çıkarılabilir malzemeler), `check_adjustments` (indirim/servis ücreti izlenebilirliği), `day_closures` (gün sonu), `inventory_stocks` (şube stokları), `subscription_invoices` (SaaS ödemeleri ayrı akış), `customers`, `demo_requests`.

## 5. Ödeme ve adisyon modeli

- Bir masa oturumu (`table_sessions`) → bir ana adisyon (`checks`) → birden fazla sipariş.
- **Hesap bölme**: kalemler (`check_items`, miktar bazlı) bir alt adisyona (`parent_check_id`) taşınır. Ürün bazlı ve kişi bazlı ödeme bu şekilde yapılır; eşit bölmede tutar `allocate()` (en büyük kalan yöntemi) ile kuruş kaybı olmadan dağıtılır.
- **Çoklu ödeme**: her tahsilat ayrı `payments` satırıdır (ör. 300 nakit + 400 kart + 300 online = 3 satır).
- `card_manual`: ayrı bir POS cihazında alınan kartın **kaydıdır**; CosmosPos cihaz entegrasyonu olmadan otomatik tahsil etmiş gibi davranmaz.
- İade: `refunds` + `payment_transactions(type=refund)`; orijinal ödeme satırı silinmez, `refunded_minor` güncellenir.

## 6. Komutlar

```powershell
npm run db:start     # gömülü PostgreSQL 18 (Docker yoksa), port 5433
npm run db:migrate   # geliştirme: yeni migration üret/uygula
npm run db:deploy    # bekleyen migration'ları uygula (CI/üretim)
npm run db:seed      # referans veri + demo kiracı (idempotent)
```

Yeni migration yazarken: Prisma'nın ifade edemediği kısıtlar için `--create-only` ile migration oluşturup SQL'i elle ekleyin ve bu dokümanın 2. bölümünü güncelleyin. CI, migration'ların şemayla birebir eşleştiğini `prisma migrate diff --exit-code` ile doğrular.
