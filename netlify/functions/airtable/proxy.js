/**
 * Read-only Airtable proxy for the SCG Ops OS dashboard and handheld page.
 *
 * The browser never receives AIRTABLE_TOKEN. Callers cannot choose a base,
 * a table outside the allowlist, or an HTTP method. Handheld writes do not
 * go to Airtable; they are posted to the existing Make webhook from the page.
 *
 * Base and table ids are NOT fixed in code. The base comes from the server-side env var
 * AIRTABLE_BASE_ID (falls back to the demo base below). Tables are addressed by NAME, which a
 * duplicated base keeps; optional env overrides exist if a client renames a table:
 *   AIRTABLE_TABLE_DAILY_SALES, AIRTABLE_TABLE_KPI_TARGETS, AIRTABLE_TABLE_STORE_LOCATIONS,
 *   AIRTABLE_TABLE_INVOICES, AIRTABLE_TABLE_VENDORS, AIRTABLE_TABLE_STORE_USERS,
 *   AIRTABLE_TABLE_ITEMS, AIRTABLE_TABLE_INVENTORY
 * None of these are VITE_ variables, so none reach the browser.
 */

const DEFAULT_BASE_ID = 'appTxjUklSxnapgJr';
const BASE_ID_RE = /^app[A-Za-z0-9]{14}$/;

function getBaseId(env) {
  const v = env && typeof env.AIRTABLE_BASE_ID === 'string' ? env.AIRTABLE_BASE_ID.trim() : '';
  return BASE_ID_RE.test(v) ? v : DEFAULT_BASE_ID;
}

// Logical table name (what the browser asks for) -> env override + default Airtable table name.
const TABLE_CONFIG = {
  'Daily Sales & Labor': { env: 'AIRTABLE_TABLE_DAILY_SALES', fallback: 'Daily Sales & Labor' },
  'KPI Targets':         { env: 'AIRTABLE_TABLE_KPI_TARGETS', fallback: 'KPI Targets' },
  'Store Locations':     { env: 'AIRTABLE_TABLE_STORE_LOCATIONS', fallback: 'Store Locations' },
  'Invoices':            { env: 'AIRTABLE_TABLE_INVOICES', fallback: 'Invoices' },
  'Vendors Catalog':     { env: 'AIRTABLE_TABLE_VENDORS', fallback: 'Vendors Catalog' },
  'Store Users':         { env: 'AIRTABLE_TABLE_STORE_USERS', fallback: 'Store Users' },
  'Items Master':        { env: 'AIRTABLE_TABLE_ITEMS', fallback: 'Items Master' },
  'Store Inventory':     { env: 'AIRTABLE_TABLE_INVENTORY', fallback: 'Store Inventory' },
};

// Old bundles asked for these two tables by id. Accept them as aliases so a cached page keeps working.
const LEGACY_TABLE_IDS = {
  tblfrLtcI2LLGkdQn: 'Invoices',
  tbl6lZrvp0ZlEtrAa: 'Vendors Catalog',
};

function resolveTable(logical, env) {
  const cfg = TABLE_CONFIG[logical];
  if (!cfg) return null;
  const v = env && typeof env[cfg.env] === 'string' ? env[cfg.env].trim() : '';
  return v || cfg.fallback;
}
const API_ROOT = 'https://api.airtable.com/v0';
const MAX_BODY_CHARS = 8000;
const RECORD_ID = /^rec[a-zA-Z0-9]{10,20}$/;

