# Faz 4 — İlerleme Raporu

**Kapsam:** Menü, kategori ve ürün yönetimi; görsel yükleme; alerjen ve besin bilgisi; varyant ve ekstra grupları; şube bazlı menü; CSV içe/dışa aktarma · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı

## Doğrulama sonuçları

Hepsi bu makinede, gerçek PostgreSQL 18'e karşı çalıştırıldı.

| Kontrol                  | Komut                                 | Sonuç                                                                           |
| ------------------------ | ------------------------------------- | ------------------------------------------------------------------------------- |
| Marka taraması           | `npm run brand:check`                 | ✅                                                                              |
| Format                   | `npm run format:check`                | ✅                                                                              |
| Lint                     | `npm run lint` (`--max-warnings=0`)   | ✅ 0 sorun                                                                      |
| TypeScript               | `npm run typecheck`                   | ✅                                                                              |
| Migration                | `prisma migrate deploy` (9 migration) | ✅                                                                              |
| Migration ↔ şema sapması | `prisma migrate diff --exit-code`     | ✅ fark yok                                                                     |
| Testler                  | `npm test`                            | ✅ 165/165 (shared 18, validation 11, api birim 21, api entegrasyon 95, web 20) |
| Build                    | `npm run build`                       | ✅ yeni rotalar: menü, ürünler, ürün oluştur/düzenle, ekstra grupları, kategori |
| Canlı uçtan uca          | Tarayıcıda (aşağıda)                  | ✅                                                                              |

**Canlı kontrol edilen akışlar:** müdür hesabıyla kategoriler (demo verisiyle sıralı liste), ürün listesi (arama, filtre, menüde göster anahtarı), ürün düzenleyici (tüm bölümler, kaydetme), ekstra grupları, şube menüsünde satış durumunu kapatıp açma (API 200, hata yok). Görsel yükleme, WebP dönüşümü, meta veri temizliği ve `/media` sunumu entegrasyon testlerinde gerçek dosyalarla doğrulandı.

## Tamamlanan işler

- **Görsel hattı:** yükleme en fazla 5 MB; dosya türü istemcinin bildirdiğine değil dosyanın ilk baytlarına bakılarak belirlenir (yalnızca JPEG/PNG/WebP); en az 64×64 piksel, en fazla 40 MP; yön düzeltilir, uzun kenar en fazla 1600 px, WebP'ye yeniden kodlanır; EXIF/GPS, XMP ve ICC dahil tüm meta veriler silinir (OI-37).
- **Depolama:** `STORAGE_DRIVER=local` (geliştirme/test, `.data/uploads`) veya `s3` (S3 uyumlu herhangi bir sağlayıcı; üretimde zorunlu). Kova (bucket) gizli kalır; görseller API'nin `GET /media/...` uç noktasından, yalnızca "herkese açık" işaretli dosyalar için, rastgele 128 bit anahtarla ve değişmez önbellek başlıklarıyla sunulur. Değiştirilen veya silinen görselin nesnesi de silinir.
- **Kategoriler:** iki seviye (kategori / alt kategori), aynı üst kategoride büyük/küçük harf duyarsız benzersiz ad, seviye bazında sıralama, görsel, gizleme; içinde ürün veya alt kategori varken silme reddedilir.
- **Ürünler:** fiyat ve KDV (kuruş/baz puan tamsayı), istasyon, hazırlama süresi, gramaj, porsiyon, servis ölçüsü, içindekiler metni, çıkarılabilir malzemeler, 14 alerjen ("içerir"/"içerebilir"), besin değerleri (bilinmeyen değer boş kalır, 0 yazılmaz), varyantlar (tam bir varsayılan), ekstra grupları, görsel, genel stok durumu. Silme yumuşaktır; kısa ad yeniden kullanılabilir hale gelir.
- **Varyant ve ekstra geçmişi:** siparişte kullanılmış bir varyant veya ekstra seçeneği silinmez, pasife alınır; geçmiş siparişler bozulmaz. Varyantlar düzenlenirken kimliklerini korur.
- **Ekstra grupları:** "Ekstra" (çoklu, en az/en fazla) ve "Seçim" (tekli, isteğe bağlı/zorunlu); seçenek fiyat farkı; sıralama.
- **Şube menüsü:** şube bazında satışta/değil, şube fiyatı (varyantlı ürünlerde reddedilir — fiyat varyanttan gelir), stok durumu. Şube müdürü yalnızca kendi şubesini düzenler; katalog değişiklikleri kiracı genelinde yetki ister.
- **CSV:** dışa aktarma Excel uyumlu (`;`, UTF-8 BOM, virgüllü ondalık; formül enjeksiyonuna karşı hücre koruması). İçe aktarma `kisa_ad` ile eşleştirir, önce kontrol eder (varsayılan), tek bir hatalı satır varsa hiçbir şey yazmaz; yalnızca temel alanlar ve alerjenler.
- **Ekranlar:** Menü Yönetimi, Ürünler (liste + Ekstra grupları sekmesi), ürün oluştur/düzenle, Kategoriler. Menüde "hazır" olarak açıldı.
- **Denetim kaydı:** kategori, ürün (fiyat/KDV/varyant fiyatı önce-sonra), ekstra grubu, görsel, şube menüsü, CSV içe aktarma.

