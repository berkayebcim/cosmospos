# CosmosPos — Ödeme Entegrasyonu

> Durum (2026-12-12): Kasa tahsilatları, iade ve gün sonu çalışıyor. **Online ödeme iyzico ve PayTR ile yazıldı** ve her iki sağlayıcının resmî belgelerine göre imzaları doğrulayan yerel bir taklit sunucuya karşı test edildi. **Gerçek bir iyzico/PayTR hesabıyla canlı ödeme denenmedi**: bunun için restoranın kendi üye işyeri hesabı ve anahtarları gerekir.

## İki ayrı finansal akış

| Akış                    | Tablolar                                                                            | Para kimden kime                                          |
| ----------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Misafir yemek ödemeleri | `payments`, `payment_transactions`, `refunds`, `webhook_events`, `payment_accounts` | Misafir → restoran (restoranın kendi iyzico/PayTR hesabı) |
| SaaS abonelik           | `subscriptions`, `subscription_invoices`                                            | Restoran → Galaxy's Code (tahsilat hâlâ elle, bkz. OI-02) |

Para hiçbir zaman Galaxy's Code hesabından geçmez: her restoran kendi sağlayıcı hesabını bağlar.

## Restoran nasıl kurar

1. iyzico veya PayTR ile üye işyeri sözleşmesi yapar (CosmosPos bunu restoran adına yapamaz).
2. Panelde **Entegrasyonlar → Online ödeme** ekranına sağlayıcının verdiği anahtarları girer:
   - iyzico: API anahtarı, gizli anahtar, ortam (sandbox/canlı).
   - PayTR: Mağaza no (merchant_id), merchant_key, merchant_salt, test modu.
3. **Bağlantıyı sına** düğmesi 1 TL'lik bir ödeme sayfası açtırarak anahtarları doğrular (para çekilmez). Test geçmeden hesap etkinleştirilemez.
4. PayTR panelinde **Bildirim URL** olarak `<API_PUBLIC_URL>/api/v1/public/payments/paytr/callback` girilir. iyzico için ek ayar gerekmez (dönüş ve bildirim adresi her ödemede gönderilir).

Kurallar:

- Anahtarlar AES-256-GCM ile, hesap kimliğine bağlı olarak şifreli saklanır; bir daha gösterilmez.
- Sandbox/test anahtarları yalnızca demo işletmelerde etkinleştirilebilir; gerçek işletmede sahte ödeme oluşamaz.
- Canlı mod için `API_PUBLIC_URL` `https://` olmalıdır (sağlayıcılar sonucu bu adrese bildirir).

## Misafir ödeme akışı

1. Misafir QR menüde **Öde**'ye basar; ödenecek tutarı **sunucu** adisyondan hesaplar (istemciden gelen tutara güvenilmez).
2. `payments` satırı `pending` olarak, idempotency anahtarıyla oluşturulur. Başka bir misafirin bekleyen ödemesi tutarı 10 dakika boyunca ayırır (aynı hesabı iki kişinin ödemesi engellenir).
3. iyzico **Checkout Form** veya PayTR **iFrame API** ile sağlayıcının güvenli sayfası açılır. Kart bilgisi CosmosPos'a hiç gelmez, saklanmaz.
4. Sonuç yalnızca sunucu tarafında kabul edilir:
   - iyzico: dönüş isteği ve webhook gelince ödeme `checkoutform/auth/ecom/detail` ile sorgulanır; tutar, para birimi ve sipariş kimliği eşleşmezse ödeme sayılmaz.
   - PayTR: bildirim `hash` alanı (HMAC-SHA256, merchant_key + merchant_salt) doğrulanır; yanlış imza reddedilir. Tutar karşılaştırılır.
5. Tek transaction içinde `payment_transactions`, `payments.status`, adisyon `paid_minor` ve sipariş ödeme durumu güncellenir; personele bildirim gider.
6. Tarayıcının döndüğü `/odeme/<id>` sayfası durumu yalnızca **okur**.
7. Her dakika çalışan mutabakat: sonucu gelmemiş ödemeleri sağlayıcıya sorar, 45 dakikayı geçenleri zaman aşımına düşürür.
8. Geç veya fazla gelen ödeme silinmez: kaydedilir ve personele bildirilir (iade kararı kasadadır).

## İade

- Yalnızca `payment.refund` izni olan roller.
- Kartla alınmış online ödemenin iadesi sağlayıcıya gönderilir (iyzico aynı gün ise iptal, sonra iade; PayTR iade API'si). Sağlayıcı yanıt vermezse iade `pending` kalır ve kasada **Sonuçlandır** ile tekrar sorulur.
- `refunds` + `payment_transactions(type=refund)`; orijinal kayıt silinmez (DB trigger'ı). İade toplamı ödemeyi aşamaz (CHECK).

## Bilinen sınırlar

- iyzico alıcı için T.C. kimlik no ister; CosmosPos misafirden kimlik toplamaz ve iyzico'nun kendi e-ticaret eklentilerindeki gibi `11111111111` gönderir. Restoran bunu iyzico ile teyit etmelidir.
- Taksit, saklı kart, 3D'siz ödeme ve pazaryeri (alt üye işyeri) modeli yok.
- PayTR iFrame'i 3-D Secure için bankanın sayfasına yönlenir; bu yüzden yalnızca `/odeme/*` sayfalarında CSP `frame-src https:` açılır.

## Kasa tahsilatları

- `cash`: kasada alınan nakit. `card_manual`: ayrı POS cihazında çekilen kartın kasiyer kaydı.
- Online sipariş platformlarında kapıda ödeme, kendi kuryenizle teslimde nakit/kart olarak kaydedilir (bkz. [DELIVERY_INTEGRATION.md](DELIVERY_INTEGRATION.md)).

## Kaynaklar

- iyzico: <https://docs.iyzico.com> (Checkout Form, ödeme sorgulama, iptal/iade)
- PayTR: <https://dev.paytr.com> (iFrame API 1. ve 2. adım, durum sorgu, iade API)
