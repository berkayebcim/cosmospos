export type DisplayMode = 'order_status' | 'menu_board';

export interface DisplayScreenView {
  id: string;
  branchId: string;
  name: string;
  mode: DisplayMode;
  token: string;
  /** Path of the public screen page (append to the web origin). */
  path: string;
  isActive: boolean;
  message: string | null;
  slideSeconds: number;
  categoryIds: string[];
  lastSeenAt: string | null;
  createdAt: string;
}

export interface PublicDisplayOrder {
  number: number;
  /** Short channel hint for the guest ("Paket", "Masa 4" is never shown). */
  channel: 'counter' | 'table' | 'online';
}

export interface PublicDisplayMenuItem {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number;
  /** List price when a campaign lowers the price. */
  listPriceMinor: number | null;
  campaign: string | null;
  imageUrl: string | null;
  soldOut: boolean;
}

export interface PublicDisplay {
  mode: DisplayMode;
  business: string;
  branch: string;
  currency: string;
  message: string | null;
  slideSeconds: number;
  serverTime: string;
  preparing: PublicDisplayOrder[];
  ready: PublicDisplayOrder[];
  categories: { id: string; name: string; items: PublicDisplayMenuItem[] }[];
}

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
