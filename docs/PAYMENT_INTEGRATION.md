# CosmosPos — Ödeme Entegrasyonu

> Durum (2026-12-14): Kasa tahsilatları, iade ve gün sonu çalışıyor. Online ödeme dört sağlayıcıyla yazıldı; hepsi imzaları resmî belgelere göre doğrulayan yerel taklit sunuculara karşı test edildi. **Hiçbir sağlayıcıda gerçek bir üye işyeri hesabıyla canlı ödeme denenmedi**: bunun için restoranın kendi sözleşmesi ve anahtarları gerekir.

## Sağlayıcılar

| Sağlayıcı                                                                   | Tür             | Model                                           | Doğrulama düzeyi                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------- | --------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iyzico                                                                      | Ödeme kuruluşu  | Checkout Form (yönlendirme)                     | Resmî belge + taklit sunucu                                                                                                                                                                                                                                                                                            |
| PayTR                                                                       | Ödeme kuruluşu  | iFrame API                                      | Resmî belge + taklit sunucu                                                                                                                                                                                                                                                                                            |
| Sipay                                                                       | Ödeme kuruluşu  | Purchase link (Sipay'in ödeme sayfası)          | Resmî belge (apidocs.sipay.com.tr) + taklit sunucu; Hash v2, belgedeki örnek değerle birebir. Sipay test hesabı destek ekibinden alınır, henüz denenmedi.                                                                                                                                                              |
| Garanti BBVA                                                                | Banka           | Ortak ödeme sayfası, `3D_OOS_PAY` (imzalı form) | Resmî belge (dev.garantibbva.com.tr) + taklit sunucu + **Garanti'nin herkese açık test terminali**: istek imzası kabul ediliyor, yanlış anahtar/şifre reddediliyor, dönüş imzası doğrulanıyor, XML sorgu ve iade kimlik doğrulaması geçiyor. Test terminali test kartlarını reddettiği için başarılı satış görülemedi. |
| İş Bankası, Ziraat, Halkbank, Akbank, QNB, TEB, ING, Şekerbank, Anadolubank | Banka (NestPay) | 3D Pay Hosting                                  | **Hazırlanıyor.** Payten'in resmî belgesine erişilemedi; açık kaynak uygulamalar imza kuralında birbirini tutmuyor. Bankanın test mağazasıyla doğrulanmadan açılmayacak.                                                                                                                                               |
| VakıfBank, Yapı Kredi, Denizbank, Kuveyt Türk, Albaraka, Türkiye Finans     | Banka           | —                                               | **Hazırlanıyor.** VakıfBank'ın yayımlanan belgesi (v2.4) kart bilgisini işyerinin topladığı MPI modelini anlatıyor; CosmosPos kart bilgisi almadığı için ortak ödeme sayfası belgesi gerekiyor. Diğerlerinin herkese açık belgesi bulunamadı.                                                                          |
| Param, Moka United, Craftgate, Paynet, Lidio                                | Ödeme kuruluşu  | —                                               | **Hazırlanıyor.** Belge ve test hesabıyla doğrulandıktan sonra açılacak.                                                                                                                                                                                                                                               |

"Hazırlanıyor" olanlar Entegrasyonlar ekranında yalnızca bilgi olarak, düğmesiz görünür; çalışıyormuş gibi gösterilmez.

## İki ayrı finansal akış

| Akış                    | Tablolar                                                                            | Para kimden kime                                           |
| ----------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Misafir yemek ödemeleri | `payments`, `payment_transactions`, `refunds`, `webhook_events`, `payment_accounts` | Misafir → restoran (restoranın kendi banka/kuruluş hesabı) |
| SaaS abonelik           | `subscriptions`, `subscription_invoices`                                            | Restoran → Galaxy's Code (tahsilat hâlâ elle, bkz. OI-02)  |

Para hiçbir zaman Galaxy's Code hesabından geçmez: her restoran kendi sağlayıcı hesabını bağlar.

## Restoran nasıl kurar

1. Bankasıyla sanal POS sözleşmesi ya da bir ödeme kuruluşuyla üye işyeri sözleşmesi yapar (CosmosPos bunu restoran adına yapamaz).
2. Panelde **Entegrasyonlar → Online ödeme** ekranına sağlayıcının verdiği anahtarları girer:
   - iyzico: API anahtarı, gizli anahtar, ortam (sandbox/canlı).
   - PayTR: Mağaza no (merchant_id), merchant_key, merchant_salt, test modu.
   - Sipay: App ID, App Secret, Merchant Key. Sipay sunucunun IP adresini destek ekibince izinli listeye ekler.
   - Garanti BBVA: terminal no, üye işyeri no, PROVAUT kullanıcı şifresi, 3D güvenlik anahtarı; isteğe bağlı PROVRFN (iade) şifresi. PROVRFN girilmezse iade Garanti panelinden yapılır.
3. **Bağlantıyı dene** düğmesi anahtarları para çekmeden doğrular: kuruluşlarda 1 TL'lik ödeme sayfası açtırılıp bırakılır; Garanti'de imzalı 1 TL'lik sipariş ortak ödeme sayfasına sunucudan gönderilir (kart sayfası açılırsa güvenlik anahtarı doğrudur) ve aynı sipariş PROVAUT ile sorgulanır (şifre doğrudur). Test geçmeden hesap etkinleştirilemez.
4. PayTR panelinde **Bildirim URL** olarak `<API_PUBLIC_URL>/api/v1/public/payments/paytr/callback` girilir. iyzico, Sipay ve Garanti için ek ayar gerekmez (dönüş adresi her ödemede gönderilir).

Kurallar:

- Anahtarlar AES-256-GCM ile, hesap kimliğine bağlı olarak şifreli saklanır; bir daha gösterilmez.
- Sandbox/test anahtarları yalnızca demo işletmelerde etkinleştirilebilir; gerçek işletmede sahte ödeme oluşamaz.
- Canlı mod için `API_PUBLIC_URL` `https://` olmalıdır (sağlayıcılar sonucu bu adrese bildirir).

## Misafir ödeme akışı

1. Misafir QR menüde **Öde**'ye basar; ödenecek tutarı **sunucu** adisyondan hesaplar (istemciden gelen tutara güvenilmez).
2. `payments` satırı `pending` olarak, idempotency anahtarıyla oluşturulur. Başka bir misafirin bekleyen ödemesi tutarı 10 dakika boyunca ayırır (aynı hesabı iki kişinin ödemesi engellenir).
3. Sağlayıcının güvenli sayfası açılır: iyzico **Checkout Form** ve Sipay **purchase link** yönlendirmeyle, PayTR **iFrame** ile, Garanti **ortak ödeme sayfası** ise `/odeme/<id>` sayfasının bankaya gönderdiği imzalı formla (form yalnızca "Kartla öde"den hemen sonra kendiliğinden gönderilir; geri tuşu döngüye girmez). Kart bilgisi CosmosPos'a hiç gelmez, saklanmaz. Banka formunda anahtar yoktur, yalnızca siparişi kanıtlayan SHA-512 özeti vardır.
4. Sonuç yalnızca sunucu tarafında kabul edilir:
   - iyzico: dönüş isteği ve webhook gelince ödeme `checkoutform/auth/ecom/detail` ile sorgulanır; tutar, para birimi ve sipariş kimliği eşleşmezse ödeme sayılmaz.
   - PayTR: bildirim `hash` alanı (HMAC-SHA256, merchant_key + merchant_salt) doğrulanır; yanlış imza reddedilir. Tutar karşılaştırılır.
   - Sipay: tarayıcının getirdiği değerler kullanılmaz; `api/checkstatus` (Hash v2) ile sorulur, `transaction_status = Completed`, fatura no ve tutar eşleşmelidir.
   - Garanti: dönüş `POST /public/payments/garanti/return/:id` adresine gelir. `hash = Base64(SHA1(hashparamsval + 3D güvenlik anahtarı))` doğrulanır; `oid`, `procreturncode` ve `response` imzalı alanlar arasında olmalı ve sipariş numarası bizimki olmalıdır. Onay `procreturncode = 00` ve `response = Approved`. İmzasız veya bozuk dönüşte banka XML `orderinq` ile sorulur. Tutar imzalı alanlarda yoktur; ama bankaya giden siparişin tutarı imzalıdır ve banka farklı tutarlı sayfa açmaz.
5. Tek transaction içinde `payment_transactions`, `payments.status`, adisyon `paid_minor` ve sipariş ödeme durumu güncellenir; personele bildirim gider.
6. Tarayıcının döndüğü `/odeme/<id>` sayfası durumu yalnızca **okur**.
7. Her dakika çalışan mutabakat: sonucu gelmemiş ödemeleri sağlayıcıya sorar, 45 dakikayı geçenleri zaman aşımına düşürür.
8. Geç veya fazla gelen ödeme silinmez: kaydedilir ve personele bildirilir (iade kararı kasadadır).

## İade

- Yalnızca `payment.refund` izni olan roller.
- Kartla alınmış online ödemenin iadesi sağlayıcıya gönderilir (iyzico aynı gün ise iptal, sonra iade; PayTR ve Sipay iade API'si; Garanti XML `refund`, PROVRFN kullanıcısıyla). Sağlayıcı yanıt vermezse iade `pending` kalır ve kasada **Sonuçlandır** ile tekrar sorulur.
- `refunds` + `payment_transactions(type=refund)`; orijinal kayıt silinmez (DB trigger'ı). İade toplamı ödemeyi aşamaz (CHECK).

## Bilinen sınırlar

- iyzico alıcı için T.C. kimlik no ister; CosmosPos misafirden kimlik toplamaz ve iyzico'nun kendi e-ticaret eklentilerindeki gibi `11111111111` gönderir. Restoran bunu iyzico ile teyit etmelidir.
- Taksit, saklı kart, 3D'siz ödeme ve pazaryeri (alt üye işyeri) modeli yok.
- PayTR iFrame'i 3-D Secure için bankanın sayfasına yönlenir; bu yüzden yalnızca `/odeme/*` sayfalarında CSP `frame-src https:` açılır. Aynı sayfalarda banka formu için `form-action https:` açıktır.
- Garanti'nin canlı ortak ödeme sayfası adresi belgede yalnızca test için verilmiş; canlı adres `https://sanalposprov.garanti.com.tr/servlet/gt3dengine` olarak kullanılıyor. Canlıya almadan önce Garanti'den teyit edilmelidir.
- Garanti `orderinq` yanıtında başarılı satışın alan değerleri (`AuthAmount`) test terminalinde başarılı satış oluşturulamadığı için gerçek yanıtla görülmedi; bu yüzden tarayıcısı hiç dönmeyen Garanti ödemeleri için mutabakat ilk canlı satışta izlenmelidir.
- Sipay iade isteği belgede `app_secret` alanını gövdede istiyor; belgeye uyuldu, Sipay ile teyit edilmeli.

## Kasa tahsilatları

- `cash`: kasada alınan nakit. `card_manual`: ayrı POS cihazında çekilen kartın kasiyer kaydı.
- Online sipariş platformlarında kapıda ödeme, kendi kuryenizle teslimde nakit/kart olarak kaydedilir (bkz. [DELIVERY_INTEGRATION.md](DELIVERY_INTEGRATION.md)).

## Kaynaklar

- iyzico: <https://docs.iyzico.com> (Checkout Form, ödeme sorgulama, iptal/iade)
- PayTR: <https://dev.paytr.com> (iFrame API 1. ve 2. adım, durum sorgu, iade API)
- Sipay: <https://apidocs.sipay.com.tr> (token, purchase link, check status, refund, Hash v2)
- Garanti BBVA: <https://dev.garantibbva.com.tr> (ortak ödeme sayfası, sipariş sorgu, iade, test terminali ve test kartları)
