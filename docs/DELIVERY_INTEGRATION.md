# CosmosPos — Online Sipariş Platformları

> Durum (2026-12-12): **Trendyol Yemek, Getir Yemek ve Yemeksepeti bağlantıları yazıldı**; her birinin resmî belgesine göre davranan yerel bir taklit sunucuya karşı test edildi. **Gerçek platform hesabıyla canlı sipariş denenmedi**: bunun için restoranın platformdan alacağı anahtarlar (ve Yemeksepeti'nde entegrasyon ekibinin eklenti kaydı) gerekir. **Migros Yemek** kamuya açık bir sipariş API'si yayımlamadığı için imzalı webhook ve elle giriş ile çalışır; tahmine dayalı bir API yazılmadı.

## Platformlar

| Platform       | Siparişler nasıl gelir                                  | Restorandan istenen                                                                                      | Belgeler                              |
| -------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Trendyol Yemek | CosmosPos 30 sn'de bir paketleri çeker                  | Satıcı (cari) ID, API Key, API Secret, işlemi yapan panel kullanıcısının e-postası, restoran (mağaza) ID | <https://developers.tgoapps.com>      |
| Getir Yemek    | CosmosPos 30 sn'de bir aktif ve iptal siparişleri çeker | App Secret Key, Restaurant Secret Key, restoran ID                                                       | <https://developers.getir.com>        |
| Yemeksepeti    | Delivery Hero middleware siparişi CosmosPos'a gönderir  | Middleware kullanıcı adı/parola, middleware adresi, ortak JWT anahtarı, vendor (remote) ID               | <https://developers.deliveryhero.com> |
| Migros Yemek   | İmzalı webhook (entegratör) veya elle giriş             | Mağaza kodu                                                                                              | —                                     |

Kurulum: **Entegrasyonlar → Yemek platformları → Platform bağla** → anahtarları girin → **Bağlantı ayarları → Bağlantıyı sına**. Test geçen kanal açılır ve sipariş çekilmeye başlar; test geçmeyen kanala istek gönderilmez. Yemeksepeti'nde bağlantı ayarlarında gösterilen **eklenti adresi** (`<API_PUBLIC_URL>/api/v1/webhooks/yemeksepeti/<kanal>`) Yemeksepeti entegrasyon ekibine verilir.

## Akış

```
Platform siparişi
  ├─ Trendyol / Getir: DeliverySyncService.poll (30 sn)
  ├─ Yemeksepeti:      POST /webhooks/yemeksepeti/:kanal/order/:remoteId (HS512 JWT)
  ├─ Migros / entegratör: POST /webhooks/delivery/:kanal (HMAC imzalı)
  └─ elle giriş:       POST /delivery/channels/:id/orders
        ↓
  Ürün eşleştirme (platform ürün kodu → menü ürünü/varyant); seçenekler ve notlar mutfak notuna
        ↓
  orders (source = platform, external_order_id, delivery_info) → kabul → mutfak → hazır
        ↓  "Kuryeye teslim edildi"
  ödeme kaydı → adisyon kapanır → sipariş tamamlandı
        ↓
  delivery_outbox → DeliverySyncService.flush (10 sn) → platforma durum bildirimi
```

### Platforma giden bildirimler

| CosmosPos olayı          | Trendyol                               | Getir                             | Yemeksepeti                                |
| ------------------------ | -------------------------------------- | --------------------------------- | ------------------------------------------ |
| Kabul                    | `packages/picked` (+ hazırlama süresi) | `verify` / `verify-scheduled`     | `order_accepted` (+ hazır olma zamanı)     |
| Ret / iptal              | `packages/unsupplied` + neden          | `cancel` + Getir'in verdiği neden | `order_rejected` + neden                   |
| Mutfakta hazır           | `packages/invoiced`                    | `prepare`                         | `preparation-completed` (platform kuryesi) |
| Kuryeye verildi          | `manual-shipped` (kendi kurye)         | `handover` (Getir kuryesi)        | `order_picked_up` (kendi kurye / gel-al)   |
| Müşteriye teslim (düğme) | `manual-delivered`                     | `deliver` (kendi kurye)           | —                                          |

- Bir siparişin bildirimleri sırayla gider: önceki gönderilmeden sonraki gönderilmez.
- Geçici hatalar (ağ, 5xx, 409, 429) artan aralıklarla (15 sn → 15 dk) 8 kez denenir. Kalıcı hata (yanlış anahtar, geçersiz istek) tekrarlanmaz; kanal "son hata" gösterir ve `delivery.manage` yetkililerine bildirim gider: sipariş platformun kendi ekranından güncellenmelidir.
- Birden çok API sunucusu çalışsa da aynı bildirim bir kez gider (`FOR UPDATE SKIP LOCKED`).

### Kurallar

- **Tekrar koruması:** `(channel_id, external_order_id)` tekil; aynı sipariş ikinci kez gelirse aynı kayıt döner.
- **Eşleşmeyen ürün:** sipariş yazılmaz. Kanalda "son hata" görünür, bildirim sipariş başına **bir kez** gider (çekme her 30 sn'de tekrar dener). Yemeksepeti'ne `MENU_ACCOUNT_SETTINGS` nedeniyle ret döner.
- **Platform menüsü:** Trendyol ve Getir'de "Platform menüsünü getir" ürünleri listeler, aynı adlı menü ürünlerini önerir; kayıt kullanıcı onayıyla yapılır.
- **Tutar:** gelir menü fiyatıyla hesaplanır, platformun müşteriden aldığı tutar ayrıca saklanır.
- **Kapıda ödeme:** kendi kuryenizle teslimde nakit/kart olarak (`cash` / `card_manual`, yöntemi bilinmiyorsa `other`) kaydedilir; platform kuryesi veya önceden ödenmişse `online` (sağlayıcı = platform).
- **Platform iptali:** kuryeye verilmemiş sipariş iptal edilir, stok iade edilir.
- **Güvenlik:** anahtarlar AES-256-GCM ile şifreli; ekrana ve tahta yanıtına hiç dönmez. Yemeksepeti JWT'si yalnızca HS512 ve `service: middleware` ile kabul edilir; yanlış imza, süre, vendor kodu veya kanal aynı 401'i alır. Middleware adresi yalnızca `https://*.restaurant-partners.com` olabilir (SSRF koruması). Platform adresleri koda sabittir; yalnızca testler değiştirir.
- **Kişisel veri:** müşteri adı, telefon ve adres yalnızca `orders.delivery_info` içinde tutulur, denetim kayıtlarına yazılmaz.

## İmzalı webhook (Migros / entegratör)

Başlıklar: `X-CosmosPos-Timestamp: <unix saniye>`, `X-CosmosPos-Signature: sha256=<hex HMAC-SHA256(kanal anahtarı, "<timestamp>.<ham gövde>")>`. 5 dakikadan eski istekler, bilinmeyen kanallar ve yanlış imzalar aynı 401'i alır; kapalı kanal 503 döner.

```json
{
  "event": "order.created",
  "externalOrderId": "123456",
  "items": [{ "externalCode": "MG-BURGER", "quantity": 2, "note": null }],
  "note": "Zil çalışmıyor",
  "totalMinor": 58000,
  "delivery": {
    "customerName": "…",
    "phone": null,
    "address": "…",
    "courier": "platform",
    "paymentNote": null,
    "paymentType": "prepaid"
  }
}
```

```json
{ "event": "order.cancelled", "externalOrderId": "123456", "reason": "Müşteri iptali" }
```

## Doğrulanmamış noktalar

- Platformların canlı ortamında davranış (alan adları, hata kodları, Uber Eats'e taşınan Trendyol restoranlarında bazı uçların 404 dönmesi) gerçek anahtarla denenmeli.
- Getir'de `deliveryType` 2'nin restoran kuryesi olduğu varsayıldı; ödeme yöntemi yalnızca metin olarak geliyor.
- Yemeksepeti Türkiye'nin canlı middleware adresi kamuya açık değil; entegrasyon ekibinden alınır.
- Komisyon, API kullanım ücreti ve veri işleme sözleşmesi (KVKK) her platformla ayrıca netleştirilmelidir.
