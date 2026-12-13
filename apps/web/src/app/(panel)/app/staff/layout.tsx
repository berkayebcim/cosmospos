import { PageHeader } from '../../../../components/ui/layout';

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader
        title="Personel"
        description="Çalışanlar, giriş hesapları, görevler, PIN kodları ve şube atamaları tek listede."
      />
      {children}
    </>
  );
}
