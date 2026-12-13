export type CampaignKind = 'percent' | 'fixed_price';

export interface CampaignView {
  id: string;
  name: string;
  branch: { id: string; name: string } | null;
  kind: CampaignKind;
  percent: number | null;
  priceMinor: number | null;
  productIds: string[];
  categoryIds: string[];
  daysOfWeek: number[];
  startTime: string | null;
  endTime: string | null;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
  /** Running right now in at least one branch it covers. */
  activeNow: boolean;
  createdAt: string;
}

/** Applied campaign shown next to a price. */
export interface AppliedCampaign {
  name: string;
  listPriceMinor: number;
}
