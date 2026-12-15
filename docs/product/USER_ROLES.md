# CosmosPos — Kullanıcı Rolleri

İzin kataloğu ve rol–izin matrisi: [PERMISSIONS.md](../security/PERMISSIONS.md) (koddan üretilir). Bu doküman rollerin **kim olduğunu, hangi uygulamaya nasıl girdiğini ve hangi ekranları gördüğünü** tanımlar.

## 1. Roller ve kapsam

| Rol (anahtar)                      | Kim                            | Kapsam                                                           | Giriş yöntemi (Faz 2)                                 | Tipik cihaz            |
| ---------------------------------- | ------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------- | ---------------------- |
| Platform Admin (`platform_admin`)  | Galaxy's Code ekibi            | Platform; kiracı verisine yalnızca süreli destek izniyle (OI-27) | E-posta/kullanıcı adı + parola; TOTP 2FA isteğe bağlı | Masaüstü               |
| Restoran Sahibi (`owner`)          | İşletme sahibi                 | Kiracının tüm şubeleri, abonelik, roller                         | E-posta + parola (2FA önerilir)                       | Masaüstü, mobil        |
| Müdür (`manager`)                  | Genel müdür / operasyon müdürü | Tüm şubeler; rol ve abonelik yönetimi hariç                      | E-posta + parola                                      | Masaüstü, tablet       |
| Şube Müdürü (`branch_manager`)     | Şube sorumlusu                 | Yalnızca atandığı şube(ler)                                      | E-posta + parola                                      | Tablet, masaüstü       |
| Kasa (`cashier`)                   | Kasiyer                        | Atandığı şube                                                    | E-posta + parola, vardiyada **PIN** ile hızlı geçiş   | POS terminali / tablet |
| Mutfak Sorumlusu (`kitchen_lead`)  | Şef                            | Atandığı şube, tüm istasyonlar                                   | PIN (paylaşılan KDS cihazında)                        | KDS ekranı             |
| Mutfak Personeli (`kitchen_staff`) | Aşçı                           | Atandığı şube, istasyon                                          | PIN                                                   | KDS ekranı             |
| Garson (`waiter`)                  | Garson                         | Atandığı şube                                                    | E-posta + parola veya PIN                             | Telefon, tablet        |
| Stok Sorumlusu (`stock_manager`)   | Depo/satın alma                | Kiracı geneli veya şube                                          | E-posta + parola                                      | Masaüstü, tablet       |
| Misafir (rol değil)                | Restoran müşterisi             | Yalnızca QR token'ının masası ve açık oturumu                    | Kimlik yok; anonim `guest_key`                        | Kendi telefonu         |

Paylaşılan cihazlar (KDS, POS) bir **cihaz oturumu** ile şubeye bağlanır; personel PIN'i ile işlem yapan kişi değişir ve her işlem o personelin adıyla kaydedilir (`accepted_by_id`, `collected_by_id`, `picked_up_by_id` …).

## 2. Uygulama erişimi

| Uygulama                  | Platform Admin | Sahip | Müdür | Şube Müd. |  Kasa   | Mutfak Sor. | Mutfak Pers. | Garson  | Stok Sor. | Misafir |
| ------------------------- | :------------: | :---: | :---: | :-------: | :-----: | :---------: | :----------: | :-----: | :-------: | :-----: |
| Platform paneli (`admin`) |       ✅       |       |       |           |         |             |              |         |           |         |
| Restoran paneli (`app`)   | destek izniyle |  ✅   |  ✅   |    ✅     | sınırlı |   sınırlı   |              | sınırlı |    ✅     |         |
| KDS (`app/kitchen`)       |                |  ✅   |  ✅   |    ✅     |         |     ✅      |      ✅      |         |           |         |
| Garson (`app/waiter`)     |                |  ✅   |  ✅   |    ✅     |   ✅    |             |              |   ✅    |           |         |
| POS (`app/pos`)           |                |  ✅   |  ✅   |    ✅     |   ✅    |             |              |         |           |         |
| QR menü (`menu`)          |                |       |       |           |         |             |              |         |           |   ✅    |
| Tanıtım sitesi (`www`)    |  herkese açık  |

## 3. Restoran paneli — ekran erişimi

Bir ekran, kullanıcının ilgili **görüntüleme** iznine sahip olduğu durumda menüde görünür; değişiklik düğmeleri **yazma** izni yoksa gösterilmez. Her iki kontrol de backend'de tekrar yapılır.

