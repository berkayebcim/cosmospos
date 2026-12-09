# CosmosPos — Ürün Gereksinimleri (PRD)

> **CosmosPos** — Restaurant Management Platform · _Restoranınızı tek ekrandan yönetin._
> A product by **Galaxy's Code**

| Alan           | Değer                                              |
| -------------- | -------------------------------------------------- |
| Doküman sürümü | 1.0 (Faz 1)                                        |
| Durum          | Onaylanmış taslak — fazlar ilerledikçe güncellenir |
| Sahip          | Galaxy's Code ürün ekibi                           |

## 1. Ürün özeti

CosmosPos; restoran, kafe, lokanta, otel F&B ve benzeri işletmelerin QR menüden siparişe, mutfaktan garsona, kasadan stok ve raporlamaya kadar bütün operasyonunu tek platformda birleştiren, çok kiracılı (multi-tenant) bir SaaS ürünüdür.

Konumlandırma cümlesi: _Sipariş, mutfak, kasa, stok ve raporlar tek panelde._

## 2. Hedef kullanıcılar ve personalar

| Persona                        | Uygulama                     | Ana ihtiyaç                                                           |
| ------------------------------ | ---------------------------- | --------------------------------------------------------------------- |
| Platform Admin (Galaxy's Code) | Platform paneli              | Kiracıları, paketleri, abonelikleri ve sistem sağlığını yönetmek      |
| Restoran Sahibi                | Restoran paneli              | Tüm şubeleri tek yerden görmek, ciro/kârlılık takibi                  |
| Müdür / Şube Müdürü            | Restoran paneli              | Menü, masa, personel, vardiya, stok yönetimi                          |
| Kasa                           | POS ekranı                   | Hızlı adisyon, tahsilat, hesap bölme, gün sonu                        |
| Mutfak Sorumlusu / Personeli   | KDS                          | Siparişi doğru istasyonda görmek, kabul/hazırlık/hazır akışı          |
| Garson                         | Garson ekranı (mobil/tablet) | Masaları, hazır ürünleri, çağrıları görmek; teslim almak/servis etmek |
| Stok Sorumlusu                 | Restoran paneli              | Malzeme, reçete, sayım, fire, transfer                                |
| Misafir (son müşteri)          | QR menü (tarayıcı)           | Uygulama indirmeden menü, alerjen, sipariş, ödeme, takip              |

## 3. Uygulama alanları

1. Tanıtım sitesi (`www`)
2. SaaS platform yönetim paneli (`admin`)
3. Restoran yönetim paneli (`app`)
4. Mutfak ekranı — KDS (`app/kitchen`)
5. Garson ekranı (`app/waiter`)
6. Kasa / POS ekranı (`app/pos`)
7. Müşteri QR menüsü (`menu/{restaurant}/{branch}/{table-token}`)

Domainler ortam değişkenleriyle yapılandırılır; hiçbir domainin satın alındığı varsayılmaz (bkz. `ENVIRONMENT.md`).

## 4. Fonksiyonel gereksinimler (özet)

Ayrıntılı gereksinimler ana prompt'taki 05–19 numaralı bölümlerdir. Aşağıdaki tablo, her alanın ürün kararını ve kabul kriterini sabitler.

| #    | Alan          | Kritik karar                                                                     | Kabul kriteri                                                      |
| ---- | ------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| F-01 | Kiracı & şube | Her kayıt `tenant_id` taşır; şube verisi `branch_id` ile izole edilir            | Başka kiracının verisine API üzerinden erişim 404/403 döner (test) |
| F-02 | Kimlik & RBAC | İzin tabanlı (permission) kontrol backend'de zorunlu; roller izin kümeleridir    | Yetkisiz uç noktaya erişim 403 (test)                              |
| F-03 | Paketler      | Limitler `plan_features` tablosunda; koda sabitlenmez                            | Limit aşımında işlem reddedilir (test)                             |
| F-04 | Menü          | Ürün, varyant, ek/çıkarılabilir malzeme, alerjen, besin değeri                   | Bilinmeyen besin değeri `null` — arayüzde "Bilgi yok"              |
| F-05 | Masa & QR     | QR token ≥128 bit rastgele, yenilenebilir, eski token iptal                      | Eski token 404, yeni token doğru masaya çözülür (test)             |
| F-06 | Sipariş       | Fiyatlar backend'de hesaplanır; sipariş anında ürün snapshot'ı                   | Ürün fiyatı değişince geçmiş sipariş tutarı değişmez (test)        |
| F-07 | Mutfak        | Kalemler istasyon tipine göre biletlere bölünür; kısmi hazır desteklenir         | Sıcak/soğuk/içecek ayrı biletler (test)                            |
| F-08 | Servis        | "Mutfaktan teslim alındı" ve "Masaya teslim edildi" ayrı, personel+zaman kayıtlı | İki adım ayrı kaydedilir (test)                                    |
| F-09 | Kasa          | Her tahsilat ayrı `payments` satırı; finansal kayıt silinemez                    | 300 nakit + 400 kart + 300 online = 3 kayıt (test)                 |
| F-10 | Online ödeme  | Adapter mimarisi; başarı yalnızca imzası doğrulanmış webhook ile                 | Tekrarlanan webhook bir kez işlenir (test)                         |
| F-11 | Stok          | Reçete bazlı düşüm; düşüm anı şube ayarı; iptalde ters hareket                   | Stok hareketleri append-only (test)                                |
| F-12 | Rapor         | Raporlar yalnızca gerçek tablolardan hesaplanır                                  | Rapor toplamları ödeme kayıtlarıyla tutarlı (test)                 |
| F-13 | Bildirim      | WebSocket; kopmada REST ile yeniden senkron                                      | Yeniden bağlanınca güncel durum alınır                             |

## 5. Fonksiyonel olmayan gereksinimler

| Konu            | Hedef                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------- |
| Güvenlik        | Görsel tasarımdan önceliklidir. OWASP ASVS L2 hedeflenir. Bkz. `SECURITY.md`                |
| Performans      | Panel API p95 < 300 ms (tek şube, 10k sipariş/ay); QR menü LCP < 2.5 s (4G)                 |
| Erişilebilirlik | WCAG 2.2 AA hedefi; `prefers-reduced-motion` desteği                                        |
| Ölçek           | Başlangıçta modüler monolit; yatay ölçek için stateless API + Redis adapter                 |
| Veri            | Para: tam sayı kuruş (minor unit). Tarih: UTC (`timestamptz`), gösterim şube saat dilimiyle |
| Denetim         | Kritik işlemler `audit_logs`'a; finansal tablolar DB seviyesinde silinemez                  |
| Yerelleştirme   | Arayüz önce Türkçe, altyapı çok dilli (i18n)                                                |
| Tarayıcı        | Son 2 sürüm Chrome, Safari (iOS dahil), Edge, Firefox                                       |

## 6. Kapsam dışı (şimdilik)

- Fiziksel POS cihazı entegrasyonu — cihaz entegrasyonu olmadan kart tahsilatı yalnızca **manuel kayıt** olarak tutulur; otomatik tahsil edilmiş gibi davranılmaz.
- e-Fatura / e-Arşiv / ÖKC (yazar kasa) entegrasyonu — mali mevzuat danışmanlığı ve entegratör seçimi gerektirir (bkz. §8).
- Paket servis platformları (Yemeksepeti, Getir vb.) entegrasyonu.
- Native mobil uygulama (QR menü ve garson ekranı PWA olarak tasarlanır).

## 7. Ürün varsayımları (profesyonel kararlar)

| #    | Varsayım                                                                                                     | Gerekçe                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| A-01 | Bir kullanıcı tek bir kiracıya aittir; platform adminlerinin `tenant_id` değeri boştur                       | Personel hesapları işletmeye özeldir; çoklu-kiracı üyeliği ileride `memberships` tablosuyla eklenebilir |
| A-02 | Para birimi varsayılanı TRY; para tutarları kuruş cinsinden `INTEGER`                                        | Kayan nokta hatalarını ortadan kaldırır                                                                 |
| A-03 | Vergi oranları baz puan (`1000` = %10) olarak saklanır; menü fiyatları KDV dahildir                          | Türkiye'de menü fiyatları KDV dahil ilan edilir                                                         |
| A-04 | Ürün/kategori kataloğu kiracı seviyesindedir; şube bazında satış durumu ve fiyat farkı `branch_products` ile | Çok şubeli işletmelerde ortak menü + şube farkı yaygın ihtiyaçtır                                       |
| A-05 | Stok kartları kiracı seviyesinde, stok miktarları şube seviyesinde (`inventory_stocks`)                      | Reçeteler tek tanımlanır, düşüm şubeden yapılır                                                         |
| A-06 | Ürün bazlı / kişi bazlı ödeme, adisyonun bölünmesiyle yapılır                                                | Her alt adisyon kendi ödemelerine sahip olur; mutabakat basitleşir                                      |
| A-07 | QR token düz metin saklanır (yeniden yazdırma için), ≥128 bit entropi ve yenilenebilir                       | Token bir parola değil, masa erişim yetkisidir; iptal edilebilir                                        |
| A-08 | Varsayılan stok düşüm anı: sipariş mutfakta **kabul edildiğinde**                                            | Reddedilen siparişler stoğu etkilemez; şube ayarından değiştirilebilir                                  |

## 8. Dış karar gerektiren konular (tahmin yapılmayacak)

Bu konularda Galaxy's Code'dan bilgi/karar beklenir; o zamana kadar sandbox/adaptör arayüzü kullanılır:

1. **Ödeme kuruluşu** (ör. iyzico, PayTR, Param, Sipay vb. — TCMB lisanslı) ve sözleşme/API anahtarları.
2. **Domain** adları ve DNS/TLS sağlayıcısı.
3. **KVKK**: veri sorumlusu bilgileri, aydınlatma metni, VERBİS kaydı, yurt dışı aktarım (barındırma bölgesi) kararı — hukuk danışmanı onayı gerekir.
4. **Mali mevzuat**: adisyon/ön bilgi fişi ile mali belge ayrımı, e-Arşiv / ÖKC gereklilikleri — mali müşavir onayı gerekir.
5. **Barındırma** sağlayıcısı ve bölge (KVKK yurt dışı aktarım değerlendirmesiyle birlikte).
6. **E-posta / SMS** sağlayıcısı.

> CosmosPos hiçbir yerde hukuki uyumluluk garantisi vermez; dokümanlar teknik önlemleri tarif eder.

## 9. Başarı metrikleri

- QR'dan sipariş gönderimine medyan süre < 2 dk
- Mutfak ortalama hazırlama süresi ve servis süresi panelde ölçülebilir
- Gün sonunda kasa farkı (beklenen − sayılan) raporlanabilir
- Platform: aktif kiracı, deneme → ücretli dönüşüm, MRR

## 10. İlgili analiz dokümanları

- [Gereksinim analizi ve izlenebilirlik](REQUIREMENTS_ANALYSIS.md) — 157 gereksinim, faz ve durum
- [Eksik ve çelişkili gereksinimler](OPEN_ISSUES.md) — 39 madde, önerilen kararlar
- [Kullanıcı rolleri](USER_ROLES.md) — roller, giriş yöntemleri, ekran erişimi
- [Ekran envanteri](SCREEN_INVENTORY.md) — 7 uygulamanın tüm ekranları ve arayüz kalite tanımı
- [Geliştirme yol haritası](DEVELOPMENT_ROADMAP.md)
