# CosmosPos — Yetkiler (RBAC)

> Bu dosya `packages/shared/src/permissions.ts` kataloğundan üretilir: `npm run docs:permissions`. Elle düzenlemeyin.

## İlkeler (uygulanan kurallar)

- Yetki kontrolü backend seviyesinde zorunludur: global `AuthGuard` her istekte oturumu, kullanıcıyı, kiracı durumunu ve rol izinlerini **veritabanından** yükler; uç noktalar `@RequirePermissions()` ile korunur. Arayüzde gizlenen buton yetki sayılmaz.
- Roller izin kümeleridir. Sistem rolleri (`tenant_id = NULL`) şablondur; kiracılar aynı katalogdan özel rol oluşturabilir (`role.manage`).
- `user_roles.branch_id` doluysa rol yalnızca o şubede geçerlidir; boşsa kiracının tüm şubelerinde. Şube kapsamlı kullanıcılar kapsam dışı şubeleri göremez (404).
- `platform` kapsamlı izinler yalnızca platform kullanıcılarına (`tenant_id = NULL`) uygulanır; kiracı kullanıcısına atanmış olsa bile yok sayılır. Platform rolleri kiracılara görünmez ve atanamaz.
- **Yetki yükseltme yasak:** bir rolü yalnızca o rolün tüm izinlerine aynı kapsamda (tüm şubeler veya ilgili şube) sahipseniz atayabilirsiniz; özel role yalnızca sahip olduğunuz izinleri ekleyebilirsiniz; yalnızca mevcut rollerini atayabileceğiniz kullanıcıları yönetebilirsiniz.
- Kendi rolünüzü veya durumunuzu değiştiremezsiniz; kiracıda her zaman en az bir aktif Restoran Sahibi kalır.
- İade (`payment.refund`) yalnızca Restoran Sahibi, Müdür ve Şube Müdürü rollerindedir.

## Sistem rolleri

| Anahtar          | Ad               | Kapsam   | İzin sayısı |
| ---------------- | ---------------- | -------- | ----------- |
| `platform_admin` | Platform Admin   | platform | 5           |
| `owner`          | Restoran Sahibi  | tenant   | 44          |
| `manager`        | Müdür            | tenant   | 42          |
| `branch_manager` | Şube Müdürü      | tenant   | 30          |
| `cashier`        | Kasa             | tenant   | 12          |
| `kitchen_lead`   | Mutfak Sorumlusu | tenant   | 6           |
| `kitchen_staff`  | Mutfak Personeli | tenant   | 4           |
| `waiter`         | Garson           | tenant   | 9           |
| `stock_manager`  | Stok Sorumlusu   | tenant   | 6           |

## İzin matrisi (kiracı rolleri)

