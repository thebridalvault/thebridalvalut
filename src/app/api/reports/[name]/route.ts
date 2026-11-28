import { apiRoute } from '@/server/api-route';
import { failures } from '@/server/errors';
import { reportCsv, runReport } from '@/server/reports';
import { REPORT_NAMES, reportParamsSchema, reportQuerySchema, type ReportName } from '@/validators/report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isReport = (name: string): name is ReportName => (REPORT_NAMES as readonly string[]).includes(name);

/*
 * GET /api/reports/{revenue,items,balances,overdue,staff} (AD-09, B7, Admin): JSON, or with
 * ?format=csv a UTF-8 CSV (BOM, CRLF) named <report>-<from>-to-<to>.csv. Every export is audited
 * `report.export` with the period and row count, never the rows. The B7 prompt's names map onto
 * these five (D-337): rentals-by-product, utilisation, top-items → items; outstanding → balances;
 * staff-performance → staff.
 */
export const GET = apiRoute({ permission: 'reports:read', auth: 'session', params: reportParamsSchema, query: reportQuerySchema }, async ({ params, query, audit }) => {
  if (!isReport(params.name)) throw failures.notFound('That report');
  const { format, ...range } = query;
  if (format !== 'csv') return runReport(params.name, range);
  const csv = await reportCsv(params.name, range);
  await audit({ action: 'report.export', entity: 'report', entityId: params.name, meta: { filename: csv.filename, rows: csv.rows, compare: range.compare } }, { critical: true });
  return new Response(csv.text, {
    status: 200,
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csv.filename}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
});
