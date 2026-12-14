# Yazar kasa (ÖKC) entegrasyonu ve köprü protokolü

CosmosPos tarayıcıda çalışır; yazar kasaya (yeni nesil ÖKC) doğrudan bağlanamaz. Fişi kasaya
bir **köprü** iletir:

- **Kablolu / yerel ağ (GMP3):** kasanın yanındaki bilgisayarda çalışan bir program. Üreticinin
  GMP3 kütüphanesiyle sepeti cihaza gönderir.
- **Kablosuz (TSM):** üreticinin bulut servisi. Sepeti cihaza üretici iletir.

Köprünün üreticiye özgü kısmı (sürücü) her marka için ayrı yazılır. Bunun için üreticinin
entegrasyon onayı, dokümanı ve test cihazı gerekir; hiçbir markanın herkese açık API'si yoktur.
Bir marka, ancak gerçek bir test cihazında denendikten sonra `FISCAL_READY_BRANDS` listesine
eklenir ve panelde "Hazır" görünür. Şu an bu liste boştur; tüm markalar "Hazırlanıyor"dur.

| Marka    | Örnek model       | Başvuru / not                                                                                  |
| -------- | ----------------- | ---------------------------------------------------------------------------------------------- |
| inPOS    | M530              | Eşleştirme inPOS'un uygulaması ve yetkili servis anahtarıyla yapılır                           |
| Hugin    | Tiger T300, FP300 | Üreticiden SDK istenmeli                                                                       |
| Beko     | 300TR, X30TR      | Token geliştirici portalı (TokenX Connect); başvuru Token'a, geliştirme test cihazıyla yapılır |
| PayGo    | SP630 Pro         | Üreticiden doküman istenmeli                                                                   |
| Ingenico | iWE280            | Üreticiden doküman istenmeli                                                                   |
| Pavo     | —                 | Üreticiden doküman istenmeli                                                                   |
| PAX      | —                 | Üreticiden doküman istenmeli                                                                   |

## Restoran tarafı

1. **Entegrasyonlar → Yazar kasa (ÖKC)** ekranında cihaz kaydedilir: şube, ad, marka, model,
   **mali sicil no**, bağlantı türü ve **KDV departmanları** (her KDV oranının cihazdaki
   departman numarası).
2. **Köprü anahtarı oluştur** ile `okc_…` anahtarı üretilir. Anahtar yalnızca bir kez gösterilir;
   veritabanında SHA-256 özeti saklanır. Yeni anahtar eskisini geçersiz kılar, iptal edilebilir.
3. Köprü anahtarla bağlanıp düzenli olarak bildirim gönderdiğinde (son 2 dakika içinde) cihaz
   "Köprü bağlı" olur.
4. Kasa ekranında tamamı ödenmiş adisyonda **Yazar kasaya gönder** görünür. Fişin durumu adisyonda
   izlenir: Sırada → Yazar kasada → Basıldı / Basılamadı.

## Kurallar

- Yalnızca **tamamı ödenmiş** (`paid` / `closed`) adisyon gönderilir.
- İade yapılmış, servis ücreti olan ya da satırlarla ödemeleri tutmayan adisyon reddedilir.
  Servis ücretinin KDV'si restoranın mali müşaviriyle belirleyeceği bir konudur; desteklenmez.
- Departmanı tanımlı olmayan KDV oranında ürün varsa adisyon reddedilir.
- Bir adisyon için aynı anda tek fiş olabilir; yalnızca **basılamadı** sonucundan sonra yeniden
  gönderilir. Bu kural veritabanında tekil indeksle de korunur.
- Fiş kayıtları silinmez (veritabanı tetikleyicisi).
- Köprüye verilen fişe 5 dakika içinde yanıt gelmezse durum **Sonuç bilinmiyor** olur ve
  **asla kendiliğinden yeniden gönderilmez** (mali fiş geri alınamaz). İade yetkisi olan bir
  kullanıcı cihazın son fişine bakıp "Basıldı" (fiş no ile) ya da "Basılmadı" der.
- Kart ile ödemeyi cihazın kendi POS'unda almak (ÖKC üzerinden tahsilat) bu sürümde yoktur;
  ödemeler kasada kaydedildiği gibi fişe yazılır (`cash`, `card`, `other`).

## Sepet

Tutarlar kuruş, KDV dahil. `lines` toplamı − `discountMinor` = `totalMinor` = `payments` toplamı.
Miktarına tam bölünmeyen satır ikiye ayrılır (3 × 333,33 = 1.000,00 → 2 × 333,33 + 1 × 333,34),
böylece cihazın toplamı adisyonla kuruşu kuruşuna aynı olur. İndirim ara toplam indirimi olarak
gönderilir.

```json
{
  "version": 1,
  "currency": "TRY",
  "checkNumber": 42,
  "lines": [
    {
      "name": "Burger",
      "quantity": 2,
      "unitPriceMinor": 30000,
      "amountMinor": 60000,
      "taxRateBps": 1000,
      "department": 1
    }
  ],
  "discountMinor": 0,
  "totalMinor": 60000,
  "payments": [{ "type": "cash", "amountMinor": 60000 }]
}
```

## Köprü protokolü

Her istekte `Authorization: Bearer okc_…` başlığı gönderilir. Geçersiz ya da iptal edilmiş
anahtar, ya da kasa modülü kullanılamayan işletme `401` alır. IP başına dakikada 300 istek.

| Yöntem | Yol                              | Gövde                                                                 | Yanıt                                                                                        |
| ------ | -------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| POST   | `/fiscal-bridge/heartbeat`       | `{version}` (köprü adı ve sürümü)                                     | `{deviceId, serialNo, isActive, queued}`. ~30 sn'de bir gönderilmeli                         |
| POST   | `/fiscal-bridge/jobs/claim`      | —                                                                     | `200 {id, device:{serialNo, brand, model, connection}, basket}` ya da iş yoksa `204`         |
| POST   | `/fiscal-bridge/jobs/:id/result` | `{status:"printed", fiscalNo, zNo?}` ya da `{status:"failed", error}` | `200 {status}`. Aynı sonucun tekrarı `200`; farklı ya da kasiyerin sonuçlandırdığı fiş `409` |

- Cihaz başına aynı anda tek iş verilir; köprü sonucu bildirmeden yenisini alamaz.
- Köprü, `serialNo` ile bağlı cihazın sicil numarasını karşılaştırmalı; tutmuyorsa basmadan
  `failed` bildirmelidir.
- Yazdırma başarısızsa (kâğıt, bağlantı, cihaz hatası) köprü `failed` ve okunur bir hata yazar;
  bu metin kasiyere aynen gösterilir.
