/*============================================================================
  20261201170000_shipment_customer_po_number.sql — land the column
  bi.vw_FactShipmentLine is about to grow.

  Why
  ---
  power-bi-model PR #7 (merged 2026-12-01) appends CustomerPONumber as the
  last column of bi.vw_FactShipmentLine. The loader skips a source column the
  erp table lacks, so the load would keep working, but every run would report
  COLUMN DRIFT (an etl:column_drift error row and a daily alert) until the
  column exists here. This lands it ahead of the view deploy.

  Applying before the view is deployed is safe: the COPY names only columns
  the view supplies, so this one stays NULL until then.

  What the column is
  ------------------
  The customer's PO for the order the packlist ships, from the ERP order
  header (CUSTOMER_ORDER.CUSTOMER_PO_REF) — the same value, name and type
  erp.fact_order_line.customer_po_number has carried since 002. Order-level,
  so every line of a packlist carries the same value. The grain is unchanged.

  First load after the view deploys
  ---------------------------------
  The table is on swap: merge, which compares every loaded column. Live rows
  hold NULL where the view will supply a PO, so the first merge after the
  view deploy deletes and re-inserts every row whose order has a PO — close
  to a replace-sized rewrite, once, then back to a few hundred rows a run.

  Grants
  ------
  fact_shipment_line is column-granted (20260901190300), so the new column
  is NOT readable by authenticated until granted. Left that way, as with
  service_charge_id / is_service_line (20261119110000): nothing in the app
  reads it yet. It is not sensitive (readable on fact_order_line) — grant by
  name when the shipment views switch from the fact_order_line lookup to
  this column.
============================================================================*/

alter table erp.fact_shipment_line
  add column if not exists customer_po_number text;

comment on column erp.fact_shipment_line.customer_po_number is
  'Customer PO of the order this packlist ships (ERP order header); same '
  'value as erp.fact_order_line.customer_po_number. Published by the view '
  'from power-bi-model PR #7 (2026-12-01); null until that view is deployed.';
