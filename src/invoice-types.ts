/** Shared by the server and the panel. */
export const STATUSES = ['open', 'overdue', 'paid'] as const;
export type Status = (typeof STATUSES)[number];

export interface Invoice {
  id: string;
  customer: string;
  status: Status;
  issued_on: string;
  due_on: string;
  paid_on: string | null;
  total_cents: number;
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit_cents: number;
}

export interface StatusTotal {
  status: Status;
  count: number;
  total_cents: number;
}
