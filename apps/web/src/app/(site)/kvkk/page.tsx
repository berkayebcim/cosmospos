import type { Metadata } from 'next';
import { LegalPage } from '../../../components/site/legal-page';

export const metadata: Metadata = { title: 'KVKK aydınlatma metni' };

export default function KvkkPage() {
  return (
    <LegalPage title="KVKK aydınlatma metni">
      <section>
        <h2>Demo talep formunda alınan bilgiler</h2>
        <ul>
          <li>Ad soyad, işletme adı, e-posta; isteğe bağlı telefon, şube sayısı ve mesaj</li>
          <li>Formun gönderildiği IP adresi (kötüye kullanımı önlemek için)</li>
          <li>Aydınlatma metninin onaylandığı zaman</li>
        </ul>
        <p className="mt-2">
          Bu bilgiler yalnızca platform yöneticilerinin görebildiği demo talepleri listesinde
          tutulur ve talebin yanıtlanması için kullanılır.
        </p>
      </section>
      <section>
        <h2>Restoran panelinde işlenen bilgiler</h2>
        <p>
          Her işletmenin verisi veritabanı düzeyinde diğer işletmelerden ayrılır. Müşteri kayıtları
          işletme tarafından anonimleştirilebilir. Finansal kayıtlar yasal saklama için silinmez,
          kişisel alanlar anonimleştirilir. Online platform siparişlerindeki teslimat bilgileri (ad,
          telefon, adres) yalnızca ilgili siparişte tutulur ve denetim kayıtlarına yazılmaz.
        </p>
      </section>
      <section>
        <h2>Başvuru</h2>
        <p>Veri sorumlusu ve başvuru kanalı bilgileri hukuki metinle birlikte yayımlanacaktır.</p>
      </section>
    </LegalPage>
  );
}
