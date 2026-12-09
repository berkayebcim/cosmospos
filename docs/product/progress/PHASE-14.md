# Faz 14 — İlerleme Raporu

**Kapsam:** Kabul testleri, güvenlik sertleştirme, yük testi, yedekleme, gözlemlenebilirlik · **Tarih:** 2026-12-09 · **Durum:** 🟡 Kod tamam; yayın, dış kararları bekliyor

## Doğrulama sonuçları

| Kontrol                         | Komut                                              | Sonuç                             |
| ------------------------------- | -------------------------------------------------- | --------------------------------- |
| Marka, format, lint, TypeScript | `brand:check`, `format:check`, `lint`, `typecheck` | ✅                                |
| Birim ve entegrasyon testleri   | `npm test`                                         | ✅                                |
| Kabul testleri                  | `npm run test:e2e`                                 | ✅ 26/26                          |
| Yük                             | `npm run test:load -w @cosmospos/api`              | ✅ 150 misafir: sipariş p95 38 ms |
| Bağımlılık taraması             | `npm audit --omit=dev`                             | ✅ 0 açık                         |
| Geri yükleme                    | Veritabanı kopyası ikinci sunucuda                 | ✅ 84 kontrol eşleşti             |

## Kabul akışları

1–16 ve 18–20 gerçek arayüz, API ve PostgreSQL ile geçti. **17 (online ödeme sandbox) karşılanmadı:** ödeme kuruluşu seçilmedi; test yalnızca ürünün online ödeme sunuyormuş gibi görünmediğini doğrular.

## Bulunan ve düzeltilen hatalar

- Garson, kasa ve mutfak hesapları şubelerini göremiyordu. Önceki testler bu ekranları yönetici hesabıyla denediği için yakalamamıştı.
- İstek limitleri IP başınaydı; aynı Wi-Fi'daki misafirler birbirinin limitini tüketiyordu. Sipariş limiti artık masa başına.
- Aynı masadan eşzamanlı ilk siparişlerden biri 409 alıyordu.
- Docker web imajında `public/` dosyaları yoktu.

## Doğrulanmayanlar

- `pg_dump` tabanlı yedek betiği bu bilgisayarda çalışmadı (araç yok); dosya düzeyinde kopyayla tatbikat yapıldı. Betiğin kendisi ve CI adımları ilk kez GitHub'a gönderilince koşacak.
- OWASP ZAP, Lighthouse, bağımsız sızma testi ve fiş yazıcısı.
- Sentry gerçek bir hesapla denenmedi; tarayıcı hataları gönderilmiyor.