| Ekran                        | Görüntüleme izni               | Yazma izni                                     | Sahip | Müdür |   Şube Müd.   |     Kasa      | Mutfak Sor. |    Garson     | Stok Sor. |
| ---------------------------- | ------------------------------ | ---------------------------------------------- | :---: | :---: | :-----------: | :-----------: | :---------: | :-----------: | :-------: |
| Genel Bakış                  | `order.view`                   | —                                              |  ✅   |  ✅   |      ✅       |      ✅       |     ✅      |      ✅       |           |
| Siparişler                   | `order.view`                   | `order.create`, `order.update`, `order.cancel` |  ✅   |  ✅   |      ✅       | ✎ iptal hariç |      👁      | ✎ iptal hariç |           |
| Masalar                      | `table.view`                   | `table.manage`                                 |  ✅   |  ✅   |      ✅       |       👁       |             |       👁       |           |
| QR Yönetimi                  | `qr.manage` (token'lar hassas) | `qr.manage`                                    |  ✅   |  ✅   |      ✅       |               |             |               |           |
| Menü / Ürünler / Kategoriler | `menu.view`                    | `product.edit`, `category.edit`                |  ✅   |  ✅   |    ✎ ürün     |       👁       |      👁      |       👁       |     👁     |
| Mutfak                       | `kitchen.view`                 | `kitchen.process`                              |  ✅   |  ✅   |       👁       |               |     ✅      |               |           |
| Garsonlar                    | `service.view`                 | `service.process`                              |  ✅   |  ✅   |       👁       |       👁       |             |      ✅       |           |
| Kasa / Ödemeler              | `check.view`, `payment.view`   | `payment.collect`, `payment.refund`            |  ✅   |  ✅   |      ✅       | ✎ iade hariç  |             |       👁       |           |
| Stok / Reçeteler             | `stock.view`                   | `stock.manage`, `recipe.manage`                |  ✅   |  ✅   |    ✎ stok     |               |      👁      |               |    ✅     |
| Personel / Vardiyalar        | `employee.view`, `shift.view`  | `employee.manage`, `shift.manage`              |  ✅   |  ✅   |      ✅       |               |             |               |           |
| Raporlar                     | `report.view`                  | `report.export`                                |  ✅   |  ✅   | 👁 operasyonel |               |             |               |           |
| Müşteriler                   | `customer.view`                | `customer.manage`                              |  ✅   |  ✅   |       👁       |       👁       |             |               |           |
| Bildirimler                  | `notification.view`            | —                                              |  ✅   |  ✅   |      ✅       |      ✅       |     ✅      |      ✅       |    ✅     |
| Şubeler                      | `branch.view`                  | `branch.manage`                                |  ✅   |  ✅   |       👁       |               |             |               |           |
| Abonelik                     | `subscription.view`            | `subscription.manage`                          |  ✅   |   👁   |               |               |             |               |           |
| Ayarlar                      | `tenant.settings.manage`       | aynı                                           |  ✅   |  ✅   |               |               |             |               |           |
| Roller ve yetkiler           | `role.manage`                  | aynı                                           |  ✅   |       |               |               |             |               |           |
| Denetim kayıtları            | `audit.view`                   | —                                              |  ✅   |  ✅   |               |               |             |               |           |

✅ tam · ✎ kısmi yazma · 👁 salt okunur · boş = menüde görünmez

## 4. Kritik işlem kuralları

| İşlem             | Kural                                                                                |
| ----------------- | ------------------------------------------------------------------------------------ |
| İade              | `payment.refund`; tutar ödeme + bahşişi aşamaz (DB CHECK); `audit_logs` kaydı        |
| Sipariş iptali    | `order.cancel`; servis edilmiş sipariş iptal edilemez, iade yapılır (durum makinesi) |
| Eşik üstü indirim | `check.discount` + yönetici onayı (OI-17)                                            |
| QR yenileme       | `qr.manage`; eski token anında geçersiz                                              |
| Rol değişikliği   | Yalnızca Sahip; kendi Sahip rolünü kaldıramaz (kiracıda en az bir Sahip kalır)       |
| Destek erişimi    | Sahip'in süreli izni; her erişim audit + bildirim (OI-27)                            |
| Gün sonu          | `day_closures` şube + iş günü başına bir kez; kapatılan gün değiştirilemez           |
