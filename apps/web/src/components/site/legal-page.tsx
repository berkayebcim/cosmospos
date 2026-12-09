import type { ReactNode } from 'react';
import { Alert } from '../ui/alert';

/**
 * Legal pages. The binding texts (data controller details, retention periods,
 * legal bases) are written by legal counsel; until they are approved the page
 * says so and lists only technical facts about what the product actually does.
 */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <div className="mt-6">
        <Alert tone="warning" title="Hukuki metin onay sürecinde">
          Bu sayfanın bağlayıcı metni hukuk danışmanı onayından sonra yayımlanacaktır. Aşağıda
          yalnızca sistemin bugün teknik olarak ne yaptığı yer alır; hukuki bir taahhüt değildir.
        </Alert>
      </div>
      <div className="mt-8 space-y-6 text-sm leading-relaxed [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
        {children}
      </div>
    </article>
  );
}
