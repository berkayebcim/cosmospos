# CosmosPos — Canlıya Alma Rehberi (işletme sahibi için)

Bu belge, online ödemenin ve yemek platformlarının **gerçekten** çalışması için yapılması gerekenleri sırayla anlatır. Yazılım tarafı hazırdır; aşağıdaki adımlar sözleşme, kimlik ve hesap gerektirdiği için yalnızca şirket yetkilisi tarafından yapılabilir.

## Neden bunları yazılım sizin yerinize yapamıyor?

- Üye işyeri ve platform sözleşmeleri **şirket adına imza, vergi numarası, IBAN ve yetkili kimliği** ister. Bu bilgilerle başvuru yapmak ve sözleşme kabul etmek yasal olarak yetkilinin işidir.
- API anahtarları kuruluşlar tarafından **sözleşmeden sonra** ve **yalnızca hesap sahibine** verilir; tahmin edilemez, uydurulamaz.
- Domain ve sunucu kiralamak ödeme gerektirir.

Anahtarlar elinize geçtiğinde panele girmeniz yeterlidir; gerisini sistem yapar ve bağlantıyı kendisi sınar.

## Sıra

| #   | İş                                         | Kim                      | Süre (tahmini)       | Sonra                                 |
| --- | ------------------------------------------ | ------------------------ | -------------------- | ------------------------------------- |
| 1   | Domain ve sunucu (HTTPS)                   | Galaxy's Code            | 1 gün                | Ödeme ve platform bildirimleri ulaşır |
| 2   | E-posta (SMTP) hesabı                      | Galaxy's Code            | 1 saat               | Davet / şifre sıfırlama e-postaları   |
| 3   | iyzico **veya** PayTR üye işyeri başvurusu | Her restoran             | Kuruluşa bağlı       | Entegrasyonlar → Online ödeme         |
| 4   | Trendyol Yemek API bilgileri               | Her restoran             | Aynı gün             | Entegrasyonlar → Yemek platformları   |
| 5   | Getir Yemek anahtarları                    | Her restoran             | Getir'e bağlı        | Entegrasyonlar → Yemek platformları   |
| 6   | Yemeksepeti entegrasyon kaydı              | Galaxy's Code + restoran | Yemeksepeti'ne bağlı | Entegrasyonlar → Yemek platformları   |

### 1. Domain ve HTTPS

- Bir alan adı (ör. `panel.ornek.com`, `api.ornek.com`) ve Docker çalıştırabilen bir sunucu gerekir.
- `.env` içinde: `APP_PUBLIC_URL=https://panel…`, `API_PUBLIC_URL=https://api…`, `COOKIE_SECURE=true`, `CORS_ORIGINS=https://panel…`. Ayrıntı: [ENVIRONMENT.md](deployment/ENVIRONMENT.md), [DEPLOYMENT.md](deployment/DEPLOYMENT.md).
- KVKK: sunucunun yurt dışında olması aydınlatma metnini ve yurt dışı aktarım şartlarını etkiler; hukukçuya danışın.

### 2. E-posta

Herhangi bir SMTP sağlayıcısı olur. `.env`: `SMTP_URL=smtps://kullanici:parola@smtp.saglayici.com:465`, `MAIL_FROM="CosmosPos <no-reply@ornek.com>"`. Gönderen alan adı için sağlayıcının istediği SPF/DKIM kayıtları DNS'e eklenmelidir.

### 3. Online ödeme (biri yeterli)

**iyzico** — <https://www.iyzico.com> üzerinden üye işyeri başvurusu. Hazır olsun: vergi levhası, imza sirküleri, IBAN, internet sitesi adresi. Onaydan sonra: iyzico İşyeri Paneli → Ayarlar → Firma Ayarları → API Anahtarları → **API anahtarı** ve **güvenlik anahtarı** → CosmosPos'ta Entegrasyonlar → Online ödeme → iyzico.

- iyzico'ya sorulacak: misafirden T.C. kimlik numarası alınmadığı için sabit `11111111111` gönderilmesi uygun mu?

**PayTR** — <https://www.paytr.com> üzerinden başvuru. Onaydan sonra Mağaza Paneli → Bilgi sayfasından **Mağaza No, Mağaza Parola (merchant_key), Mağaza Gizli Anahtar (merchant_salt)**. Ayrıca Mağaza Paneli → Ayarlar → **Bildirim URL**: `https://api…/api/v1/public/payments/paytr/callback`.

