# CosmosPos — Online Sipariş Platformları

> Durum: Kanal yönetimi, ürün eşleştirme, imzalı sipariş girişi (webhook), elle sipariş girişi, kabul/ret, mutfak ve stok akışı, kurye teslimi ve platform ön ödemesinin gelir kaydı **çalışıyor**. **Resmî platform API bağlantıları: entegrasyon bekliyor.** Platformlar sipariş API'lerini yalnızca onaylı entegrasyon ortaklarına açıyor. Bu yüzden tahmine dayalı ya da resmî olmayan bir API çağrısı yazılmadı ve sahte sipariş üretilmiyor.

## Akış

```
Platform siparişi
  ├─ (a) imzalı webhook  POST /api/v1/webhooks/delivery/:channelId   ← entegratör / ileride resmî adaptör
  └─ (b) elle giriş      POST /api/v1/delivery/channels/:id/orders   ← platform tabletindeki sipariş
        ↓
  Ürün eşleştirme (platform ürün kodu → menü ürünü/varyant), fiyatlar menüden
        ↓
  orders (source = yemeksepeti | getir | trendyol | migros, channel_id, external_order_id)
        ↓  kabul (elle ya da otomatik)
  Mutfak fişleri → stok düşümü (tetik ayarına göre) → hazır
        ↓  "Kuryeye teslim edildi"
  payments (method = online, provider = platform) → adisyon kapanır → sipariş tamamlandı → gelir raporu
        ↓
  delivery_outbox: accept / reject / picked_up bildirimleri platforma iletilmek üzere sırada
```

- **Tekrar koruması:** aynı kanal ve aynı platform sipariş numarası bir kez sipariş olur (`(channel_id, external_order_id)` tekil). Webhook tekrar gelirse `duplicate` döner.
- **Eşleşmeyen ürün:** sipariş hiç yazılmaz (422). Kanalda "son hata" görünür ve `delivery.manage` yetkilerine bildirim gider.
- **Tutar farkı:** gelir menü fiyatıyla hesaplanır. Platformun müşteriden aldığı tutar (`external_total_minor`) ayrıca saklanır ve kartta gösterilir.
- **Platform iptali:** `order.cancelled` olayı kuryeye verilmemiş siparişi iptal eder ve stok iade edilir.
- **Kişisel veri:** müşteri adı, telefon ve adres yalnızca `orders.delivery_info` alanında tutulur, denetim kayıtlarına yazılmaz.

## İmzalı webhook biçimi

Başlıklar:

- `X-CosmosPos-Timestamp: <unix saniye>`
- `X-CosmosPos-Signature: sha256=<hex HMAC-SHA256(kanal anahtarı, "<timestamp>.<ham gövde>")>`

5 dakikadan eski istekler, bilinmeyen kanallar ve yanlış imzalar aynı 401 yanıtını alır (kanal tahmin edilemez). Kapalı kanal 503 döner.

```json
{
  "event": "order.created",
  "externalOrderId": "123456",
  "items": [{ "externalCode": "YS-BURGER", "quantity": 2, "note": null }],
  "note": "Zil çalışmıyor",
  "totalMinor": 58000,
  "delivery": {
    "customerName": "…",
    "phone": null,
    "address": "…",
    "courier": "platform",
    "paymentNote": null
  }
}
```

```json
{ "event": "order.cancelled", "externalOrderId": "123456", "reason": "Müşteri iptali" }
```

Anahtar kanal oluşturulurken **bir kez** gösterilir. Şifreli (AES-256-GCM, kanal kimliğine bağlı) saklanır ve Ayarlar'dan yenilenebilir.

## Adaptör arayüzü (entegrasyon bekliyor)

`apps/api/src/delivery/adapters.ts` içindeki `DeliveryAdapter`, platforma durum bildirimi (`sendStatus`) gönderir. `DELIVERY_ADAPTERS` bilerek boş bırakıldı. Bir platformun resmî dokümanı ve ortak erişimi alındığında:

1. O platform için `DeliveryAdapter` yazılır (resmî dokümana göre).
2. Gelen sipariş biçimi `deliveryWebhookOrderSchema` biçimine çevrilir (ör. `POST /webhooks/<platform>`).
3. Bekleyen `delivery_outbox` kayıtları (`waiting_adapter`) `pending` yapılarak gönderilir.

## Platformlara erişim nasıl alınır

İki katman vardır:

- **Galaxy's Code:** POS/entegrasyon ortağı olarak başvurur. Bu bir kez yapılır ve tüm restoranlar için geçerlidir.
- **Her restoran:** kendi mağaza kodunu ve (platform istiyorsa) API bilgilerini kendi satıcı panelinden alıp CosmosPos'a girer.

| Platform                    | Ortaklık yolu                                                                                                                                                                                                                                                                         | Restorandan istenen                                                                        | Kaynak                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Yemeksepeti (Delivery Hero) | Delivery Hero POS Integration Middleware: POS sağlayıcı bir eklenti geliştirir. Asgari gereksinim sipariş webhook'udur, durum bildirimi isteğe bağlıdır. Partner API çağrıları OAuth Bearer token ile yapılır. Sipariş POS'a ancak restoran Vendor App'te kabul ettikten sonra gelir. | Vendor (restoran) kodu                                                                     | developer.yemeksepeti.com, developers.deliveryhero.com/documentation/pos.html |
| Getir Yemek                 | GetirFood API (developers.getir.com/food). Erişim için Getir ile iletişime geçilir. Siparişler entegratörün sunucusuna gönderilir.                                                                                                                                                    | Restoran kimliği, Getir'in verdiği API bilgileri                                           | developers.getir.com/food                                                     |
| Trendyol Yemek              | Trendyol geliştirici portalı, "Trendyol Yemek Entegrasyonu" başlığı (doğrulanmadı).                                                                                                                                                                                                   | Satıcı panelindeki "Entegrasyon Bilgileri" (satıcı kimliği, API anahtarı ve gizli anahtar) | developers.trendyol.com                                                       |
| Migros Yemek                | Kamuya açık entegrasyon dokümanı bulunamadı; Migros ile görüşülmeli.                                                                                                                                                                                                                  | Mağaza kodu                                                                                | —                                                                             |

Bu bilgiler 2026-12 itibarıyla kamuya açık sayfalardan derlendi ve sözleşme şartları doğrulanmadı. Komisyon, API kullanım ücreti ve veri işleme sözleşmesi (KVKK) platformla ayrıca netleştirilmelidir.
