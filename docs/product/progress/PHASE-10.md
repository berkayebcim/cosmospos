# Faz 10 — İlerleme Raporu

**Kapsam:** Stok kartları, tedarikçiler, şube stoğu, tedarik girişi, fire, sayım, düzeltme, şubeler arası transfer, reçeteler ve satışta otomatik stok düşümü, mutfakta eksik stok uyarısı · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

| Kontrol         | Komut                                       | Sonuç                                                                                    |
| --------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`                       | ✅                                                                                       |
| Format          | `npm run format:check`                      | ✅                                                                                       |
| Lint            | `npm run lint` (`--max-warnings=0`)         | ✅ 0 sorun                                                                               |
| TypeScript      | `npm run typecheck`                         | ✅                                                                                       |
| Migration       | `20261209070000_stock_movement_idempotency` | ✅ hareket tekrar koruması (tekil indeks), kritik seviye ve maliyet için CHECK kısıtları |
| Testler         | `npm test`                                  | ✅ 209/209 (shared 18, validation 11, api 160, web 20)                                   |
| Build           | `npm run build`                             | ✅ yeni rotalar: `/app/stock`, `/app/recipes`                                            |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                        | ✅                                                                                       |

**Canlı kontrol edilen akış (yerel demo):** Stok sayfasında 7 demo kalemi (tümü "Tükendi") → Dana kıyma için 20 kg tedarik girişi → miktar 20 kg, stok değeri ₺13.000, durum "Yeterli". Reçeteler sayfasında Cheeseburger reçetesi (4 malzeme, maliyet ₺134,30, maliyet oranı %42, brüt kâr ₺185,70), reçetesiz 3 ürün filtresi, reçete düzenleyici. Mutfak ekranında "Eksik stok: 6 kalem tükendi" uyarısı.

## Tamamlanan işler

- **Stok kartları** (işletme geneli): ad, birim (g, kg, ml, L, adet), birim maliyet, stok kodu, tedarikçi, aktiflik. Hareketi veya reçetesi olan kartın birimi değiştirilemez.
- **Tedarikçiler:** firma, yetkili, telefon, e-posta, vergi no, notlar.
- **Şube stoğu:** miktar, kritik seviye, durum (yeterli / azaldı / tükendi), stok değeri; filtre ve arama.
- **Hareketler** (değiştirilemez defter): tedarik girişi (birim maliyeti günceller), fire/zayi (gerekçeli), sayım (fark kaydı), düzeltme (gerekçeli, ±), şubeler arası transfer (iki bağlı hareket, yetersiz stokta 409). Her istek idempotent; denetim kaydı yazılır.
- **Reçeteler:** ürün geneli ve varyant bazında malzeme listesi, ekstraların stok kullanımı, maliyet / satış fiyatı / maliyet oranı; reçetesiz ürün filtresi.
- **Otomatik stok düşümü:** şube ayarına göre sipariş onayında, mutfakta hazır olunca veya ödeme alınınca reçete miktarı × adet düşer; çıkarılan malzeme ("soğansız") düşülmez, seçilen ekstranın malzemesi düşer. İptal/ret edilen siparişin düşümü bir kez geri alınır.
- **Mutfakta eksik stok:** mutfak ekranında tükenen/azalan kalemler (aşçı ve mutfak personeli görebilir; `kitchen_staff` rolüne `stock.view` eklendi).

## Alınan profesyonel kararlar

| Karar                                             | Gerekçe                                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Stok eksiye düşebilir, satış engellenmez          | Sayım gecikmesi yüzünden servis durmasın; eksi stok "Tükendi" olarak işaretlenir ve sayımla düzeltilir |
| Bakiyeler sabit sırayla kilitlenir (`FOR UPDATE`) | Eşzamanlı sipariş ve tedarik girişleri tutarlı kalır, kilitlenme (deadlock) oluşmaz                    |
| Stok kartı işletme geneli, miktar şube bazında    | Aynı malzeme tüm şubelerde tek kartla raporlanır; transfer mümkün olur                                 |
| Ürün menüde otomatik "tükendi" yapılmaz           | Malzeme sayımı ile menü görünürlüğü ayrı kararlardır; mutfak uyarısı + menüde elle kapatma (Faz 4)     |

## Bilinen sınırlamalar

- Satın alma siparişi / fatura belgesi (irsaliye eşleştirme) yok; tedarik girişi notunda irsaliye no tutulur. Gider raporu tedarik girişlerinin maliyetinden hesaplanacak (Faz 11).
- Ürün-malzeme bağlantısı (çıkarılabilir malzeme) stok kartına adla eşleşir; menüde malzemeye stok kartı seçme alanı yok.
