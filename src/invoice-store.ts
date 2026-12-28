import { type Invoice, type InvoiceLine, STATUSES, type Status, type StatusTotal } from './invoice-types';

/** Every query starts here, so none can forget the owner. ?1 is always the signed-in user. */
const OWN_INVOICES = `
  WITH own AS (
    SELECT i.id, i.customer, i.issued_on, i.due_on, i.paid_on,
      CASE
        WHEN i.paid_on IS NOT NULL THEN 'paid'
        WHEN i.due_on < date('now') THEN 'overdue'
        ELSE 'open'
      END AS status,
      (SELECT COALESCE(SUM(l.quantity * l.unit_cents), 0) FROM invoice_lines l WHERE l.invoice_id = i.id) AS total_cents
    FROM invoices i
    WHERE i.owner_id = ?1
  )`;

/** Read access to the invoices of one user. The owner is fixed at construction and is not a parameter of any method. */
export class InvoiceStore {
  readonly #db: D1Database;
  readonly #ownerId: string;

  constructor(db: D1Database, ownerId: string) {
    if (!ownerId) throw new Error('InvoiceStore needs a signed-in user');
    this.#db = db;
    this.#ownerId = ownerId;
  }

  async list(filter: { status?: Status; customer?: string; limit: number }): Promise<{ invoices: Invoice[]; matches: number }> {
    const { results } = await this.#db
      .prepare(
        `${OWN_INVOICES}
        SELECT *, COUNT(*) OVER () AS matches FROM own
        WHERE (?2 IS NULL OR status = ?2)
          AND (?3 IS NULL OR instr(lower(customer), lower(?3)) > 0)
        ORDER BY due_on DESC, id DESC
        LIMIT ?4`,
      )
      .bind(this.#ownerId, filter.status ?? null, filter.customer ?? null, filter.limit)
      .all<Invoice & { matches: number }>();
    return {
      invoices: results.map(({ matches: _, ...invoice }) => invoice),
      matches: results[0]?.matches ?? 0,
    };
  }

  /** Returns null both for an unknown ID and for an invoice of someone else. */
  async get(id: string): Promise<(Invoice & { lines: InvoiceLine[] }) | null> {
    const invoice = await this.#db
      .prepare(`${OWN_INVOICES} SELECT * FROM own WHERE id = ?2`)
      .bind(this.#ownerId, id)
      .first<Invoice>();
    if (!invoice) return null;
    const { results: lines } = await this.#db
      .prepare(
        `${OWN_INVOICES}
        SELECT l.description, l.quantity, l.unit_cents
        FROM invoice_lines l JOIN own ON own.id = l.invoice_id
        WHERE l.invoice_id = ?2 ORDER BY l.position`,
      )
      .bind(this.#ownerId, id)
      .all<InvoiceLine>();
    return { ...invoice, lines };
  }

  async totals(): Promise<StatusTotal[]> {
    const { results } = await this.#db
      .prepare(`${OWN_INVOICES} SELECT status, COUNT(*) AS count, SUM(total_cents) AS total_cents FROM own GROUP BY status`)
      .bind(this.#ownerId)
      .all<StatusTotal>();
    return STATUSES.map((status) => results.find((row) => row.status === status) ?? { status, count: 0, total_cents: 0 });
  }
}
