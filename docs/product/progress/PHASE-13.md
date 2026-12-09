# Faz 13 — İlerleme Raporu

**Kapsam:** Tanıtım sitesi, demo talep formu ve platformda takibi, yasal sayfalar (metin onayı bekliyor), web güvenlik başlıkları; ayrıca online sipariş platformları modülü · **Tarih:** 2026-12-09 · **Durum:** ✅ Tamamlandı (Lighthouse ölçümü Faz 14'e kaldı)

## Doğrulama sonuçları

| Kontrol        | Komut                               | Sonuç                                                                                                                                             |
| -------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Marka taraması | `npm run brand:check`               | ✅                                                                                                                                                |
| Format         | `npm run format:check`              | ✅                                                                                                                                                |
| Lint           | `npm run lint` (`--max-warnings=0`) | ✅ 0 sorun                                                                                                                                        |
| TypeScript     | `npm run typecheck`                 | ✅                                                                                                                                                |
| Migration      | `20261209150000_delivery_channels`  | ✅ kanal, ürün eşleştirme ve platform bildirim kuyruğu tabloları (RLS), sipariş kanal alanları                                                    |
| Testler        | `npm test`                          | ✅ 233/233 (shared 18, validation 11, api 183, web 21)                                                                                            |
| Build          | `npm run build`                     | ✅ yeni rotalar: `/`, `/kvkk`, `/gizlilik`, `/cerez`, `/app/delivery`, `/admin/demo-requests`                                                     |
| Canlı kontrol  | Tarayıcıda                          | ✅ Tanıtım sayfası masaüstü ve 375 px (yatay taşma yok), paketler canlı veriden; Online Siparişler: kanal bağlama → elle sipariş → kabul → mutfak |

## Tamamlanan işler

- **Tanıtım sitesi (`/`):** hero, sekiz ürün bölümü (QR menü, sipariş, mutfak, garson, kasa, stok, rapor, çoklu şube), online platformlar, paketler (canlı `GET /public/plans`), SSS, demo formu, alt bilgi. Gerçek dışı yorum veya istatistik yok. Paket fiyatı 0 ise "Fiyat için iletişime geçin" gösterilir.
- **Demo talebi:** `POST /public/demo-requests`. Aydınlatma onayı zorunlu, alan bazlı hatalar, gizli bot tuzağı (sessizce yok sayılır), IP başına saatte 5 istek. Talep `demo_requests` tablosuna yazılır ve platform yöneticilerine panel bildirimi gider.
- **Platform Demo Talepleri (`/admin/demo-requests`):** durum filtresi, sayfalama, e-posta ve telefon bağlantıları, durum değişikliği (denetim kaydıyla).
- **Yasal sayfalar:** KVKK, gizlilik ve çerez sayfaları. Bağlayıcı metin hukuk onayı beklediği için sayfa bunu açıkça belirtir ve yalnızca sistemin teknik olarak yaptıklarını listeler.
- **Sertleştirme:** CSP'nin betik dışı yönergeleri (`frame-ancestors`, `base-uri`, `object-src`, `form-action`), üretimde HSTS, `robots.txt` (panel, QR ve kimlik sayfaları dizine kapalı).
- **Online sipariş platformları:** ayrıntılar `docs/DELIVERY_INTEGRATION.md`'de.

## Alınan profesyonel kararlar

- Ürün ekran görüntüsü kullanılmadı. Görüntüler gerçek arayüzden ve "Demo verisi" etiketiyle eklenecek (yayın öncesi içerik işi).
- Betik kaynaklarını kısıtlayan tam CSP, Next.js nonce altyapısı gerektirdiği için Faz 14 güvenlik sertleştirmesine bırakıldı.
- Eski `demo-request` doğrulama şeması yeni `marketing` şemasıyla birleştirildi (aynı kurallar, boş telefon kabul ediliyor).

## Bekleyen dış kararlar

- KVKK aydınlatma, gizlilik ve çerez metinleri (OI-04, OI-07): veri sorumlusu, saklama süreleri, başvuru kanalı.
- Demo talebi e-posta bildirimi: e-posta sağlayıcısı (OI-04).
- Paket fiyatları ve paket açıklamaları (OI-03). Seed açıklamalarındaki "Demo fiyat" notu Platform › Paketler'den güncellenmeli.
- Platform ortaklıkları: Yemeksepeti/Delivery Hero, Getir, Trendyol, Migros.
