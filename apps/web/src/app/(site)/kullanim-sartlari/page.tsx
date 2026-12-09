import type { Metadata } from 'next';
import { LegalPage } from '../../../components/site/legal-page';

export const metadata: Metadata = { title: 'Kullanım şartları' };

export default function TermsPage() {
  return (
    <LegalPage title="Kullanım şartları">
      <section>
        <h2>Hizmetin kapsamı</h2>
        <p>
          CosmosPos; masa, QR menü, sipariş, mutfak, kasa, stok, online sipariş platformları ve
          gelir-gider raporlarını tek panelde toplayan bulut tabanlı bir restoran yönetim
          yazılımıdır. Hangi modüllerin kullanılabildiği seçilen pakete göre belirlenir.
        </p>
      </section>
      <section>
        <h2>Hesap ve erişim</h2>
        <ul>
          <li>
            Her kullanıcı kendi hesabıyla giriş yapar; yetkiler işletme sahibince rollerle verilir.
          </li>
          <li>
            Kullanıcı işlemleri denetim kaydına yazılır ve işletme yöneticisince görüntülenebilir.
          </li>
          <li>Her işletmenin verisi diğer işletmelerden veritabanı düzeyinde ayrılır.</li>
        </ul>
      </section>
      <section>
        <h2>Finansal kayıtlar</h2>
        <ul>
          <li>
            Ödeme, iade, gider ve tedarikçi cari kayıtları silinmez; hatalı kayıt gerekçe yazılarak
            iptal edilir ve geçmişte görünür kalır.
          </li>
          <li>
            Uygulama; yazar kasa, ÖKC veya e-Arşiv/e-Fatura düzenleme hizmeti değildir. Mali belge
            yükümlülükleri işletmeye aittir.
          </li>
        </ul>
      </section>
      <section>
        <h2>İçerik sorumluluğu</h2>
        <p>
          Menü, fiyat, alerjen ve besin değeri bilgilerini işletme girer. Reçeteden hesaplanan besin
          değerleri tahminidir; menüde gösterilen bilgilerin doğruluğundan işletme sorumludur.
        </p>
      </section>
      <section>
        <h2>Online sipariş platformları</h2>
        <p>
          Yemek sipariş platformlarıyla bağlantı, işletmenin o platformla yaptığı sözleşme ve
          platformun verdiği erişim bilgileriyle kurulur. Platform kuralları ve komisyonları ilgili
          platformla işletme arasındadır.
        </p>
      </section>
    </LegalPage>
  );
}
