import type { Metadata } from 'next';
import { LegalPage } from '../../../components/site/legal-page';

export const metadata: Metadata = { title: 'Gizlilik politikası' };

export default function PrivacyPage() {
  return (
    <LegalPage title="Gizlilik politikası">
      <section>
        <h2>Güvenlik önlemleri</h2>
        <ul>
          <li>Parolalar geri çevrilemez biçimde (Argon2) saklanır.</li>
          <li>Platform yöneticileri için iki adımlı doğrulama zorunludur.</li>
          <li>Entegrasyon bilgileri ve doğrulama anahtarları şifreli (AES-256-GCM) saklanır.</li>
          <li>Kritik işlemler kim, ne zaman, nereden bilgisiyle denetim kaydına yazılır.</li>
          <li>Destek ekibi bir işletmenin verisine yalnızca işletmenin onayıyla, süreli erişir.</li>
        </ul>
      </section>
      <section>
        <h2>Üçüncü taraflar</h2>
        <p>
          Online sipariş platformları bağlandığında sipariş bilgileri ilgili platformdan alınır.
          Kullanılan barındırma, e-posta ve ödeme hizmeti sağlayıcıları hukuki metinle birlikte
          listelenecektir.
        </p>
      </section>
    </LegalPage>
  );
}
