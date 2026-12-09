# Faz 12 — İlerleme Raporu

**Kapsam:** Abonelik, paket limitleri ve modülleri, paket değişikliği talebi, abonelik yaşam döngüsü, abonelik faturaları, platform paket ve abonelik yönetimi · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

| Kontrol        | Komut                                 | Sonuç                                                                                                                                 |
| -------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Marka taraması | `npm run brand:check`                 | ✅                                                                                                                                    |
| Format         | `npm run format:check`                | ✅                                                                                                                                    |
| Lint           | `npm run lint` (`--max-warnings=0`)   | ✅ 0 sorun                                                                                                                            |
| TypeScript     | `npm run typecheck`                   | ✅                                                                                                                                    |
| Migration      | `20261209120000_subscription_billing` | ✅ `plan_change_requests` (RLS, silme yasağı, kiracı başına tek bekleyen talep), fatura ödeme alanları, "ödendi ⇔ ödeme tarihi" CHECK |
| Testler        | `npm test`                            | ✅ 219/219 (shared 18, validation 11, api 169, web 21)                                                                                |
| Build          | `npm run build`                       | ✅ yeni rotalar: `/app/subscription`, `/admin/subscriptions`, `/admin/plans`                                                          |
| Canlı kontrol  | Tarayıcıda                            | ✅ Abonelik sayfası (demo, müdür rolü): Pro paket, deneme durumu, kullanım çubukları, paket karşılaştırması                           |

## Tamamlanan işler

- **Paket modülleri API'de zorunlu:** mutfak, garson, kasa/ödemeler, stok/reçeteler ve raporlar/giderler uç noktaları paket modülüne bağlandı (`@RequireModule`). Pakette olmayan modül `403 module_not_in_plan`, aktif olmayan abonelik `403 subscription_required` döner. Menü, masa, QR ve sipariş kayıtları abonelik bitse de erişilebilir kalır.
- **Limitler:** şube ve kullanıcıya ek olarak masa limiti uygulanıyor. Platform, restorana özel limit veya modül tanımlayabiliyor (paketteki değerin yerine geçer, kaldırılabilir).
- **Menü pakete göre:** oturum bilgisine paket, durum ve modüller eklendi; paketinde olmayan ekranlar menüde görünmez.
- **Uyarı bandı:** ödeme bekleniyor, süre doldu, sona erdi, yenileme durduruldu ve son 7 gün kalan deneme için tüm ekranlarda uyarı.
- **Abonelik sayfası (işletme):** mevcut paket ve durum, dönem/deneme bitişi, kullanım (şube, kullanıcı, masa), aylık/yıllık paket karşılaştırması, paket değişikliği talebi ve geri çekme, dönem sonunda yenilemeyi durdurma/yeniden açma, faturalar, talep geçmişi.
- **Platform Abonelikler:** arama, durum filtresi, bekleyen talepler; çekmecede talebi onaylama/reddetme (karar notuyla, sahibe bildirim), paket/dönem/durum/tarih değişikliği (gerekçe zorunlu, denetim kaydı), restorana özel limit ve modüller, fatura oluşturma, havale/EFT ile alınan ödemeyi kaydetme (dekont no zorunlu), faturayı iptal etme.
- **Platform Paketler:** fiyat (vergi hariç), deneme süresi, açıklama, limitler, modüller, satışta/gizli.
- **Platform Genel Bakış:** MRR, ARR (demo hesaplar hariç), bekleyen talep, ödenmemiş fatura, son 30 günde tahsil edilen.
- **Yaşam döngüsü (10 dakikada bir):** deneme bitti → süresi doldu; dönem bitti → ödeme bekleniyor (7 gün ek süre, modüller açık) → süresi doldu; yenileme durdurulduysa dönem sonunda → sona erdi. Her geçişte sahibe bildirim ve denetim kaydı. Fatura ödendi olarak kaydedilince abonelik aktif olur ve fatura dönemi sonuna uzar.

## Alınan profesyonel kararlar

- **Sahte ödeme yok:** online abonelik tahsilatı "entegrasyon bekliyor". Faturalar havale/EFT ile ödenir; yalnızca platform yöneticisi, dekont/referans numarasıyla ödemeyi kaydeder.
- **Vergi oranı tahmin edilmez:** fatura oluştururken KDV oranı her seferinde elle girilir (mali müşavirle doğrulanmalı). Bu kayıtlar resmî e-fatura yerine geçmez.
- **Paket fiyatları 0:** gerçek fiyatlar ürün sahibi tarafından Paketler ekranından girilecek.
- Abonelik bitince işletmenin kayıtlarına erişim kesilmez; yalnızca ücretli modüller kapanır.
- Plan bilgisi API'de 30 sn önbelleklenir; abonelik değişen her işlemde önbellek hemen temizlenir.

## Açık kalanlar

- Online abonelik ödemesi (iyzico / PayTR / Stripe vb.) ve e-fatura: sağlayıcı seçimi bekleniyor.
- Platform yönetici ekranları tarayıcıda canlı denenmedi (platform girişinde zorunlu MFA); uç noktaları entegrasyon testleriyle doğrulandı.