// Fields the dashboard actually reads. Anything else in these tables
// (staff emails, vendor account numbers, invoice raw JSON, attachments)
// is not requested and is stripped if Airtable returns it.
const LIST_TABLES = {
  'Daily Sales & Labor': [
    'Date',
    'Sales Plan / Budget',
    'Gross Sales',
    'LY Gross Sales',
    'Labor Hours',
    'LY Hours',
    'Labor Cost',
    'LY Labor Cost',
    'Labor Percentage',
    'LY Labor Pct',
    'Transaction Count',
    'Average Ticket',
    'LY Avg Ticket',
    'SPLH',
    'LY SPLH',
    'Location #',
    'Store # (from Location #)',
    'Food Cost $',
    'Waste %',
    'Waste $',
    'Waste - Food/Prep $',
    'Waste - Spoilage/Expired $',
    'Waste - Damaged $',
    'Waste - Shrink/Unknown $',
    'Fuel Gallons',
    'Fuel Sales $',
    'Fuel Margin $',
  ],
  'KPI Targets': [
    'Name',
    'Metric',
    'Target Value',
    'Yellow Threshold',
    'Red Alert',
    'Target Value in $',
    'Yellow Threshold in $',
    'Red Alert in $',
    'Higher is Better',
  ],
  'Store Locations': ['Store Name', 'Store #'],
  // Invoices
  'Invoices': [
    'Status',
    'Total Amount',
    'Store Location',
    'Received Date',
    'Payment Triggered',
  ],
  // Vendors Catalog
  'Vendors Catalog': [
    'Vendor Name',
    'Order Day',
    'Delivery Day',
    'Store Locations',
    'Active',
  ],
};

const ITEM_FIELDS = ['Item Name', 'Category', 'Vendor', 'UPC'];
const INVENTORY_FIELDS = ['On Hand Quantity', 'Manual Order Override'];
const USER_FIELDS = ['Name', 'Role', 'Store Location'];

function jsonResult(statusCode, body) {
  return { statusCode, body };
}

function scrub(value, token) {
  if (!token || typeof token !== 'string') return value;
  if (typeof value === 'string') return value.split(token).join('[redacted]');
  if (Array.isArray(value)) return value.map((entry) => scrub(entry, token));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = scrub(entry, token);
    return out;
  }
  return value;
}

