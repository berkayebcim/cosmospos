import type { Metadata } from 'next';
import {
  BarChart3,
  Bike,
  Boxes,
  Building2,
  ChefHat,
  HandPlatter,
  QrCode,
  ReceiptText,
  ShieldCheck,
  ClipboardList,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { BRAND } from '@cosmospos/shared';
import { DemoForm } from '../../components/site/demo-form';
import { PlansSection } from '../../components/site/plans-section';

export const metadata: Metadata = {
  title: { absolute: `${BRAND.productName} — Restoran yönetim platformu` },
  description:
    'QR menü, sipariş, mutfak ekranı, garson, kasa, stok, online sipariş platformları ve gelir-gider raporları tek panelde.',
};

interface Feature {
  id: string;
  icon: LucideIcon;
  title: string;
  text: string;
  points: string[];
}

/** Each block describes a screen that exists and works in the product today. */
const FEATURES: Feature[] = [
  {
    id: 'qr',
    icon: QrCode,
    title: 'QR menü ve masadan sipariş',
    text: 'Misafir masadaki kodu okutur, menüyü görür, siparişini verir ve durumunu takip eder.',
    points: [
      'Şubeye özel fiyat ve stok durumu',
      'Alerjen, porsiyon ve ekstra seçimleri',
      'Garson çağırma ve hesap isteme',
    ],
  },
  {
    id: 'siparis',
    icon: ClipboardList,
    title: 'Sipariş yönetimi',
    text: 'Fiyat her zaman sunucuda hesaplanır; her durum değişikliği geçmişe yazılır.',
    points: [
      'Onay bekleyen QR siparişleri',
      'Ret ve iptalde gerekçe zorunlu',
      'Masa durumu otomatik',
    ],
  },
  {
    id: 'mutfak',
    icon: ChefHat,
    title: 'Mutfak ekranı',
    text: 'Siparişler istasyonlara bölünür; geciken fiş renk ve sesle uyarır.',
    points: [
      'Sıcak, soğuk, bar istasyonları',
      'Ürün bazında hazır işaretleme',
      'Bekleme süresi takibi',
    ],
  },
  {
    id: 'garson',
    icon: HandPlatter,
    title: 'Garson ekranı',
    text: 'Masa planı, hazır ürünlerin servisi ve misafir çağrıları tek ekranda.',
    points: ['Masadan sipariş alma', 'Hazır ürün bildirimi', 'Çağrılara anında yanıt'],
  },
  {
    id: 'kasa',
    icon: ReceiptText,
    title: 'Kasa ve gün sonu',
    text: 'Adisyon, bölme, indirim, iade ve gün sonu kapanışı; finansal kayıt silinmez.',
    points: ['Nakit, kart (POS cihazı) kaydı', 'Gerekçeli indirim ve iade', 'Gün sonu fark raporu'],
  },
  {
    id: 'stok',
    icon: Boxes,
    title: 'Mutfak stoku ve tedarik',
    text: 'Reçeteye göre satışta otomatik stok düşümü; tedarik girişi ve kritik stok uyarısı.',
    points: ['Reçete ve gıda maliyeti', 'Tedarikçi ve alım kaydı', 'Fire ve sayım hareketleri'],
  },
  {
    id: 'rapor',
    icon: BarChart3,
    title: 'Gelir, gider ve kâr',
    text: 'Günlük, haftalık ve aylık gelir-gider grafiği; kira, fatura, maaş gibi giderler.',
    points: [
      'Gıda maliyeti ve kâr',
      'Ödeme yöntemi ve kaynak kırılımı',
      'En çok satanlar, yoğun saatler',
    ],
  },
  {
    id: 'sube',
    icon: Building2,
    title: 'Çoklu şube',
    text: 'Her şubenin menü fiyatı, saatleri, personeli ve raporu ayrı; merkezden tek bakış.',
    points: ['Şube bazlı yetkiler', 'Şube kıyaslamalı raporlar', 'Rol ve izin yönetimi'],
  },
];

const FAQ = [
  {
    q: 'Kurulum için donanım gerekiyor mu?',
    a: 'Hayır. Panel, mutfak ve garson ekranları tarayıcıda çalışır; tablet, telefon veya bilgisayar yeterlidir. QR kodlarını panelden PDF olarak indirip yazdırırsınız.',
  },
  {
    q: 'Yemeksepeti, Getir Yemek ve Trendyol Yemek siparişleri nasıl gelir?',
    a: 'Her şube kendi platform mağazasını bağlar ve platform ürünlerini menüsüyle eşleştirir. Siparişler tek ekranda kabul edilir, mutfağa düşer, stoktan düşülür ve gelire yazılır. Platformların resmî API bağlantısı, ortaklık onayı süreci tamamlandıkça açılır; o zamana kadar platform tabletindeki sipariş tek ekrandan girilir.',
  },
  {
    q: 'Online ödeme alabilir miyim?',
    a: 'Kasa tahsilatları (nakit, POS cihazı kart kaydı) çalışır. Online ödeme, ödeme kuruluşu entegrasyonu tamamlandığında açılacaktır.',
  },
  {
    q: 'Verilerim kimde?',
    a: 'Her işletmenin verisi veritabanı düzeyinde ayrılır; başka işletme göremez. Destek ekibi yalnızca sizin onayınızla, süreli ve kayıt altında erişebilir.',
  },
  {
    q: 'Paket değiştirebilir miyim?',
    a: 'Evet. Panelden paket değişikliği talep edersiniz; onaylandığında yeni modüller hemen açılır. Abonelik bitse bile verileriniz silinmez.',
  },
];

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-border">
        <div aria-hidden className="orb-sky absolute inset-0 hidden dark:block" />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-48 -top-48 size-[40rem] rounded-full border border-primary/15"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-[26rem] rounded-full border border-primary/20"
        />
        <div className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <p className="text-sm font-semibold tracking-[0.2em] text-primary">
            RESTORAN YÖNETİM PLATFORMU
          </p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            {BRAND.sloganTr}
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-muted">
            QR menüden mutfağa, garsondan kasaya, stoktan online sipariş platformlarına kadar
            restoranınızın tüm işleyişi tek panelde. Gelir, gider ve kârınızı günlük, haftalık ve
            aylık görün.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="#demo"
              className="inline-flex h-12 items-center rounded-lg bg-primary px-6 font-medium text-primary-foreground transition hover:-translate-y-px hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Ücretsiz demo talep et
            </a>
            <a
              href="#ozellikler"
              className="inline-flex h-12 items-center rounded-lg border border-border bg-surface px-6 font-medium transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Neler yapabilirim?
            </a>
          </div>
          <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
            <li className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> İşletme verisi veritabanı
              düzeyinde ayrı
            </li>
            <li className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> İki adımlı doğrulama ve
              denetim kaydı
            </li>
            <li className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> Finansal kayıtlar silinmez
            </li>
          </ul>
        </div>
      </section>

      <section id="ozellikler" aria-labelledby="ozellikler-h" className="scroll-mt-20">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 id="ozellikler-h" className="text-3xl font-semibold tracking-tight">
            Restoranın her köşesi için bir ekran
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            Ekranlar birbirine bağlı çalışır: misafirin verdiği sipariş mutfağa düşer, hazır olunca
            garsona bildirilir, ödemeyle kasaya ve rapora yazılır.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <article
                key={f.id}
                id={f.id}
                className="scroll-mt-20 rounded-card-lg border border-border bg-surface p-5"
              >
                <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                  <f.icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm text-muted">{f.text}</p>
                <ul className="mt-3 space-y-1 text-sm">
                  {f.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <span
                        aria-hidden
                        className="mt-2 size-1.5 shrink-0 rounded-full bg-primary"
                      />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section
        id="platformlar"
        aria-labelledby="platformlar-h"
        className="scroll-mt-20 border-y border-border orb-sky bg-ink text-white"
      >
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:items-center">
          <div>
            <span className="grid size-10 place-items-center rounded-lg bg-white/10">
              <Bike className="size-5" aria-hidden />
            </span>
            <h2 id="platformlar-h" className="mt-4 text-3xl font-semibold tracking-tight">
              Online siparişler tek ekranda
            </h2>
            <p className="mt-3 opacity-80">
              Yemeksepeti, Getir Yemek, Trendyol Yemek ve Migros Yemek siparişlerini ayrı ayrı
              tabletlerde değil, tek ekranda karşılayın. Kendi platform üyeliğinizi bağlarsınız;
              siparişler mutfağa, stoğa ve gelir raporuna normal akışla yazılır.
            </p>
          </div>
          <ol className="grid gap-3">
            {[
              ['Bağlayın', 'Şubenizin platformdaki mağaza kodunu girin.'],
              ['Eşleştirin', 'Platform ürünlerini menünüzdeki ürünlerle eşleştirin.'],
              ['Kabul edin', 'Siparişi tek tıkla kabul edin; mutfak fişi açılır.'],
              ['Teslim edin', 'Kurye aldığında işaretleyin; tutar gelire yazılır.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-4 rounded-xl bg-white/5 p-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/15 text-sm font-semibold">
                  {i + 1}
                </span>
                <span>
                  <span className="font-semibold">{t}</span>
                  <span className="block text-sm opacity-80">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="paketler" aria-labelledby="paketler-h" className="scroll-mt-20">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 id="paketler-h" className="text-3xl font-semibold tracking-tight">
            Paketler
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            İşletmenizin büyüklüğüne göre başlayın, ihtiyaç oldukça paketinizi yükseltin.
          </p>
          <PlansSection />
        </div>
      </section>

      <section id="sss" aria-labelledby="sss-h" className="scroll-mt-20 border-t border-border">
        <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <h2 id="sss-h" className="text-3xl font-semibold tracking-tight">
            Sık sorulan sorular
          </h2>
          <div className="mt-8 divide-y divide-border rounded-card-lg border border-border bg-surface">
            {FAQ.map((f) => (
              <details key={f.q} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span
                    aria-hidden
                    className="text-muted transition group-open:rotate-45 motion-reduce:transition-none"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section
        id="demo"
        aria-labelledby="demo-h"
        className="scroll-mt-20 border-t border-border bg-surface"
      >
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <h2 id="demo-h" className="text-3xl font-semibold tracking-tight">
              Ücretsiz demo talep edin
            </h2>
            <p className="mt-3 text-muted">
              Bilgilerinizi bırakın; işletmenize uygun kurulumu birlikte planlayalım ve paneli kendi
              menünüzle deneyin.
            </p>
          </div>
          <DemoForm />
        </div>
      </section>
    </>
  );
}
