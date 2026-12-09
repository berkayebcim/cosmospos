# Faz 9 — İlerleme Raporu

**Kapsam:** Kasa (POS), adisyon, tahsilat, indirim, satır iptali, iade, Ödemeler listesi, Gün Sonu · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı (online ödeme ve mali belge: entegrasyon bekliyor)

## Doğrulama sonuçları

| Kontrol         | Komut                                    | Sonuç                                                                      |
| --------------- | ---------------------------------------- | -------------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`                    | ✅                                                                         |
| Format          | `npm run format:check`                   | ✅                                                                         |
| Lint            | `npm run lint` (`--max-warnings=0`)      | ✅ 0 sorun                                                                 |
| TypeScript      | `npm run typecheck`                      | ✅                                                                         |
| Migration       | `20261209053000_check_discount_reversal` | ✅ `discount_reversal` türü, `reverses_id` (tekil, FK), tutarlılık CHECK'i |
| Testler         | `npm test`                               | ✅ 202/202 (shared 18, validation 11, api 153, web 20)                     |
| Build           | `npm run build`                          | ✅ yeni rotalar: `/app/pos`, `/app/payments`, `/app/day-end`               |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                     | ✅                                                                         |

**Canlı kontrol edilen akış (gerçek veritabanı, yerel demo):** Kasa ekranında açık adisyonlar (Masa 1 ₺1.025, Masa 2 ₺840) → Masa 2 açıldı (KDV %10 matrah/vergi ayrımı doğru) → "Kişi başı böl" 2 → ₺420 nakit, ₺500 alındı, para üstü ₺80 gösterildi → adisyon "Kısmen ödendi" → kalan ₺420 kart (POS cihazı) → "Ödendi" (mutfakta sipariş sürdüğü için masa açık kalır; son ürün servis edilince kapanır). Masa 1'de %10 indirim (₺922,50) → geri alındı (karşı kayıtla, ₺1.025). Ödemeler ekranında iki ödeme; Gün Sonu'nda brüt ₺840, beklenen nakit ₺420, 1 açık adisyon uyarısı. Mobil (375 px) kasada yatay taşma yok.

## Tamamlanan işler

- **Kasa ekranı:** açık / ödenen adisyon listesi (masa, süre, kalem, serviste sipariş, kalan tutar; 10 sn yenileme), adisyon detayı: satırlar (sipariş no, ekstra/çıkarılan), ara toplam, indirimler, KDV oranına göre matrah ve vergi, toplam, ödenen, kalan.
- **Tahsilat:** nakit (alınan tutar, hızlı banknot düğmeleri, para üstü), kart (işletmenin POS cihazında çekilen kartın kaydı, slip no), diğer (ör. yemek kartı, açıklamalı); bahşiş; kısmi ve çoklu ödeme; kalanı kişi sayısına eşit bölme. Her ödeme idempotent (ağ tekrarında çift kayıt yok); tutar kalanı aşamaz (409).
- **İndirim:** yüzde veya tutar, zorunlu gerekçe, kalan tutarı aşamaz; geri alma silme değil karşı kayıttır (`discount_reversal`, bir indirim bir kez). KDV indirim oranında azalır.
- **Satır iptali:** gerekçeli; satır adisyonda üstü çizili kalır; ödenen tutar yeni toplamı aşacaksa 409. Denetim kaydı.
- **İade:** yalnızca `payment.refund` yetkisi; ödeme + bahşişi aşamaz, idempotent; ödeme durumu kısmi iade / iade edildi olur.
- **Oturum kapanışı:** adisyon ödenip masadaki tüm siparişler servis edildiğinde (veya iptal/ret) siparişler "tamamlandı", adisyon "kapandı", masa oturumu kapanır, masa boşalır. Önce ödeme sonra servis sırası da desteklenir.
- **Ödemeler:** güne göre tahsilat listesi (saat, adisyon, yöntem, alan kişi, slip no, bahşiş, iade, durum).
- **Gün Sonu:** brüt, iade, net, bahşiş, yönteme göre dağılım, indirim, iptal satırı, sipariş/iptal sayısı, beklenen nakit; sayılan nakit ve fark ile değiştirilemez gün sonu kaydı (aynı gün ikinci kez 409, gelecek tarih 400). Gün, şubenin saat diliminde hesaplanır (yaz saati güvenli).
- **Bilgi fişi:** adisyon fişi yazdırma (80 mm). Fişte "mali değeri yoktur" yazar.

## Alınan profesyonel kararlar

| Karar                                                | Gerekçe                                                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Online kart ödemesi ve sandbox **eklenmedi**         | Ödeme kuruluşu seçilmedi; "sahte ödeme" üretilmez. Kasa yalnızca gerçekte alınan nakit / POS cihazı kartını kaydeder |
| İndirim geri alma karşı kayıtla                      | `check_adjustments` değiştirilemez defter; finansal hareket silinmez                                                 |
| İade ile para iadesi ayrı                            | CosmosPos parayı taşımaz; kayıt kasiyerin müşteriye aynı yöntemle verdiği iadeyi belgeler                            |
| Ödenen adisyon servis bitene kadar masayı kapatmaz   | Masa erken boşalırsa yeni misafir aynı masaya oturtulup karışıklık olur                                              |
| Gün sonu açık adisyon varken de alınabilir (uyarılı) | Gece yarısını geçen masalar günü kilitlemesin; ödeme, alındığı günün kaydına girer                                   |
| Kasiyer: indirim, iade ve gün sonu yok               | Yetki ayrımı (USER_ROLES.md); müdür/sahip onayı gerektiren işlemler                                                  |

## Entegrasyon bekliyor

- **Online ödeme** (QR menüden kartla ödeme): ödeme kuruluşu, sözleşme modeli ve API anahtarları Galaxy's Code'dan gelmeli (PAYMENT_INTEGRATION.md).
- **Mali belge** (e-Arşiv fatura / ÖKC / yeni nesil yazar kasa): hukuki ve entegratör kararı gerekir. Şu an yalnızca bilgi fişi basılır.
- **POS cihazı entegrasyonu:** kart tutarı cihaza otomatik gönderilmez; kasiyer kaydı girer.

## Bilinen sınırlamalar

- Ürün bazlı hesap bölme, masa taşıma/birleştirme ve masasız (gel-al) satış ekranı sonraki fazlara bırakıldı; eşit bölme ve kısmi ödeme bu fazda.
- Servis ücreti alanı veri modelinde var, arayüzde yok.
- Anlık güncelleme (WebSocket) Faz 11'de; kasa listesi 10 sn'de bir yenilenir.
