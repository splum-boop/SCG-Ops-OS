export const AIRTABLE_FUNCTION_PATH = '/.netlify/functions/airtable';

const MAX_PAGES = 500;

async function airtableRequest(payload) {
  let response;
  try {
    response = await fetch(AIRTABLE_FUNCTION_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('Unable to reach the Airtable service');
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error('Authentication error — please check your Airtable token');
  }
  if (!response.ok) {
    const fallback = payload && payload.table
      ? `Airtable fetch failed for "${payload.table}": ${response.status}`
      : `Airtable request failed (${response.status})`;
    throw new Error(typeof data.error === 'string' && data.error ? data.error : fallback);
  }
  return data;
}

/** Page through a dashboard table the same way the hooks used to. */
export async function fetchAllRecords(table) {
  const records = [];
  let offset = null;
  let pages = 0;

  do {
    pages += 1;
    if (pages > MAX_PAGES) {
      throw new Error(`Airtable fetch failed for "${table}": too many pages`);
    }
    const page = await airtableRequest({
      op: 'list',
      table,
      ...(offset ? { offset } : {}),
    });
    if (Array.isArray(page.records)) records.push(...page.records);
    offset = typeof page.offset === 'string' && page.offset ? page.offset : null;
  } while (offset);

  return records;
}
