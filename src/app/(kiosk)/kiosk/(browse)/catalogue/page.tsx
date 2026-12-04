import type { Metadata } from 'next';
import { GET as catalogueGet } from '@/app/api/kiosk/catalogue/route';
import { GET as facetsGet } from '@/app/api/kiosk/facets/route';
import { Catalogue } from '@/components/kiosk/Catalogue';
import { QuerySeed } from '@/components/QuerySeed';
import { CATALOGUE_PAGE_SIZE, kioskKeys, pagedKey } from '@/lib/query-keys';
import { routeJson } from '@/server/page-data';

export const metadata: Metadata = { title: 'Catalogue' };

/* K-03 (K-04 opens over it). */
export default function KioskCataloguePage() {
  // First reads (QuerySeed, docs/performance): page 1 of the default sort (the screen opens unfiltered) and the filters.
  const seeds = {
    [pagedKey(kioskKeys.catalogue, { sort: 'newest' }, 1, CATALOGUE_PAGE_SIZE)]: routeJson(catalogueGet, `/api/kiosk/catalogue?sort=newest&page=1&pageSize=${CATALOGUE_PAGE_SIZE}`),
    [kioskKeys.facets]: routeJson(facetsGet, '/api/kiosk/facets'),
  };
  return (
    <QuerySeed seeds={seeds}>
      <Catalogue />
    </QuerySeed>
  );
}
