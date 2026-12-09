import type { Metadata } from 'next';
import { LegalPage } from '../../../components/site/legal-page';

export const metadata: Metadata = { title: 'Çerez politikası' };

export default function CookiePage() {
  return (
    <LegalPage title="Çerez politikası">
      <section>
        <h2>Kullanılan çerezler</h2>
        <ul>
          <li>
            <code>orb_rt</code> — oturumu yenilemek için zorunlu çerez (yalnızca sunucu okur,
            tarayıcı betikleri erişemez). Yalnızca giriş yapan kullanıcılara yazılır.
          </li>
        </ul>
        <p className="mt-2">Reklam veya üçüncü taraf takip çerezi kullanılmaz.</p>
      </section>
      <section>
        <h2>Tarayıcıda saklanan tercihler</h2>
        <ul>
          <li>Açık/koyu tema seçimi</li>
          <li>Mutfak ekranı istasyon, ses ve görünüm tercihleri</li>
          <li>QR menüde misafirin kendi siparişlerini görebilmesi için rastgele cihaz kimliği</li>
        </ul>
        <p className="mt-2">Bu bilgiler yalnızca cihazınızda tutulur; kişisel veri içermez.</p>
      </section>
    </LegalPage>
  );
}