## Alınan profesyonel kararlar

| Karar                                                   | Gerekçe                                                                                                                 |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Görseller doğrudan kovadan değil API üzerinden sunulur  | Kova herkese açık yapılmaz; sağlayıcıdan bağımsız; yalnızca herkese açık işaretli dosyalar sunulur. CDN önüne konabilir |
| Üretimde S3 zorunlu, sağlayıcı seçilmedi                | Sunucu diski kalıcı ve ölçeklenebilir değil; sağlayıcı seçimi ve anahtarlar işletme kararı (OI-40), tahmin yapılmadı    |
| Sürükle-bırak yerine yukarı/aşağı düğmeleriyle sıralama | Klavye ve ekran okuyucuyla erişilebilir, dokunmatikte güvenilir; aynı API ileride sürükle-bırakla da kullanılabilir     |
| Excel (.xlsx) yerine CSV                                | Bağımlılık ve güvenlik yüzeyi küçük; Excel CSV'yi doğrudan açar. .xlsx ihtiyacı olursa ayrı madde                       |
| CSV içe aktarma yalnızca temel alanlar + alerjenler     | Varyant/ekstra/besin gibi iç içe verinin düz tabloda düzenlenmesi hataya açık; bunlar ürün düzenleyicide kalır          |
| İçe aktarmada "hepsi ya da hiçbiri"                     | Yarım uygulanmış bir menü dosyası, fark edilmesi zor tutarsızlık yaratır                                                |
| KDV oranı serbest girilir; %0/1/10/20 kısayol           | Doğru oran ürün türüne göre değişir ve mevzuat değişebilir; doğrulanmamış varsayılan dayatılmaz, ekranda uyarı var      |
| Kullanılmış varyant/seçenek silinmez, pasife alınır     | Sipariş geçmişi ve finansal kayıtlar bozulmamalı                                                                        |

## Canlı testte bulunan ve düzeltilen hatalar

- Ürün düzenleyicide alerjen düğmeleri dar ekranda sayfayı yatay taşırıyordu → tek sütun, satır içi kaydırma; KDV kısayolları alt satıra sarar.
- Şube menüsündeki "Satışta" anahtarlarının erişilebilir adı tüm ürünlerde aynıydı → ürün adı ekran okuyucu için eklendi.
- CSV dışa aktarmada virgüllü fiyatlar gereksiz tırnaklanıyordu → `;` ayraçta yalnızca gerekli hücreler tırnaklanır.

## Bilinen sınırlamalar

- Üretim görsel depolaması için S3 uyumlu sağlayıcı seçilmedi (OI-40); seçilene kadar üretimde görsel yüklenemez (uygulama yapılandırma hatasıyla başlamaz).
- Sipariş ekranları olmadığından ekstra kurallarının (en az/en fazla) sipariş anında uygulanması Faz 5–6'da.
- QR menüde müşteri görünümü Faz 5'te.
- Docker compose ve CI yerelde çalıştırılamadı.

## Sıradaki: Faz 5

QR menü (müşteri tarafı): masa QR'ı, kategori/ürün listesi, ürün detayı (alerjen, besin, ekstra), sepet.
