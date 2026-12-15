# Changelog

Bu proje [Keep a Changelog](https://keepachangelog.com/tr/1.1.0/) biçimini ve [SemVer](https://semver.org/lang/tr/) sürümlemeyi izler.

## [Unreleased]

### Platform panelinden entegrasyon kurulumu (2026-12-15)

#### Eklendi

- **Platform paneli → Restoran → Entegrasyonlar:** platform yöneticisi bir restoranın yemek platformu, sanal POS ve yazar kasa bağlantılarını restoran adına kurar. Ekranlar restoranın kendi panelindekiyle aynıdır; uçlar `/platform/tenants/:id/...` altındadır ve yalnızca `platform.tenants.manage` yetkisiyle açılır.
- Yönetici bu ekranlarda yalnızca entegrasyon yetkileriyle (ve eşleme için menüyü okuyarak) işlem yapar; restoranın sipariş, ödeme veya müşteri verisine bu yoldan erişemez. Anahtarlar yalnızca yazılır, her değişiklik denetim kaydına yöneticinin adıyla geçer.

#### Değişti

- **Yeni restoranda paket ve deneme ayrı seçilir:** paket listesi yalnızca Starter, Pro ve Enterprise adlarını gösterir; yanında faturalama (aylık/yıllık, fiyatıyla) ve deneme süresi (deneme yok, 7, 14, 30 gün) seçilir. Deneme yoksa paket hemen etkin başlar, ilk dönem faturası Abonelikler ekranından işlenir; ödeme kaydedilmezse dönem sonunda abonelik ödeme bekliyor durumuna düşer.
- **Şifre alt sınırı 8 karakter:** şifre belirleme ve sıfırlama ekranlarındaki kontrol listesi 12 yerine 8 karakter ister (sunucu kuralı zaten 8–128 idi). Kolay tahmin edilen şifreler reddedilmeye devam eder.
- **İki adımlı doğrulama tüm hesaplarda isteğe bağlı:** platform yöneticileri için zorunlu olmaktan çıkarıldı (platform sahibinin kararı). İsteyen kullanıcı hesap sayfasından açıp kapatabilir; açık olan hesapta girişte kod sorulmaya devam eder.

### Yazar kasa (ÖKC) altyapısı (2026-12-14)

#### Eklendi

- **Entegrasyonlar → Yazar kasa (ÖKC)** ekranı: inPOS, Hugin, Beko, PayGo, Ingenico, Pavo ve PAX markaları listelenir. Hiçbiri gerçek cihazda denenmediği için hepsi "Hazırlanıyor" olarak görünür. Cihaz kaydı (şube, marka, model, mali sicil no, bağlantı türü GMP3/TSM, KDV oranı → departman eşlemesi) ve bir kez gösterilen köprü anahtarı (SHA-256 özeti saklanır, yenilenebilir, iptal edilebilir).
- **Kasa ekranında "Mali fiş (yazar kasa)"** bölümü: yalnızca köprüsü eşlenmiş cihaz varsa görünür. Tamamı ödenmiş adisyon, köprüsü bağlı yazar kasaya gönderilir; durum (Sırada, Yazar kasada, Basıldı, Basılamadı, Sonuç bilinmiyor) adisyonda izlenir.
- **Köprü protokolü** (`/fiscal-bridge/heartbeat`, `jobs/claim`, `jobs/:id/result`): kasanın yanındaki program ya da üreticinin bulutu bu uçlarla fişleri alır ve sonucu bildirir. Ayrıntı: `docs/FISCAL_BRIDGE.md`.
- Sepet dönüştürücü: KDV departmanları, tam bölünmeyen satırların kuruşu kuruşuna bölünmesi, ara toplam indirimi, ödeme türleri; tutmayan adisyon reddedilir.
- Veritabanı: `fiscal_devices`, `fiscal_receipts` (silinemez, adisyon başına tek canlı fiş, RLS).

#### Güvenlik

- Yanıtı gelmeyen fiş 5 dakika sonra "Sonuç bilinmiyor" olur ve kendiliğinden yeniden gönderilmez (çift mali fiş riski). Sonuç yalnızca iade yetkisi olan kullanıcı tarafından girilir; kasiyerin kararı köprünün geç gelen yanıtıyla ezilmez.

### Sanal POS: banka ve kuruluş seçimi, Garanti BBVA ve Sipay (2026-12-14)

#### Eklendi

- **Garanti BBVA sanal POS** (ortak ödeme sayfası, 3D Secure): misafir kartı Garanti'nin sayfasında girer. Sipariş SHA-512 ile imzalanır, banka dönüşü SHA-1 imzasıyla doğrulanır, sonuç gelmezse XML sipariş sorgusu sorulur, iade PROVRFN kullanıcısıyla bankaya gider. İmza kuralları Garanti'nin herkese açık test terminalinde doğrulandı.
- **Sipay** (Sipay'in ödeme sayfası): sonuç her zaman `checkstatus` ile sorulur, Hash v2 (HMAC-SHA256) belgedeki örnek değerle doğrulandı; iade API'si.
- Ortak altyapı: imzalı banka formu (`kind: form`), sağlayıcıya göre ortak dönüş adresi `/public/payments/:provider/return/:id` (POST ve GET), sağlayıcının kendi bağlantı testi (`verify`).
- Veritabanı: `payment_accounts.provider` kısıtına `sipay` ve `garanti` eklendi.

#### Değişti

- **Entegrasyonlar → Online ödeme** ekranı **Bankalar** ve **Ödeme kuruluşları** olarak ikiye ayrıldı. Henüz bağlanamayan bankalar (NestPay altyapısındaki İş Bankası, Ziraat, Halkbank, Akbank, QNB, TEB, ING, Şekerbank, Anadolubank; VakıfBank, Yapı Kredi, Denizbank, katılım bankaları) ve kuruluşlar (Param, Moka United, Craftgate, Paynet, Lidio) "Hazırlanıyor" olarak, düğmesiz listelenir.
- Ödeme sonuç sayfası (`/odeme/*`) bankanın sayfasına form gönderebilir (CSP `form-action https:` yalnızca bu sayfalarda).

### QR menü: bistro tasarımı (2026-12-13)

#### Değişti

- **Yeni palet:** orman yeşili üst alan, sıcak kâğıt beyazı zemin, mürekkep siyahı metin ve pirinç vurgu; tüm metin/zemin çiftleri en az 4.5:1 kontrastta. Renkler `.guest-theme` içinde tek yerde tanımlı (`--guest-deep`, `--guest-brass` …).
- **Tipografi:** ürün ve kategori adlarında Playfair Display, açıklama ve fiyatlarda Karla (next/font ile kendi sunucumuzdan).
- **Basılı menü düzeni:** ürünler her kategoride ince çizgilerle ayrılmış satırlar; ad ile fiyat arasında noktalı çizgi, fiyatlar sağa hizalı, seçenekli ürünlerde "başlayan fiyat". Fotoğrafı olmayan üründe boş görsel kutusu gösterilmez.
- Kategori geçişi alt çizgili sekmelere, masa düğmeleri ve sepet çubuğu yeni palete geçti; panellerin köşeleri ve düğmeleri sadeleşti.

### Tek personel ekranı, 8 karakterlik şifre alt sınırı (2026-12-13)

#### Değişti

- **Personel tek ekranda:** "Personel kartları" ve "Panel hesapları" sekmeleri birleşti. Her kişi tek satırda görünür: personel kartı, giriş (kullanıcı adı/e-posta), açtığı ekran (yönetim, garson, mutfak), şube, telefon, PIN, son giriş ve durum. Sayaçlar ekrana göre ve girişi olmayanlara göre süzer; durum süzgeci aktif / davet / pasif ayırır.
- Satır menüsü kart ve hesap işlemlerini birlikte sunar: kartı düzenle veya kart aç, görevi düzenle, giriş hesabı oluştur, yeni şifre ya da bağlantı, PIN, pasife al. **Pasife al** kartı pasifleştirir (PIN silinir) ve girişi kapatır; yeniden etkinleştirme ikisini birlikte açar.
- **Personel ekle** tek düğmede: kullanıcı adıyla, e-postayla davet veya girişsiz kart. Eski `/app/staff/accounts` adresi `/app/staff`'a yönlenir.
- **Şifre alt sınırı 12'den 8 karaktere indirildi.** Kolay tahmin edilen şifre engeli (yaygın kelimeler, sıralı ve tekrarlı karakterler) aynen geçerli. Önerilen şifre 10 rastgele karakter.

#### Eklendi

- `GET /employees/directory`: kart ve hesapları kişi başına birleştirir.

### Daha işlevsel personel ekranları, yer tutucusuz metin kutuları (2026-12-13)

#### Değişti

- **Personel kartları:** üstte tıklanınca listeyi süzen sayaçlar (aktif personel, giriş hesabı olan, hesabı olmayan, PIN tanımlı). Hesabı olmayan aktif kartta “Hesap oluştur” düğmesi; görev kartın görev alanından önerilir, hesap karta bağlanır. Telefon tıklanınca aranır; giriş hesabı sütunu kullanıcı adını veya e-postayı ve davet/kapalı durumunu gösterir.
- **Panel hesapları:** her hesabın girişte açtığı ekran (Yönetim paneli, Garson ekranı, Mutfak ekranı) etiketlenir ve bu ekranlara göre sayaç/süzgeç eklendi; davet bekleyen ve devre dışı hesaplar ayrıca süzülür. Hesaba bağlı personel kartının şubesi gösterilir.
- **Personel profili oluştur:** isteğe bağlı olarak aynı anda personel kartı da açılır (telefonla birlikte); vardiya, PIN ve raporlar aynı kişiye bağlanır. Başka bir karta bağlı hesap, kart düzenlemede tekrar seçilemez.
- **Yer tutucular:** tüm metin kutularından örnek/yer tutucu yazılar kaldırıldı; anlamı alan etiketleri taşır. Bileşen düzeyinde de engellenir, yeni eklenen alanlarda görünmez.

#### Eklendi

- `GET /employees/summary` ve `GET /employees` için `account`, `pin` süzgeçleri; `POST /users/staff-accounts` için `employeeId`, `createEmployeeCard`, `phone`.

### Tek giriş ekranı ve görevli personel profilleri (2026-12-13)

#### Değişti

- **Tek giriş:** ayrı garson ve mutfak giriş sayfaları kaldırıldı; herkes `/login`'den e-posta **veya kullanıcı adıyla** girer. Kişinin hangi ekranı açacağına görevi karar verir: garson rolü yalnız garson ekranını (`/garson`), mutfak rolü yalnız mutfak ekranını (`/mutfak`), diğer roller yönetim panelini açar. Kısıtlama sunucuda uygulanır. Eski `/garson/giris` ve `/mutfak/giris` bağlantıları `/login`'e yönlenir.

#### Eklendi

- **Personel profili oluştur** (Personel → Hesaplar): yönetici görevi (Garson, Mutfak veya başka bir rol) ve şubeyi seçer, kullanıcı adı ve şifre belirler; profil hemen giriş yapabilir, e-posta gerekmez. Şifre yalnız oluşturma anında gösterilir, şifreli saklanır, denetim kaydına yazılmaz.
- Kullanıcı adıyla giren profiller için **Yeni şifre belirle**; profilin bütün oturumları kapanır. Restoran sahibi hesabı yalnız e-posta davetiyle açılır.

### Entegrasyonlar, ayrı personel girişleri ve yeni QR menü (2026-12-13)

#### Eklendi

- **Entegrasyonlar modülü:** yemek platformu bağlantıları (Trendyol Yemek, Getir Yemek, Yemeksepeti; anahtarlar, bağlantı testi, ürün eşleştirme) ve online ödeme (iyzico, PayTR) tek yerde, `/app/integrations`. Online Siparişler artık yalnız bağlı platformlardan gelen siparişleri takip eder.
- **Garson ve mutfak ekranları:** garson oturumu yalnız garson ekranını, mutfak oturumu yalnız mutfak ekranını görür (yetkiler sunucuda kesişir, yenilemede korunur). Giriş sayfaları sonradan tek ekranda birleştirildi (yukarı bakın).
- **QR menüde Hesap ve Ödeme adımı:** "Garson Çağır" ve "Hesap ve Ödeme" düğmeleri; ödeme seçenekleri "Online Öde" (iyzico/PayTR açıksa), "Masada Kartla Öde" (garson POS cihazıyla gelir), "Nakit Öde" ve "Fişi getirin". Masada ödeme istekleri garson ekranına çağrı olarak düşer. Online ödeme açık değilse düğme gösterilir ama kullanılamaz ve nedeni yazılır.
- QR menü yeni tasarım: restoran ve kafelere uygun sıcak tema (fildişi, espresso, bakır), serif başlıklar, ürün kartlarında büyük görsel.

#### Kaldırıldı

- **Salon Ekranları** (sipariş takip ve dijital menü TV'leri, `/ekran/:token`) hizmetten tamamen kalktı; `display_screens` tablosu migration ile silindi.

### Online ödeme, yemek platformları ve e-posta (2026-12-12)

#### Eklendi

- **Online ödeme (iyzico, PayTR):** misafir QR menüden hesabı kartla öder. Her restoran kendi üye işyeri anahtarlarını Ayarlar → Online ödeme'ye girer; anahtarlar şifreli saklanır, etkinleştirmeden önce bağlantı sınanır. Sonuç yalnızca sunucuda, sağlayıcıya sorularak veya imza doğrulanarak kabul edilir; kart bilgisi CosmosPos'a gelmez. Kasada kartla alınmış online ödemenin iadesi sağlayıcıya gönderilir.
- **Trendyol Yemek, Getir Yemek, Yemeksepeti bağlantıları:** siparişler kendiliğinden gelir (Trendyol/Getir 30 sn'de bir çekilir, Yemeksepeti Delivery Hero eklentisiyle gönderir); kabul, ret (platformun neden listesiyle), hazır, kuryeye teslim ve müşteriye teslim bilgileri platforma sırayla, yeniden denenerek iletilir. Platform başına anahtar alanları, bağlantı testi, hazırlama süresi ve platform menüsünden ürün eşleştirme.
- Kapıda ödemeli platform siparişleri kendi kuryenizle teslimde nakit/kart olarak kaydedilir.
- **E-posta (SMTP):** davet ve şifre sıfırlama bağlantıları kişiye e-postayla da gider; giriş ekranında "Şifremi unuttum"; demo talepleri platform ekibine e-postayla bildirilir. SMTP ayarlanmazsa davranış eskisi gibidir.
- Raporlar: Excel'de açılan CSV indirme ve yazdır/PDF.

#### Düzeltildi

- Eşleşmeyen ürünlü platform siparişi her denemede yeni bildirim üretiyordu; artık sipariş başına bir kez.

### Analiz ve planlama (2026-12-08)

- Gereksinim izlenebilirlik analizi, açık konular (39), kullanıcı rolleri ve ekran erişimi, ekran envanteri ve arayüz kalite tanımı eklendi; yol haritası faz ayrıntıları ve karar takvimiyle genişletildi.

### Yeni marka ve tema (2026-12-09)

- Ürün adı CosmosPos, firma adı Galaxy's Code oldu: arayüz, belgeler, paketler, logo dosyaları, veritabanı adları ve webhook başlıkları (`X-CosmosPos-*`). Açık oturumlar kapanır; yayından önce olduğu için migration dosyaları da güncellendi.
- Slogan: "Restoranınızı tek ekrandan yönetin."
- Beyaz ve koyu olmak üzere iki tema; seçim cihazda saklanır, seçilmemişse cihaz ayarı geçerlidir. Tema düğmesi panelde, girişte ve tanıtım sitesinde.
- Fatura numarası öneki `CSM-` oldu; eski faturalar numarasını korur.
- Gece 00:00–03:00 arasında bugünün tarihiyle gider girilemiyor, tedarikçi vadeleri ve pasife alma tarihi bir gün geride kalıyordu; gün artık Türkiye saatine göre.
- Saati UTC olmayan bir PostgreSQL sunucusunda tüm kayıt saatleri kayıyor, gece gelirleri günlük grafikten düşüyordu; bağlantılar artık UTC'ye sabit.
- `brand:check` hatalı desen yüzünden eski adları yakalamıyordu; düzeltildi.

### Faz 14 — Kabul ve sertleştirme (2026-12-09)

#### Düzeltildi

- Garson, kasa ve mutfak hesapları şubelerini göremiyordu; ekranları "Şube yok" gösteriyordu.
- İstek limitleri IP başınaydı; aynı Wi-Fi'daki misafirlerin siparişleri reddedilebilirdi.
- Aynı masadan eşzamanlı ilk siparişlerden biri reddediliyordu.
- Docker web imajında logo dosyaları eksikti.

#### Eklendi

- 20 akışlık Playwright kabul testi, güvenlik taraması, yük testi, yedekleme ve geri yükleme tatbikatı.
- Nonce'lı içerik güvenlik politikası, kolay şifre reddi, kişisel verisiz Sentry bildirimi.

### İkinci rakip incelemesinden eklenenler (2026-12-09)

#### Eklendi

- Hızlı satış: Kasa ekranından masasız sipariş; adisyon doğrudan tahsilata açılır.
- Salon ekranları: TV'de hazırlanan/hazır sipariş numaraları veya dönen dijital menü (`/ekran/:token`, gizli ve yenilenebilir bağlantı).
- Kampanyalar: gün, saat, tarih ve şubeye göre yüzde indirim veya sabit fiyat; sipariş anında sunucuda uygulanır, online platform siparişlerine uygulanmaz.
- Mutfak/bar fişi: fiş başına yazdırma ve yeni siparişte otomatik yazdırma (tarayıcı yazdırması).
- Müşteri tanıma: adisyona müşteri bağlama; kartta ziyaret, harcama ve en çok alınan ürünler.
- Raporlarda personel performansı.

#### Düzeltildi

- Sepetteki ürün fiyatı güncel menü fiyatını izler.

#### Bekleyen

- WhatsApp siparişi (Meta WhatsApp Business erişimi) ve yazar kasa/ÖKC bağlantısı (cihaz ve sağlayıcı seçimi).

### Rakip incelemesinden eklenenler (2026-12-09)

#### Eklendi

- Masa taşıma ve birleştirme: açık hesap boş masaya taşınır ya da dolu masanın hesabına eklenir; ödeme veya indirim almış hesap ayrı adisyon olarak kalır (Garson ekranı).
- Stok kartlarında 100 g / 100 ml / adet başına besin değeri ve alerjenler; ürün düzenleyicide "Reçeteden hesapla" ile porsiyon başına kalori, besin değeri ve alerjen önerisi. Eksik veri kısmi toplamla doldurulmaz, "bilgi yok" kalır.
- Tedarikçi cari hesabı: fatura (vadeli) ve ödeme kayıtları, yürüyen bakiye, vadesi geçen borç; kayıt silinmez, gerekçeyle iptal edilir.
- Kullanım şartları sayfası (bağlayıcı metin hukuk onayı bekliyor).

### Faz 13 — Tanıtım sitesi ve demo talepleri (2026-12-09)

#### Eklendi

- Tanıtım sitesi: ürün bölümleri, online platformlar, canlı paketler, SSS, demo formu; KVKK, gizlilik ve çerez sayfaları (bağlayıcı metin hukuk onayı bekliyor).
- Demo talebi: aydınlatma onayı, bot tuzağı, IP sınırı, platform bildirimi; platform panelinde Demo Talepleri ekranı.
- Web güvenlik başlıkları (CSP yönergeleri, üretimde HSTS) ve robots.txt.

### Online sipariş platformları (2026-12-09)

#### Eklendi

- Online Siparişler ekranı: Yemeksepeti, Getir Yemek, Trendyol Yemek ve Migros Yemek kanalları (şube başına), ürün eşleştirme, gelen siparişlerin kabul/ret, mutfak ve kuryeye teslim akışı.
- İmzalı sipariş webhook'u (HMAC, 5 dk zaman penceresi, tekrar koruması) ve platform tabletindeki siparişin elle girilmesi.
- Kurye tesliminde platform ön ödemesi gelir olarak kaydedilir; platform bildirimleri resmî bağlantı açılana kadar sırada tutulur.
- Yeni `delivery.manage` izni; `module.integrations` paket modülü.

#### Bekleyen

- Resmî platform API adaptörleri: Galaxy's Code'un platform entegrasyon ortaklığı onayı gerekiyor (bkz. `docs/DELIVERY_INTEGRATION.md`).

### Faz 12 — Abonelik, paket limitleri ve modüller (2026-12-09)

#### Eklendi

- Paket modülleri API'de zorunlu (mutfak, garson, kasa, stok, raporlar); masa limiti; restorana özel limit/modül tanımı.
- Abonelik sayfası: paket, kullanım, paket karşılaştırması, değişiklik talebi, yenilemeyi durdurma, faturalar.
- Platform: Abonelikler (talep onayı, abonelik düzenleme, fatura ve havale ödemesi kaydı), Paketler (fiyat, limit, modül), MRR kartları.
- Abonelik yaşam döngüsü (deneme bitişi, ödeme bekleniyor, ek süre, sona erme) ve bildirimler; uyarı bandı.

### Faz 11 — Gelir, gider ve kâr raporları (2026-12-09)

#### Eklendi

- Raporlar: dönem ve şube seçimi, günlük/haftalık/aylık gelir-gider grafiği (tablo görünümüyle), net gelir, gider, kâr, sipariş ve ortalama hesap.
- Gıda maliyeti, fire, işletme gideri kategorileri, ödeme yöntemi ve sipariş kaynağı kırılımları, en çok satanlar, saatlik yoğunluk.
- Giderler: kira, fatura, maaş vb. kayıt; silinmez, gerekçeyle iptal edilir. Yeni `expense.manage` izni.

### Faz 10 — Stok, tedarik ve reçeteler (2026-12-09)

#### Eklendi

- Stok kartları, tedarikçiler, şube stoğu (kritik seviye, azalan/tükenen, stok değeri).
- Tedarik girişi, fire, sayım, düzeltme ve şubeler arası transfer; değiştirilemez hareket geçmişi.
- Reçeteler (ürün/varyant, ekstraların stok kullanımı, maliyet ve maliyet oranı).
- Satışta reçeteye göre otomatik stok düşümü (onay / hazır / ödeme anında), iptalde geri alma; çıkarılan malzeme düşülmez.
- Mutfak ekranında eksik stok uyarısı.

### Faz 9 — Kasa ve ödemeler (2026-12-09)

#### Eklendi

- Kasa ekranı: açık/ödenen adisyonlar, adisyon detayı (KDV oranına göre matrah ve vergi), nakit (para üstü), kart (POS cihazı kaydı) ve diğer tahsilatlar, bahşiş, kısmi/çoklu ödeme, kalanı eşit bölme, bilgi fişi yazdırma.
- Gerekçeli indirim (yüzde/tutar) ve karşı kayıtla geri alma; gerekçeli satır iptali; yetkili iade.
- Ödemeler listesi ve Gün Sonu (yönteme göre özet, beklenen nakit, sayım farkı, değiştirilemez gün sonu kaydı).
- Ödenen ve servisi biten masada siparişler tamamlanır, adisyon ve oturum kapanır, masa boşalır.

#### Entegrasyon bekliyor

- Online ödeme (ödeme kuruluşu seçimi), e-Arşiv / ÖKC mali belge.

### Faz 8 — Garson ekranı (2026-12-09)

#### Eklendi

- Garson ekranı: masa ızgarası (durum renkleri, hesap tutarı, hazır ürün ve çağrı rozetleri), masa detayı, hazır ürünler (teslim al / servis et / masaya tümünü servis et), çağrılar (ilgileniyorum / tamamlandı), sesli uyarı.
- Garsonun masada sipariş alması: şube menüsü, arama, kategori, tek dokunuşla ekleme, seçenek/ekstra/malzeme çıkarma, sepet ve gönderim.
- QR menüde "Garson çağır" ve "Hesap iste" (aynı neden için tek açık çağrı; durum "Garson geliyor" olarak güncellenir).
- Sipariş durumu servis adımlarını da izler (teslim alındı → servis edildi); masa durumu "hesap açık"a geçer.

### Faz 7 — Mutfak ekranı (2026-12-09)

#### Eklendi

- Onaylanan siparişin istasyonlara göre fişlere bölünmesi; şubeye varsayılan istasyonlar.
- Mutfak ekranı: istasyon filtresi, geçen süre ve gecikme renkleri, ekstra / çıkarılan malzeme / not / alerjen, "Başla", ürün bazında veya toplu "Hazır", onay bekleyen QR siparişlerini mutfaktan onaylama/reddetme, sesli uyarı, tam ekran, büyük yazı, son 30 dakikada hazırlananlar.
- İstasyon yönetimi (ad, tür, gecikme eşiği, ses, aktiflik).
- Sipariş durumu mutfağa göre ilerler (hazırlanıyor → kısmen hazır → hazır), her adım geçmişe yazılır; hazır ürünler garson teslim listesine düşer.

### Faz 6 — Siparişler (2026-12-09)

#### Eklendi

- Sipariş motoru: sunucu tarafı fiyatlama (şube fiyatı, varyant, ekstra), KDV dahil tutardan KDV ayrıştırma, ürün anlık görüntüsü, idempotent oluşturma, şube bazlı kesintisiz sipariş/adisyon numarası, masa oturumu ve adisyon açılışı, durum geçmişi, türetilmiş masa durumu.
- QR menüde sepet (cihazda saklanır), seçenek/ekstra/çıkarılacak malzeme seçimi, sipariş notu, sipariş gönderme ve canlı durum takibi.
- Panel: Siparişler ekranı (durum sekmeleri, 15 sn yenileme), sipariş detayı, onay/ret/iptal (gerekçeli).

### Faz 5 — Masalar, QR kodlar ve misafir menüsü (2026-12-09)

#### Eklendi

- API: bölümler, masalar (24×16 ızgara plan, şekil, boyut), toplu yerleşim kaydı, masa başına QR (oluşturma, yenileme, PNG, A4 PDF kartları), herkese açık QR menüsü.
- Ekranlar: Masalar (plan ve liste görünümü, sürükle-bırak ve klavyeyle yerleşim, masa çekmecesi), QR Yönetimi (toplu yazdırma), mobil misafir menüsü `/q/[token]`.
- Kütüphaneler: `qrcode`, `pdfkit`, `geist` (PDF yazı tipi, Türkçe karakterler).

### Faz 4 — Menü, kategori ve ürün yönetimi (2026-12-09)

#### Eklendi

- Görsel yükleme hattı (sharp): içerik bazlı tür kontrolü, WebP'ye yeniden kodlama, boyut sınırı, EXIF/GPS dahil meta veri temizliği; yerel ve S3 uyumlu depolama sürücüleri; `GET /media/...`.
- API: kategoriler, ekstra grupları, alerjenler, ürünler (varyant, ekstra, alerjen, malzeme, besin, görsel), sıralama, şube menüsü, CSV içe/dışa aktarma.
- Ekranlar: Menü Yönetimi, Ürünler, ürün oluştur/düzenle, Ekstra grupları, Kategoriler.
- Veritabanı: `files` tablosuna `is_public`, `width`, `height`; kategori adı benzersizliği; gramaj CHECK'leri.
- 28 yeni test (toplam 165).

#### Değişti

- Web API istemcisi dosya yükleme (FormData) ve dosya indirmeyi destekler.

### Faz 3 — Tasarım sistemi, kabuklar, yönetim ekranları (2026-12-09)

#### Eklendi

- Logo sistemi (sembol, yatay/dikey, açık/koyu, uygulama ikonu, favicon, manifest), `npm run brand:assets`, `npm run brand:check` ve CI adımı.
- Tasarım sistemi bileşenleri, açık/koyu tema, restoran ve platform panel kabukları (şube seçici, bildirimler, kullanıcı menüsü, mobil menü).
- Restoran paneli: genel bakış, personel kartları, panel hesapları, vardiyalar, müşteriler, şubeler, ayarlar (işletme, roller, destek erişimi, denetim kayıtları).
- Platform paneli: genel bakış ve metrikler, restoranlar (oluşturma, detay, düzenleme, askıya alma, davet yenileme), destek erişimi, denetim kayıtları.
- API: personel kartları, vardiyalar, müşteriler, bildirimler, işletme profili, platform metrikleri/detay/denetim, kontrollü destek erişimi (OI-27).
- Veritabanı: `support_access_grants`, `tenants` tablosunda RLS.
- CI: Docker imajlarıyla tam yığın duman testi.
- 30 yeni test (toplam 137).

#### Değişti

- `GET /platform/tenants` artık sayfalı (`items`, `page`, `pageSize`, `total`).
- Şube çalışma saatlerinde aynı gün çakışan aralıklar reddedilir.

### Faz 2 — Kimlik, kiracı, yetki (2026-12-09)

#### Eklendi

- Kimlik doğrulama: Argon2id parola, 15 dk access token + `HttpOnly` refresh cookie, rotasyon ve yeniden kullanımda aile iptali, CSRF başlığı + Origin kontrolü, hesap kilitleme, oturum listesi ve sonlandırma.
- TOTP 2FA (platform yöneticileri için zorunlu, AES-256-GCM şifreli sır, tekrar kullanım engeli, kurtarma kodları); davet ve parola sıfırlama bağlantıları (`npm run auth:link`); personel PIN'i.
- PostgreSQL RLS: tüm kiracı tablolarında politika, API'nin RLS'e tabi `cosmospos_app` rolüyle çalışması, `withTenant` / `withSystem`.
- Yetkilendirme: global guard, `@RequirePermissions`, şube kapsamlı izinler, yetki yükseltme engeli, son sahip koruması; paket limitleri (şube, kullanıcı).
- Uç noktalar: şubeler, kullanıcılar ve davetler, roller, denetim kayıtları, personel PIN, platform işletme yönetimi (oluşturma, askıya alma).
- Rate limit (bellek / Redis), denetim kaydı yazıcısı.
- Web: giriş (2FA ve kurtarma kodu adımlarıyla), davet kabul, parola sıfırlama, hesap sayfası (profil, parola, 2FA, oturumlar).
- 47 yeni test (toplam 107), kiracılar arası erişim ve RLS testleri dahil.

#### Değişti

- Şube müdürü rolüne `kitchen.process` ve `service.process` eklendi (garson/mutfak personeli davet edebilmesi için).
- `JWT_REFRESH_SECRET` kaldırıldı (refresh token opak ve hash'li); `JWT_ACCESS_SECRET`, `DATA_ENCRYPTION_KEY` zorunlu.

### Faz 1 — Altyapı (2026-12-08)

#### Eklendi

- npm workspaces monoreposu: `apps/api`, `apps/web`, `packages/{shared,types,validation,ui,config}`.
- PostgreSQL 18 şeması (60 tablo, 41 enum, Prisma 7) ve 3 migration: başlangıç şeması, bütünlük kısıtları (append-only trigger'lar, kısmi unique index'ler, CHECK'ler), ledger hata kodları.
- İdempotent seed: 14 alerjen, izin kataloğu, 9 sistem rolü, Starter/Pro/Enterprise paketleri ve özellik limitleri, parolasız platform admin, "CosmosPos Demo Restaurant" demo kiracısı (2 şube, 14 masa + QR, istasyonlar, menü, reçeteler, stok kartları, 5 personel).
- NestJS API: Zod ile doğrulanan ortam, Prisma servisi, `/health` ve `/health/live`, helmet, CORS allowlist, request id, tek tip hata gövdesi, Swagger.
- Next.js web: Tailwind 4 + CosmosPos token'ları (açık/koyu tema, reduced-motion), Inter, giriş sayfası ve canlı sistem durumu sayfası.
- Ortak paketler: kuruş bazlı para/vergi/bölme yardımcıları, sipariş ve mutfak durum makineleri, izin kataloğu, ortak Zod şemaları.
- Docker: API (runtime + migrate hedefleri), Web (standalone), docker-compose (PostgreSQL, Redis, MinIO, migrate, api, web).
- Docker'sız geliştirme için gömülü PostgreSQL betiği (`npm run db:start`).
- GitHub Actions CI: format, lint, typecheck, migration uygulama, migration drift kontrolü, testler, build, audit, Docker imaj build.
- Dokümanlar: PRD, mimari, veritabanı + ERD, API, güvenlik, yetkiler, ödeme, ortam, deployment, test, yol haritası.