**Sipay** — <https://www.sipay.com.tr> üzerinden üye işyeri başvurusu. Üye İşyeri Paneli → Ayarlar → Entegrasyon & API: **App ID, App Secret, Merchant Key**. Sunucunun çıkış IP adresi `pos.support@sipay.com.tr` adresine bildirilip izinli listeye ekletilmelidir; test hesabı da buradan istenir.

**Garanti BBVA sanal POS** — bankadan sanal POS sözleşmesi. Hazır olsun: **terminal no, üye işyeri no, PROVAUT kullanıcı şifresi, 3D güvenlik anahtarı** (iade için ayrıca PROVRFN şifresi). Şifreler ve güvenlik anahtarı Garanti sanal POS yönetim panelinde tanımlanır.

- Garanti'ye sorulacak: canlı ortak ödeme sayfası adresi `https://sanalposprov.garanti.com.tr/servlet/gt3dengine` mi?

Diğer bankalar (İş Bankası, Ziraat, Halkbank, Akbank, VakıfBank, Yapı Kredi…) henüz bağlanamıyor; bkz. [PAYMENT_INTEGRATION.md](PAYMENT_INTEGRATION.md).

Tüm sağlayıcılarda önce **test anahtarlarıyla** deneme yapılabilir; test anahtarı yalnızca demo işletmede etkinleşir.

### 4. Trendyol Yemek

Trendyol Yemek satıcı panelinde entegrasyon bilgileri sayfasından: **Satıcı (Cari) ID, API Key, API Secret**; ayrıca restoranın (mağazanın) ID'si ve panelde işlem yapan kullanıcının e-postası. Belge: <https://developers.tgoapps.com>.

### 5. Getir Yemek

Getir Yemek entegrasyon ekibinden **App Secret Key** ve **Restaurant Secret Key** istenir (Getir'in POS entegratörü olarak CosmosPos'un tanıtılması gerekebilir). Belge: <https://developers.getir.com>.

### 6. Yemeksepeti

Yemeksepeti siparişleri Delivery Hero POS entegrasyonuyla gelir. Galaxy's Code'un **POS entegratörü (plugin)** olarak kayıt olması ve her restoranın vendor kodunun eşleştirilmesi gerekir. Yemeksepeti'nden alınacaklar: **middleware kullanıcı adı ve parolası, middleware adresi (`https://….restaurant-partners.com`), ortak gizli anahtar (JWT secret)**. Onlara verilecek: kanal Ayarlar'ındaki **eklenti adresi**. Belge: <https://developers.deliveryhero.com>.

### 7. Migros Yemek

Kamuya açık sipariş API'si yok. Siparişler elle girilir; Migros'a resmî entegrasyon olup olmadığı sorulabilir.

## Başvuru metinleri (kopyalayıp düzenleyin)

**Getir Yemek / Yemeksepeti / Migros Yemek entegrasyon ekibine:**

> Merhaba, [restoran adı] olarak sipariş, mutfak ve kasa yönetiminde Galaxy's Code tarafından geliştirilen CosmosPos'u kullanıyoruz. [Platform] siparişlerimizi CosmosPos'a otomatik aktarmak için POS entegrasyonu talep ediyoruz. Restoran (mağaza) kodumuz: [kod]. Entegrasyon için gereken API bilgilerini ve varsa test ortamı erişimini paylaşabilir misiniz? Yemeksepeti için: entegratör olarak eklenti (plugin) adresimiz [eklenti adresi]. Teşekkürler.

**iyzico / PayTR'ye (başvuru sonrası soru):**

> Merhaba, QR menüden misafirlerimizin adisyonunu kartla ödemesi için [iyzico Checkout Form / PayTR iFrame API] kullanacağız. Canlı ve test API anahtarlarımızı nereden alabiliriz? [iyzico için: Misafirden T.C. kimlik numarası almıyoruz; alıcı kimlik alanına 11111111111 gönderilmesi uygun mudur?] Teşekkürler.

## Anahtarlar geldiğinde

1. Panele girin, ilgili ekranda alanları doldurun, **Bağlantıyı sına**'ya basın.
2. Test başarılıysa kanal/hesap açılır. Başarısızsa ekrandaki hata mesajı hangi bilginin yanlış olduğunu söyler.
3. İlk gerçek siparişi ve ilk gerçek ödemeyi küçük bir tutarla deneyin; iadesini de kasadan yapın.
