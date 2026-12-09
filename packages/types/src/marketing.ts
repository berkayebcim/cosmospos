export type DemoRequestStatus = 'new' | 'contacted' | 'qualified' | 'closed';

export interface DemoRequestView {
  id: string;
  fullName: string;
  companyName: string;
  email: string;
  phone: string | null;
  branchCount: number | null;
  message: string | null;
  status: DemoRequestStatus;
  kvkkConsentAt: string;
  createdAt: string;
}
