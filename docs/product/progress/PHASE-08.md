# Faz 8 — İlerleme Raporu

**Kapsam:** Garson ekranı, masada sipariş alma, servis teslim akışı, QR'dan garson çağırma / hesap isteme · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

| Kontrol         | Komut                               | Sonuç                                                                     |
| --------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`               | ✅                                                                        |
| Format          | `npm run format:check`              | ✅                                                                        |
| Lint            | `npm run lint` (`--max-warnings=0`) | ✅ 0 sorun                                                                |
| TypeScript      | `npm run typecheck`                 | ✅                                                                        |
| Migration       | Şema değişikliği yok                | ✅ Faz 1'deki `service_deliveries` ve `waiter_calls` tabloları kullanıldı |
| Testler         | `npm test`                          | ✅ 191/191 (shared 18, validation 11, api 142, web 20)                    |
| Build           | `npm run build`                     | ✅ yeni rota: `/app/waiters`                                              |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                | ✅                                                                        |

**Canlı kontrol edilen akış (gerçek veritabanı):** müşteri mobil QR menüde "Garson çağır"a bastı (düğme "Garson çağrıldı" oldu) → panelde Garson ekranında masa 1 kartında çağrı ve 3 hazır ürün rozeti, hesap ₺1.380 → masa detayında "İlgileniyorum" (müşteri ekranı "Garson geliyor" gösterdi) → Cheeseburger "Teslim al" ("Demo Müdür aldı") → "Tümünü servis et" → çağrı "Tamamlandı". Masa 2'de "Sipariş al": iki Tiramisu tek dokunuşla, Margherita büyük boy + mantar (₺450) seçenek penceresiyle eklendi → sepet ₺840 → gönderildi → masa 2 "Hazırlanıyor", sipariş onay beklemeden mutfağa düştü.

> Faz 6 testinde mutfak yönlendirmesinden (Faz 7) önce onaylanmış kalan demo sipariş #1, panelden gerekçesiyle iptal edildi (gerçek kullanımda bu durum oluşmaz: onay artık her zaman fiş açar).

## Tamamlanan işler

- **Garson panosu:** şubenin masaları (durum rengi, açık kalma süresi, açık adisyon toplamı, sipariş sayısı, hazır ürün ve çağrı rozetleri), servis bekleyen ürünler (masaya göre gruplu; ekstra, çıkarılan, not, istasyon, kaç dakikadır hazır, kim teslim aldı), açık çağrılar. 5 saniyede bir yenilenir; yeni çağrı veya hazır ürün geldiğinde isteğe bağlı sesli uyarı.
- **Servis akışı:** "Teslim al" (hazır → teslim alındı) ve "Servis et" (hazır/teslim alındı → servis edildi; doğrudan servis edilen ürün aynı kişi tarafından teslim alınmış sayılır). Toplu işlem atomiktir: biri uygun değilse hiçbiri değişmez (409). Her kalem geçişi geçmişe yazılır; sipariş durumu teslim alındı → servis edildi olarak ilerler; tüm siparişler servis edilince masa "hesap açık" olur.
- **Çağrılar:** QR menüde "Garson çağır" ve "Hesap iste". Aynı masa ve neden için tek açık çağrı tutulur (tekrar basmak yeni çağrı açmaz, IP başına dakikada 6 istek sınırı). Garson "İlgileniyorum" / "Tamamlandı"; müşteri ekranı "Garson geliyor"/"Hesap geliyor" gösterir. Müşteriye personel adı gönderilmez.
- **Masada sipariş alma:** şube fiyatlı menü (QR menüyle aynı kaynak), arama, kategori, seçeneği olmayan ürünü tek dokunuşla ekleme, seçenekli üründe varyant/ekstra/malzeme çıkarma penceresi, sepet ve sipariş notu. Sipariş tekrar gönderimde çift oluşmaz (idempotency), onay beklemeden mutfağa düşer, ilk siparişte masa oturumu ve adisyon açılır.

## Alınan profesyonel kararlar

| Karar                                                                    | Gerekçe                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Garson masada sipariş alırken QR menüyle aynı menü kaynağı ve bileşenler | Fiyat, stok ve seçenek kuralları tek yerde; garson ve müşteri farklı fiyat göremez                                                    |
| Toplu servis işlemi atomik                                               | Yarım kalan toplu işlem, hangi ürünün masaya gittiği konusunda belirsizlik yaratır                                                    |
| Çağrı tekrarında yeni kayıt açılmaz                                      | Sabırsız tekrar basışlar garson ekranını doldurmaz; kötüye kullanım ayrıca hız sınırıyla engellenir                                   |
| "Hazır"ı geri alma eklenmedi                                             | Durum makinesi geriye geçişe izin vermez; yanlış hazır işareti, garsonun ürünü servis etmemesi ve kasada iade/iptalle (Faz 9) çözülür |

## Bilinen sınırlamalar

- Masa taşıma / birleştirme ve adisyonda ürün iptali Faz 9 (kasa) ile birlikte.
- Anlık bildirim (WebSocket) Faz 11'de; şu an 5 saniyelik yenileme (müşteri ekranında 10–15 sn).
- Garsona özel masa ataması (bölge/garson eşleşmesi) yok; şubedeki tüm masalar görünür.
