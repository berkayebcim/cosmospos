# Faz 11 — İlerleme Raporu

**Kapsam:** Gelir-gider ve kâr raporları (günlük / haftalık / aylık), işletme giderleri, gıda maliyeti, satış kırılımları · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

| Kontrol         | Komut                               | Sonuç                                                                                                     |
| --------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Marka taraması  | `npm run brand:check`               | ✅                                                                                                        |
| Format          | `npm run format:check`              | ✅                                                                                                        |
| Lint            | `npm run lint` (`--max-warnings=0`) | ✅ 0 sorun                                                                                                |
| TypeScript      | `npm run typecheck`                 | ✅                                                                                                        |
| Migration       | `20261209090000_expenses`           | ✅ `expenses` tablosu, RLS, silme yasağı tetikleyicisi, tutar > 0 ve iptal gerekçesi için CHECK kısıtları |
| Testler         | `npm test`                          | ✅ 214/214 (shared 18, validation 11, api 165, web 20)                                                    |
| Build           | `npm run build`                     | ✅ yeni rotalar: `/app/reports`, `/app/expenses`                                                          |
| Canlı uçtan uca | Tarayıcıda (aşağıda)                | ✅                                                                                                        |

**Canlı kontrol edilen akış (yerel demo):** Raporlar sayfası "Bu ay / Günlük": net gelir ₺840, tedarik gideri ₺13.000, gelir-gider grafiği. Giderler sayfasından Merkez Şube için ₺4.500 kira girildi → Raporlarda toplam gider ₺17.500, "İşletme giderleri" kırılımında Kira ₺4.500, net kâr buna göre düştü. 375 px mobil genişlikte yatay taşma yok.

## Tamamlanan işler

- **Raporlar sayfası:** dönem (bugün, bu hafta, bu ay, son 30 gün, bu yıl, özel aralık), günlük / haftalık / aylık kırılım, şube filtresi. Kartlar: net gelir, toplam gider (tedarik + işletme), net kâr ve marjı, sipariş sayısı ve ortalama hesap.
- **Gelir-gider grafiği:** dönem başına gelir ve gider sütunları, boş dönemler de görünür; açıklama, üzerine gelince ayrıntı (gelir, gider, kâr, sipariş), klavyeyle gezilebilir, "Tablo olarak göster" görünümü (tedarik ve işletme gideri ayrı sütunlarda).
- **Kırılımlar:** gıda maliyeti (reçeteye göre satılanların maliyeti, ciroya oranı, fire), işletme gideri kategorileri, ödeme yöntemleri, sipariş kaynakları, en çok satan 10 ürün, saatlere göre sipariş yoğunluğu.
- **Giderler sayfası:** kira, fatura, maaş, sarf, reklam, bakım, vergi, komisyon, diğer; şubeye veya işletme geneline; tedarikçi ve belge no. Gider silinmez, gerekçeyle iptal edilir ve rapordan çıkar; iptaller isteğe göre listelenir. Gelecek tarihli gider girilemez.
- **Güncel kalma:** bugünü kapsayan raporda sayfa her dakika ve sekmeye dönüldüğünde kendini yeniler; yenileme sırasında ekran boşalmaz.
- **Yetki:** raporları ve giderleri `report.financial`, gider kaydı ve iptalini yeni `expense.manage` izni (sahip ve müdür) yönetir. Şube kısıtlı kullanıcı yalnız kendi şubelerini görür.

## Hesap kuralları

- **Gelir** = dönemde alınan ödemeler − dönemde yapılan iadeler. KDV dahildir; bahşiş gelire katılmaz, ayrıca gösterilir.
- **Gider** = tedarik girişleri (miktar × birim maliyet) + iptal edilmemiş işletme giderleri.
- **Net kâr** = gelir − gider (nakit esaslı). Gıda maliyeti ve fire bilgi amaçlıdır; malzeme tedarikte zaten gider yazıldığı için kârdan ikinci kez düşülmez.
- **Dönemler** işletmenin saat diliminde hesaplanır; haftalar pazartesi başlar.
- İptal ve ret edilen siparişler satış, ortalama hesap ve en çok satanlara katılmaz; ayrıca sayılır.

## Alınan profesyonel kararlar

- Kâr nakit esaslıdır: malzeme alındığı gün gider sayılır. Satılanların maliyeti (gıda maliyeti) ayrı gösterilir, iki kez düşülmez.
- Muhasebe/e-defter entegrasyonu yoktur; rapor yönetim amaçlıdır, mali beyan yerine geçmez.
- Grafik renkleri renk körlüğü kontrolünden geçirildi; açık ve koyu temada ayrı tonlar kullanılır.

## Açık kalanlar

- PDF / Excel dışa aktarma ve 22 raporun tamamı (vardiya, personel performansı vb.) sonraki iterasyona bırakıldı.
- Anlık (WebSocket) güncelleme yerine dakikalık yenileme kullanılıyor.
- Online sipariş platformu (Yemeksepeti, Getir Yemek) gelirleri, entegrasyon modülü gelince "Sipariş kaynakları" kırılımına kendiliğinden eklenecek.
