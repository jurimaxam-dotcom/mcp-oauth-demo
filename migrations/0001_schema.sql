CREATE TABLE invoices (
  id        TEXT PRIMARY KEY,
  owner_id  TEXT NOT NULL,
  customer  TEXT NOT NULL,
  issued_on TEXT NOT NULL,
  due_on    TEXT NOT NULL,
  paid_on   TEXT
);
CREATE INDEX invoices_by_owner ON invoices (owner_id, due_on);

CREATE TABLE invoice_lines (
  invoice_id  TEXT NOT NULL REFERENCES invoices (id),
  position    INTEGER NOT NULL,
  description TEXT NOT NULL,
  quantity    INTEGER NOT NULL,
  unit_cents  INTEGER NOT NULL,
  PRIMARY KEY (invoice_id, position)
);
