import { useState, useEffect, useCallback, useRef } from 'react';
import { CONFIG } from '../App.jsx';
import { fetchAllRecords } from '../utils/airtableClient.js';

// Logical name; the Netlify function maps it to the Airtable table (by name, or an env override).
export const VENDORS_TABLE_ID = 'Vendors Catalog';

export function useVendorData() {
  const [vendorRecords, setVendorRecords] = useState([]);
  const [vendorLoading, setVendorLoading] = useState(true);
  const [vendorError, setVendorError]     = useState(null);
  const timerRef = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      setVendorLoading(true);
      setVendorError(null);

      const records = await fetchAllRecords(VENDORS_TABLE_ID);
      setVendorRecords(records);
    } catch (err) {
      setVendorError(err.message || 'Failed to load vendor data from Airtable');
    } finally {
      setVendorLoading(false);
    }
  }, []);

  // Initial fetch + auto-refresh
  useEffect(() => {
    fetchData();

    timerRef.current = setInterval(fetchData, CONFIG.REFRESH_INTERVAL_MS);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [fetchData]);

  return {
    vendorRecords,
    vendorLoading,
    vendorError,
    refetch: fetchData,
  };
}
