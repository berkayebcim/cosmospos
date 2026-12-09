# CosmosPos — Ödeme Entegrasyonu

> Durum: Kasa tahsilatları (nakit, POS cihazı kart kaydı, diğer), iade ve gün sonu Faz 9'da teslim edildi. **Online ödeme: entegrasyon bekliyor** — ödeme kuruluşu seçilmedi. Sahte ödeme üretmemek için sandbox adaptörü de eklenmedi; aşağıdaki adaptör arayüzü, kuruluş seçildiğinde uygulanacak tasarımdır.

## İki ayrı finansal akış

| Akış                    | Tablolar                                                        | Para kimden kime                                            |
| ----------------------- | --------------------------------------------------------------- | ----------------------------------------------------------- |
| Misafir yemek ödemeleri | `payments`, `payment_transactions`, `refunds`, `webhook_events` | Misafir → restoran (restoranın kendi ödeme kuruluşu hesabı) |
| SaaS abonelik           | `subscriptions`, `subscription_invoices`                        | Restoran → Galaxy's Code                                    |

## Adaptör arayüzü (entegrasyon bekliyor)

```ts
interface PaymentProvider {
  readonly code: string; // 'sandbox', ileride ör. 'iyzico'
  initiate(
    input: InitiatePaymentInput,
  ): Promise<{ redirectUrl: string; providerPaymentId: string }>;
  verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string>): boolean;
  parseWebhook(rawBody: Buffer): ProviderEvent; // eventId, providerPaymentId, status, amountMinor
  refund(
    input: RefundInput,
  ): Promise<{ providerRefundId: string; status: 'pending' | 'succeeded' | 'failed' }>;
}
```

## Online ödeme akışı

1. Sipariş/adisyon oluşur; **tutarı backend hesaplar** (istemci tutarına güvenilmez).
2. `payments` satırı `pending`, `idempotency_key` ile oluşturulur.
3. `initiate` → kullanıcı sağlayıcının güvenli ödeme sayfasına yönlendirilir (kart verisi CosmosPos'a hiç gelmez).
4. Webhook gelir → ham gövde üzerinden **imza doğrulanır**.
5. `webhook_events (provider, event_id)` unique → tekrar eden webhook bir kez işlenir.
6. Tek transaction içinde: `payment_transactions` kaydı, `payments.status`, adisyon `paid_minor`, sipariş `payment_status`.
7. Bildirim gönderilir.
8. Tarayıcı dönüş sayfası yalnızca durumu **okur**; ödemeyi başarılı saymaz.

## Kasa tahsilatları

- `cash`: kasada alınan nakit.
- `card_manual`: ayrı bir POS cihazında çekilen kartın kaydı. Cihaz entegrasyonu yokken CosmosPos "tahsil edildi" demez; kasiyerin kaydıdır ve gün sonunda mutabakata girer.
- Çoklu/kısmi ödeme: her tender ayrı `payments` satırı.

## İade

- Yalnızca `payment.refund` izni olan roller (Sahip, Müdür, Şube Müdürü).
- `refunds` + `payment_transactions(type=refund)`; `payments.refunded_minor` artar; orijinal kayıt silinmez (DB trigger'ı ile engellenir). İade toplamı ödeme + bahşişi aşamaz (CHECK).

## Seçim için gerekenler (Galaxy's Code'dan)

Ödeme kuruluşu (TCMB lisanslı), alt üye işyeri/pazaryeri modeli (restoran başına ayrı hesap mı, platform modeli mi), komisyon yapısı, sandbox ve canlı API anahtarları, webhook imza yöntemi.