| İzin                     | Açıklama                                                  | Restoran Sahibi | Müdür | Şube Müdürü | Kasa | Mutfak Sorumlusu | Mutfak Personeli | Garson | Stok Sorumlusu |
| ------------------------ | --------------------------------------------------------- | :-------------: | :---: | :---------: | :--: | :--------------: | :--------------: | :----: | :------------: |
| `tenant.settings.manage` | İşletme ayarlarını yönetme                                |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `branch.view`            | Şubeleri görüntüleme                                      |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `branch.manage`          | Şube oluşturma ve düzenleme                               |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `employee.view`          | Personeli görüntüleme                                     |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `employee.manage`        | Personel yönetimi                                         |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `role.manage`            | Rol ve yetki yönetimi                                     |       ✅        |       |             |      |                  |                  |        |                |
| `shift.view`             | Vardiyaları görüntüleme                                   |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `shift.manage`           | Vardiya planlama                                          |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `menu.view`              | Menüyü görüntüleme                                        |       ✅        |  ✅   |     ✅      |  ✅  |        ✅        |                  |   ✅   |       ✅       |
| `category.edit`          | Kategori düzenleme                                        |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `product.edit`           | Ürün düzenleme                                            |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `table.view`             | Masaları görüntüleme                                      |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |   ✅   |                |
| `table.manage`           | Masa planı ve masa işlemleri (taşıma, birleştirme)        |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `qr.manage`              | QR kod ve salon ekranları (oluşturma, yenileme, yazdırma) |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `order.view`             | Siparişleri görüntüleme                                   |       ✅        |  ✅   |     ✅      |  ✅  |        ✅        |                  |   ✅   |                |
| `order.create`           | Sipariş oluşturma                                         |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |   ✅   |                |
| `order.update`           | Siparişe ürün ekleme / düzenleme                          |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |   ✅   |                |
| `order.cancel`           | Sipariş iptali                                            |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `kitchen.view`           | Mutfak ekranını görüntüleme                               |       ✅        |  ✅   |     ✅      |      |        ✅        |        ✅        |        |                |
| `kitchen.process`        | Sipariş kabul / ret / hazırlama                           |       ✅        |  ✅   |     ✅      |      |        ✅        |        ✅        |        |                |
| `service.view`           | Servis ekranını görüntüleme                               |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |   ✅   |                |
| `service.process`        | Teslim alma ve masaya servis                              |       ✅        |  ✅   |     ✅      |      |                  |                  |   ✅   |                |
| `check.view`             | Adisyon görüntüleme                                       |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |   ✅   |                |
| `check.manage`           | Adisyon bölme / birleştirme                               |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |        |                |
| `check.discount`         | İndirim uygulama                                          |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `payment.view`           | Ödemeleri görüntüleme                                     |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |        |                |
| `payment.collect`        | Tahsilat alma                                             |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |        |                |
| `payment.refund`         | İade yapma                                                |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `day_end.close`          | Gün sonu alma                                             |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `stock.view`             | Stok görüntüleme                                          |       ✅        |  ✅   |     ✅      |      |        ✅        |        ✅        |        |       ✅       |
| `stock.manage`           | Stok hareketleri, sayım, fire, transfer                   |       ✅        |  ✅   |     ✅      |      |                  |                  |        |       ✅       |
| `recipe.manage`          | Reçete yönetimi                                           |       ✅        |  ✅   |             |      |                  |                  |        |       ✅       |
| `supplier.manage`        | Tedarikçi yönetimi                                        |       ✅        |  ✅   |             |      |                  |                  |        |       ✅       |
| `report.view`            | Operasyonel raporları görüntüleme                         |       ✅        |  ✅   |     ✅      |      |                  |                  |        |                |
| `report.financial`       | Finansal raporları görüntüleme (ciro, kârlılık)           |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `report.export`          | Raporları PDF/Excel dışa aktarma                          |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `expense.manage`         | Gider kaydı ve iptali                                     |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `delivery.manage`        | Online sipariş platformu kanalları ve ürün eşleştirme     |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `customer.view`          | Müşterileri görüntüleme                                   |       ✅        |  ✅   |     ✅      |  ✅  |                  |                  |        |                |
| `customer.manage`        | Müşteri yönetimi                                          |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `notification.view`      | Bildirimleri görüntüleme                                  |       ✅        |  ✅   |     ✅      |  ✅  |        ✅        |        ✅        |   ✅   |       ✅       |
| `subscription.view`      | Abonelik bilgisini görüntüleme                            |       ✅        |  ✅   |             |      |                  |                  |        |                |
| `subscription.manage`    | Abonelik değiştirme                                       |       ✅        |       |             |      |                  |                  |        |                |
| `audit.view`             | Denetim kayıtlarını görüntüleme                           |       ✅        |  ✅   |             |      |                  |                  |        |                |

## Platform izinleri (Platform Admin)

| İzin                            | Açıklama                          |
| ------------------------------- | --------------------------------- |
| `platform.tenants.manage`       | Restoranları (kiracıları) yönetme |
| `platform.plans.manage`         | Paketleri ve limitleri yönetme    |
| `platform.subscriptions.manage` | Abonelikleri yönetme              |
| `platform.support_access`       | Kontrollü destek erişimi          |
| `platform.metrics.view`         | Platform metriklerini görüntüleme |
