# Faz 6 — İlerleme Raporu

**Kapsam:** Sipariş motoru (QR ve personel), durum makinesi, masa oturumu ve adisyon açılışı, QR menüde sepet ve sipariş takibi, panelde Siparişler ekranı · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

Hepsi bu makinede, gerçek PostgreSQL 18'e karşı çalıştırıldı.

| Kontrol         | Komut                               | Sonuç                                                                            |
| --------------- | ----------------------------------- | -------------------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`               | ✅                                                                               |
| Format          | `npm run format:check`              | ✅                                                                               |
| Lint            | `npm run lint` (`--max-warnings=0`) | ✅ 0 sorun                                                                       |
| TypeScript      | `npm run typecheck`                 | ✅                                                                               |
| Migration       | Şema değişikliği yok                | ✅ Faz 1 tabloları, kısıtları ve değiştirilemez kayıt tetikleyicileri kullanıldı |
| Testler         | `npm test`                          | ✅ 181/181 (shared 18, validation 11, api birim 24, api entegrasyon 108, web 20) |
| Build           | `npm run build`                     | ✅ yeni rota: `/app/orders`                                                      |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                | ✅                                                                               |

**Canlı kontrol edilen akış (gerçek veritabanı):** müşteri mobil görünümde (375 px) masa 1'in QR bağlantısını açtı → Cheeseburger'e ekstra cheddar seçti (fiyat canlı 355 TL) → sepete ekledi → siparişi gönderdi → "Siparişlerim" ekranı "Onay bekliyor" gösterdi. Panelde (müdür) Siparişler ekranında sipariş #1 göründü; detayda kalem, ekstra, istasyon, alerjen sayısı, içerdiği KDV (32,27 TL) ve durum geçmişi (Müşteri → Sistem) doğruydu → "Onayla" → müşteri ekranı birkaç saniye içinde "Onaylandı"ya geçti. Şube kapalıyken menü yalnızca inceleme modunda açıldı (seçenekler pasif, sepet yok).

> Test için demo şubenin çalışma saatleri geçici olarak 24 saate açıldı ve test sonrası eski haline (09:00–23:00) getirildi.

## Tamamlanan işler

- **Sunucu tarafı fiyatlama:** birim fiyat varyanttan, yoksa şube fiyatından, yoksa genel fiyattan; ekstra fiyat farkları eklenir. İstemcinin gönderdiği fiyat alanları yok sayılır. Menü fiyatları KDV dahildir; satır KDV'si tutarın içinden ayrıştırılır (kuruş hassasiyetinde, tamsayı).
- **Kalem doğrulaması:** pasif/silinmiş/şubede satışa kapalı ürün ve gizli kategori reddedilir; tükenmiş ürün 409; varyant zorunluluğu; ekstra grubu en az/en fazla kuralı ("seçim" grubunda en fazla 1); ekstra ürüne bağlı gruptan olmalı; yalnızca çıkarılabilir malzeme çıkarılır; satır başına en fazla 50 adet, sipariş başına 50 satır.
- **Anlık görüntü:** ürün adı, varyant adı, istasyon, birim fiyat, KDV oranı, alerjen kodları, "içerebilir" alerjenleri, çıkarılan malzemeler ve kategori sipariş anında kopyalanır; sonraki menü değişiklikleri geçmiş siparişi değiştirmez.
- **İdempotency:** her sipariş istemcinin ürettiği UUID ile gelir; ağ kopması sonrası tekrar gönderim ikinci sipariş oluşturmaz (veritabanında benzersiz kısıt).
- **Masa oturumu ve adisyon:** masanın ilk siparişi oturumu ve adisyonu açar (masa başına tek açık oturum veritabanı kısıtıyla); sonraki siparişler aynı adisyona eklenir. Masasız kasa siparişi kendi adisyonunu açar. Sipariş ve adisyon numaraları şube bazında boşluksuz artar.
- **Durum makinesi:** `placed → pending_acceptance → accepted`; QR siparişleri şube ayarı açıksa onay bekler, personel siparişleri otomatik onaylanır. Ret ve iptal gerekçe ister, kalemleri durdurur, adisyon satırlarını düşer ve adisyon toplamını yeniden hesaplar. Her geçiş değiştirilemez `order_status_history` tablosuna yazılır (kim, ne zaman, gerekçe); geçersiz geçiş 409. Eşzamanlı işlemler satır kilidiyle sıralanır.
- **Masa durumu** elle değil siparişlerden türetilir: boş → sipariş bekliyor → hazırlanıyor → servis bekliyor → hesap açık.
- **Misafir menüsü:** sepet cihazda masa bazında saklanır (menüden kalkan ürün otomatik düşer); seçenek, ekstra (kurala göre radyo/onay kutusu, zorunlu grup uyarısı), çıkarılacak malzeme, not, adet; sipariş notu; gönderim; "Siparişlerim" ile yalnızca bu cihazın siparişleri ve aşama çubuğu (10 sn'de bir ve sekmeye dönüldüğünde yenilenir).
- **Panel:** Siparişler ekranı (Aktif / Onay bekleyen / Hazır / Kapanan / Tümü, sayaçlar, bekleme süresi), sipariş detayı (kalemler, ekstralar, çıkarılanlar, notlar, istasyon, KDV, durum geçmişi), onay / ret / iptal.

## Alınan profesyonel kararlar

| Karar                                                                 | Gerekçe                                                                                                   |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Fiyat ve KDV yalnızca sunucuda hesaplanır                             | İstemci verisi değiştirilebilir; finansal tutarlar tek kaynaktan gelmeli                                  |
| Misafir, yalnızca kendi cihazının siparişlerini görür                 | Aynı masadaki diğer kişilerin siparişleri kişisel veridir; cihaz kimliği rastgele ve kişisel veri içermez |
| Şube kapalıyken QR siparişi reddedilir (saat tanımsızsa kabul edilir) | Kapalı şubeye düşen sipariş karşılanamaz; saat girilmemiş işletme engellenmez                             |
| Personel siparişi otomatik onaylanır                                  | Onay adımı QR'dan gelen siparişin personelce doğrulanması içindir; personel zaten kendisi girmiştir       |
| Canlı güncelleme şimdilik kısa aralıklı yenileme                      | Gerçek veriyle çalışır; WebSocket anlık bildirim Faz 11'de aynı uç noktaların üzerine eklenecek           |
| Mutfak fişleri Faz 7'ye bırakıldı                                     | İstasyon yönetimi ve KDS ekranıyla birlikte tasarlanmalı; sipariş kalemleri istasyon türünü zaten taşıyor |

## Bilinen sınırlamalar

- Mutfak fişi (istasyon bazında) ve KDS Faz 7'de; şu an onaylanan sipariş "Onaylandı" durumunda kalır.
- Garsonun masada sipariş alma ekranı Faz 8'de (API hazır: `POST /branches/:id/orders`).
- Ödeme ve adisyon kapatma Faz 9'da.
- WebSocket ile anlık bildirim Faz 11'de.
