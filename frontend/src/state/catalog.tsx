import { useLayoutEffect, type PropsWithChildren } from 'react';
import { api } from '../api/client';
import { applyPharmacyCatalog, clearPrescriptionOffers, markCatalogUnavailable } from '../data/catalog';
import { useProfile } from './profile';

export function CatalogProvider({ children }: PropsWithChildren) {
  const { profile } = useProfile();
  useLayoutEffect(() => {
    let live = true;
    clearPrescriptionOffers();
    const refresh = () => (profile ? api.customerCatalog() : api.publicCatalog()).then(value => { if (live) applyPharmacyCatalog(value); }).catch(() => { if (live) markCatalogUnavailable(); });
    void refresh();
    const timer = setInterval(refresh, 20000);
    return () => { live = false; clearInterval(timer); };
  }, [profile?.id, profile?.email]);
  return children;
}