function airtableErrorText(body, token) {
  let message = '';
  if (body && typeof body.error === 'string') message = body.error;
  else if (body && body.error && typeof body.error.message === 'string') message = body.error.message;
  if (!message) return '';
  if (token && message.includes(token)) return '';
  if (/bearer\s+/i.test(message) || /pat[A-Za-z0-9]{10,}/.test(message)) return '';
  if (/https?:\/\//i.test(message)) return '';
  return message.slice(0, 300);
}

function projectRecord(record, fields) {
  const source = record && record.fields && typeof record.fields === 'object' ? record.fields : {};
  const kept = {};
  for (const key of fields) {
    if (Object.prototype.hasOwnProperty.call(source, key)) kept[key] = source[key];
  }
  const projected = { id: record.id, fields: kept };
  if (record.createdTime) projected.createdTime = record.createdTime;
  return projected;
}

function escapeFormulaDouble(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapeFormulaSingle(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function airtableGet({ table, recordId, params, fields, env, fetchImpl }) {
  const actualTable = resolveTable(table, env) || table;
  const token = env && env.AIRTABLE_TOKEN;
  if (!token || typeof token !== 'string') {
    const error = new Error('MISSING_TOKEN');
    error.code = 'MISSING_TOKEN';
    throw error;
  }

  const segments = [getBaseId(env), encodeURIComponent(actualTable)];
  if (recordId) segments.push(encodeURIComponent(recordId));
  const url = new URL(`${API_ROOT}/${segments.join('/')}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  if (fields) {
    for (const field of fields) url.searchParams.append('fields[]', field);
  }

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  const text = await response.text();
  let parsed = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  }
  return { status: response.status, body: parsed };
}

async function listRecords(payload, env, fetchImpl) {
  let table = payload.table;
  if (typeof table === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_TABLE_IDS, table)) {
    table = LEGACY_TABLE_IDS[table];
  }
  const fields = typeof table === 'string' && Object.prototype.hasOwnProperty.call(LIST_TABLES, table) ? LIST_TABLES[table] : null;
  if (!fields) return jsonResult(400, { error: 'Table is not available' });

  const params = {};
  if (payload.offset !== undefined && payload.offset !== null && payload.offset !== '') {
    if (typeof payload.offset !== 'string' || payload.offset.length > 500) {
      return jsonResult(400, { error: 'Invalid offset' });
    }
    params.offset = payload.offset;
  }

  const result = await airtableGet({ table, params, fields, env, fetchImpl });
  if (result.status === 401 || result.status === 403) {
    return jsonResult(result.status, {
      error: 'Authentication error — please check your Airtable token',
    });
  }
  if (result.status !== 200) {
    const detail = airtableErrorText(result.body, env.AIRTABLE_TOKEN);
    const status = result.status >= 500 ? 502 : result.status;
    return jsonResult(status, {
      error: `Airtable fetch failed for "${table}": ${result.status}${detail ? ` ${detail}` : ''}`,
    });
  }

  const records = Array.isArray(result.body.records) ? result.body.records.map((record) => projectRecord(record, fields)) : [];
  const response = { records };
  if (typeof result.body.offset === 'string' && result.body.offset) response.offset = result.body.offset;
  return jsonResult(200, response);
}

async function verifyPin(payload, env, fetchImpl) {
  const pin = payload.pin;
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
    return jsonResult(400, { error: 'PIN must be 4 digits' });
  }

  const found = await airtableGet({
    table: 'Store Users',
    params: {
      filterByFormula: `{PIN}="${pin}"`,
      maxRecords: '1',
    },
    fields: USER_FIELDS,
    env,
    fetchImpl,
  });

  if (found.status === 401 || found.status === 403) {
    return jsonResult(found.status, {
      error: 'Authentication error — please check your Airtable token',
    });
  }
  if (found.status !== 200) {
    return jsonResult(found.status >= 500 ? 502 : found.status, { error: 'Airtable request failed' });
  }

  const records = Array.isArray(found.body.records) ? found.body.records : [];
  if (records.length === 0) return jsonResult(200, { user: null });

  const record = records[0];
  const fields = record.fields || {};
  const links = fields['Store Location'];
  let storeName = null;

  // Same second request the handheld page used to make: cellFormat=string
  // turns the linked Store Location into its display value (the store number).
  // Airtable rejects cellFormat together with fields[], so this call is not
  // field-filtered. Only Store Location is copied out; PIN is never returned.
  if (links && RECORD_ID.test(record.id)) {
    try {
      const named = await airtableGet({
        table: 'Store Users',
        recordId: record.id,
        params: {
          cellFormat: 'string',
          timeZone: 'America/New_York',
          userLocale: 'en-us',
        },
        env,
        fetchImpl,
      });
      if (named.status === 200) {
        storeName = named.body.fields ? (named.body.fields['Store Location'] || null) : null;
      }
    } catch {
      storeName = null;
    }
  }

  return jsonResult(200, {
    user: {
      id: record.id,
      name: fields['Name'] || 'User',
      role: fields['Role'] || '',
      storeId: links ? links[0] : null,
      storeName,
    },
  });
}

async function searchItems(payload, env, fetchImpl) {
  const query = payload.query;
  if (typeof query !== 'string' || query.length === 0 || query.length > 200) {
    return jsonResult(400, { error: 'Invalid query' });
  }

  const escaped = escapeFormulaDouble(query);
  const formula = /^\d+$/.test(query)
    ? `FIND("${escaped}",{UPC})>0`
    : `SEARCH(LOWER("${escaped}"), LOWER({Item Name}))`;

  const result = await airtableGet({
    table: 'Items Master',
    params: { filterByFormula: formula, maxRecords: '10' },
    fields: ITEM_FIELDS,
    env,
    fetchImpl,
  });

  if (result.status === 401 || result.status === 403) {
    return jsonResult(result.status, {
      error: 'Authentication error — please check your Airtable token',
    });
  }
  if (result.status !== 200) {
    return jsonResult(result.status >= 500 ? 502 : result.status, { error: 'Airtable request failed' });
  }

  const records = Array.isArray(result.body.records)
    ? result.body.records.map((record) => projectRecord(record, ITEM_FIELDS))
    : [];
  return jsonResult(200, { records });
}

async function lookupInventory(payload, env, fetchImpl) {
  const itemName = payload.itemName;
  if (typeof itemName !== 'string' || itemName.length === 0 || itemName.length > 500) {
    return jsonResult(400, { error: 'Invalid item' });
  }

  // The old page interpolated storeName directly, so a null name became the
  // letters "null". Keep that so a missing store label does not match everything.
  let storeName = payload.storeName;
  if (storeName === undefined || storeName === null) storeName = 'null';
  if (typeof storeName !== 'string' || storeName.length > 500) {
    return jsonResult(400, { error: 'Invalid store' });
  }

  const formula = `AND(FIND(LOWER('${escapeFormulaSingle(itemName)}'),LOWER(ARRAYJOIN({Item}))),FIND(LOWER('${escapeFormulaSingle(storeName)}'),LOWER(ARRAYJOIN({Store Location}))))`;
  const result = await airtableGet({
    table: 'Store Inventory',
    params: { filterByFormula: formula, maxRecords: '1' },
    fields: INVENTORY_FIELDS,
    env,
    fetchImpl,
  });

  if (result.status === 401 || result.status === 403) {
    return jsonResult(result.status, {
      error: 'Authentication error — please check your Airtable token',
    });
  }
  if (result.status !== 200) {
    return jsonResult(result.status >= 500 ? 502 : result.status, { error: 'Airtable request failed' });
  }

  const records = Array.isArray(result.body.records)
    ? result.body.records.map((record) => projectRecord(record, INVENTORY_FIELDS))
    : [];
  return jsonResult(200, { records });
}

async function dispatch(payload, env, fetchImpl) {
  if (payload.op === 'list') return listRecords(payload, env, fetchImpl);
  if (payload.op === 'pin') return verifyPin(payload, env, fetchImpl);
  if (payload.op === 'items') return searchItems(payload, env, fetchImpl);
  if (payload.op === 'inventory') return lookupInventory(payload, env, fetchImpl);
  return jsonResult(400, { error: 'Unknown operation' });
}

async function handleRequest({ method, body, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  if (method !== 'POST') return jsonResult(405, { error: 'Method not allowed' });

  const raw = body == null ? '' : String(body);
  if (raw.length > MAX_BODY_CHARS) return jsonResult(413, { error: 'Request is too large' });

  let payload;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return jsonResult(400, { error: 'Invalid JSON' });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return jsonResult(400, { error: 'Invalid request' });
  }

  try {
    const result = await dispatch(payload, env, fetchImpl);
    return {
      statusCode: result.statusCode,
      body: scrub(result.body, env && env.AIRTABLE_TOKEN),
    };
  } catch (error) {
    if (error && error.code === 'MISSING_TOKEN') {
      return jsonResult(500, { error: 'Server is missing AIRTABLE_TOKEN' });
    }
    return jsonResult(502, { error: 'Airtable request failed' });
  }
}

function decodeEventBody(event) {
  if (!event || event.body == null) return '';
  if (event.isBase64Encoded) return Buffer.from(event.body, 'base64').toString('utf8');
  return event.body;
}

async function handler(event = {}) {
  const result = await handleRequest({
    method: event.httpMethod,
    body: decodeEventBody(event),
  });
  return {
    statusCode: result.statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(result.body ?? {}),
  };
}

export {
  DEFAULT_BASE_ID as BASE_ID,
  getBaseId,
  resolveTable,
  LIST_TABLES,
  ITEM_FIELDS,
  INVENTORY_FIELDS,
  handleRequest,
  handler,
};
