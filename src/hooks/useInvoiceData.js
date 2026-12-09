import { useState, useEffect, useCallback, useRef } from 'react';
import { CONFIG } from '../App.jsx';
import { fetchAllRecords } from '../utils/airtableClient.js';

// Logical name; the Netlify function maps it to the Airtable table (by name, or an env override).
export const INVOICES_TABLE_ID = 'Invoices';

export function useInvoiceData() {
  const [invoiceRecords, setInvoiceRecords] = useState([]);
  const [invoiceLoading, setInvoiceLoading] = useState(true);
  const [invoiceError, setInvoiceError]     = useState(null);
  const timerRef = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      setInvoiceLoading(true);
      setInvoiceError(null);

      const records = await fetchAllRecords(INVOICES_TABLE_ID);
      setInvoiceRecords(records);
    } catch (err) {
      setInvoiceError(err.message || 'Failed to load invoice data from Airtable');
    } finally {
      setInvoiceLoading(false);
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
    invoiceRecords,
    invoiceLoading,
    invoiceError,
    refetch: fetchData,
  };
}
