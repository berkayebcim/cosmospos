import { BRAND } from '@cosmospos/shared';

/** "Powered by Galaxy's Code" (product chrome) or "A product by Galaxy's Code" (marketing, about). */
export function Signature({
  kind = 'poweredBy',
  className = '',
}: {
  kind?: 'poweredBy' | 'productBy';
  className?: string;
}) {
  const text = kind === 'poweredBy' ? BRAND.poweredBy : BRAND.signature;
  const [lead, company] = text.split(BRAND.company);
  return (
    <p className={`text-xs text-muted ${className}`}>
      {lead}
      <span className="font-semibold text-foreground/80">{BRAND.company}</span>
      {company}
    </p>
  );
}
