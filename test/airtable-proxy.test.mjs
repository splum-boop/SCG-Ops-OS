import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fetchAllRecords } from '../src/utils/airtableClient.js';
import {
  handleRequest,
  handler,
  BASE_ID,
  LIST_TABLES,
} from '../netlify/functions/airtable/proxy.js';

const TOKEN = 'patTESTTOKENVALUE1234.abcdefghijklmnopqrstuvwxyz0123456789EXTRA';

function envWithToken() {
  return { AIRTABLE_TOKEN: TOKEN };
}

function jsonResponse(status, body) {
  return {
    status,
    text: async () => JSON.stringify(body),
  };
}

function mockFetch(pages) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    const next = pages.shift();
    if (!next) return jsonResponse(200, { records: [] });
    return next(url, options);
  };
  return { calls, fetchImpl };
}

async function post(payload, { env = envWithToken(), fetchImpl } = {}) {
  return handleRequest({
    method: 'POST',
    body: JSON.stringify(payload),
    env,
    fetchImpl,
  });
}

test('rejects anything other than POST without calling Airtable', async () => {
  let called = false;
  const result = await handleRequest({
    method: 'GET',
    body: JSON.stringify({ op: 'list', table: 'Daily Sales & Labor' }),
    env: envWithToken(),
    fetchImpl: async () => {
      called = true;
      return jsonResponse(200, { records: [] });
    },
  });
  assert.equal(result.statusCode, 405);
  assert.equal(called, false);
});

test('missing AIRTABLE_TOKEN does not call Airtable and does not invent a token', async () => {
  let called = false;
  const result = await handleRequest({
    method: 'POST',
    body: JSON.stringify({ op: 'list', table: 'Daily Sales & Labor' }),
    env: {},
    fetchImpl: async () => {
      called = true;
      return jsonResponse(200, {});
    },
  });
  assert.equal(result.statusCode, 500);
  assert.equal(result.body.error, 'Server is missing AIRTABLE_TOKEN');
  assert.equal(called, false);
  assert.equal(JSON.stringify(result.body).includes('pat'), false);
});

test('list is limited to dashboard tables and this base', async () => {
  const blocked = [
    'Store Users',
    'Items Master',
    'Store Inventory',
    'Clients',
    'tblgStkhVAuWoFT8K',
    'Daily Sales & Labor/../../Clients',
    '',
  ];
  for (const table of blocked) {
    let called = false;
    const result = await post(
      { op: 'list', table, filterByFormula: 'TRUE()', baseId: 'appOTHERBASE123456' },
      {
        fetchImpl: async () => {
          called = true;
          return jsonResponse(200, { records: [] });
        },
      },
    );
    assert.equal(result.statusCode, 400, table);
    assert.equal(called, false, table);
  }
});

test('list fetches one page with an allowlisted field set and returns only those fields', async () => {
  const { calls, fetchImpl } = mockFetch([
    () => jsonResponse(200, {
      records: [{
        id: 'recABCDEFGHIJKLMN',
        createdTime: '2026-01-01T00:00:00.000Z',
        fields: {
          'Gross Sales': 1200,
          'Owner Email': 'secret@example.com',
          'Raw JSON': '{"keep":false}',
          PIN: '1234',
        },
      }],
      offset: 'itrNEXT/recNEXT',
    }),
  ]);

  const result = await post(
    {
      op: 'list',
      table: 'Daily Sales & Labor',
      filterByFormula: 'TRUE()',
      fields: ['PIN'],
      baseId: 'appOTHERBASE123456',
    },
    { fetchImpl },
  );

  assert.equal(result.statusCode, 200);
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, `https://api.airtable.com/v0/${BASE_ID}/Daily%20Sales%20%26%20Labor`);
  assert.equal(url.searchParams.get('filterByFormula'), null);
  assert.equal(url.searchParams.has('baseId'), false);
  const fields = url.searchParams.getAll('fields[]');
  assert.deepEqual(fields, LIST_TABLES['Daily Sales & Labor']);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(result.body.records[0].fields, { 'Gross Sales': 1200 });
  assert.equal(result.body.offset, 'itrNEXT/recNEXT');
  assert.equal(JSON.stringify(result.body).includes(TOKEN), false);
  assert.equal(JSON.stringify(result.body).includes('secret@example.com'), false);
  assert.equal(JSON.stringify(result.body).includes('1234'), false);
});

test('list forwards only a caller-supplied offset', async () => {
  const { calls, fetchImpl } = mockFetch([
    () => jsonResponse(200, { records: [] }),
  ]);
  const result = await post(
    { op: 'list', table: 'KPI Targets', offset: 'itrABC/recDEF' },
    { fetchImpl },
  );
  assert.equal(result.statusCode, 200);
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get('offset'), 'itrABC/recDEF');
  assert.equal(url.searchParams.getAll('fields[]').includes('Target Value in $'), true);
});

test('list maps Airtable auth failures without echoing the token', async () => {
  const result = await post(
    { op: 'list', table: 'Store Locations' },
    {
      fetchImpl: async () => jsonResponse(401, { error: { message: `bad ${TOKEN}` } }),
    },
  );
  assert.equal(result.statusCode, 401);
  assert.match(result.body.error, /Authentication error/);
  assert.equal(JSON.stringify(result.body).includes(TOKEN), false);
});

test('pin accepts only 4 digits and never returns the PIN or other columns', async () => {
  for (const pin of ['123', '12345', '12" OR', 'abcd', '1234{PIN}']) {
    let called = false;
    const result = await post(
      { op: 'pin', pin },
      {
        fetchImpl: async () => {
          called = true;
          return jsonResponse(200, { records: [] });
        },
      },
    );
    assert.equal(result.statusCode, 400, String(pin));
    assert.equal(called, false, String(pin));
  }

  const { calls, fetchImpl } = mockFetch([
    () => jsonResponse(200, {
      records: [{
        id: 'recUSER1234567890',
        fields: {
          Name: 'Ada',
          Role: 'Manager',
          PIN: '2468',
          Active: true,
          'Store Location': ['recSTORE123456789'],
        },
      }],
    }),
    () => jsonResponse(200, {
      fields: { 'Store Location': '14', PIN: '2468', Name: 'Ada' },
    }),
  ]);

  const result = await post({ op: 'pin', pin: '2468' }, { fetchImpl });
  assert.equal(result.statusCode, 200);
  assert.equal(calls.length, 2);
  const lookup = new URL(calls[0].url);
  assert.equal(lookup.pathname, `/v0/${BASE_ID}/Store%20Users`);
  assert.equal(lookup.searchParams.get('filterByFormula'), '{PIN}="2468"');
  assert.equal(lookup.searchParams.get('maxRecords'), '1');
  assert.equal(lookup.searchParams.getAll('fields[]').includes('PIN'), false);
  const named = new URL(calls[1].url);
  assert.equal(named.pathname, `/v0/${BASE_ID}/Store%20Users/recUSER1234567890`);
  assert.equal(named.searchParams.get('cellFormat'), 'string');
  assert.equal(named.searchParams.get('timeZone'), 'America/New_York');
  assert.equal(named.searchParams.get('userLocale'), 'en-us');
  assert.equal(named.searchParams.get('fields[]'), null);
  assert.deepEqual(result.body.user, {
    id: 'recUSER1234567890',
    name: 'Ada',
    role: 'Manager',
    storeId: 'recSTORE123456789',
    storeName: '14',
  });
  assert.equal(JSON.stringify(result.body).includes('2468'), false);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[1].options.method, 'GET');
});

test('pin miss returns user null and a failed name lookup still logs the user in', async () => {
  const miss = await post(
    { op: 'pin', pin: '0000' },
    { fetchImpl: async () => jsonResponse(200, { records: [] }) },
  );
  assert.deepEqual(miss.body, { user: null });

  const { fetchImpl } = mockFetch([
    () => jsonResponse(200, {
      records: [{
        id: 'recUSER1234567890',
        fields: { Name: 'Ada', Role: '', 'Store Location': ['recSTORE123456789'] },
      }],
    }),
    () => jsonResponse(500, { error: { message: 'nope' } }),
  ]);
  const result = await post({ op: 'pin', pin: '1111' }, { fetchImpl });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.user.name, 'Ada');
  assert.equal(result.body.user.storeName, null);
  assert.equal(result.body.user.storeId, 'recSTORE123456789');
});

test('item search builds the same formula shape and drops price fields', async () => {
  const { calls, fetchImpl } = mockFetch([
    () => jsonResponse(200, {
      records: [{
        id: 'recITEM1234567890',
        fields: {
          'Item Name': 'Cups',
          Category: 'Packaging',
          Vendor: ['recVENDOR12345678'],
          UPC: '012345678905',
          'Cost Per Unit': 9.5,
        },
      }],
    }),
  ]);
  const result = await post({ op: 'items', query: '012345678905' }, { fetchImpl });
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, `/v0/${BASE_ID}/Items%20Master`);
  assert.equal(url.searchParams.get('filterByFormula'), 'FIND("012345678905",{UPC})>0');
  assert.equal(url.searchParams.get('maxRecords'), '10');
  assert.deepEqual(result.body.records[0].fields, {
    'Item Name': 'Cups',
    Category: 'Packaging',
    Vendor: ['recVENDOR12345678'],
    UPC: '012345678905',
  });

  const text = mockFetch([() => jsonResponse(200, { records: [] })]);
  await post({ op: 'items', query: 'Half & Half' }, { fetchImpl: text.fetchImpl });
  const textUrl = new URL(text.calls[0].url);
  assert.equal(
    textUrl.searchParams.get('filterByFormula'),
    'SEARCH(LOWER("Half & Half"), LOWER({Item Name}))',
  );
});

test('item search escapes quotes so the formula cannot be closed', async () => {
  const { calls, fetchImpl } = mockFetch([() => jsonResponse(200, { records: [] })]);
  const result = await post({ op: 'items', query: 'say "hello"' }, { fetchImpl });
  assert.equal(result.statusCode, 200);
  const formula = new URL(calls[0].url).searchParams.get('filterByFormula');
  assert.equal(formula, 'SEARCH(LOWER("say \\"hello\\""), LOWER({Item Name}))');
});

test('inventory lookup is fixed to Store Inventory and one record', async () => {
  const { calls, fetchImpl } = mockFetch([
    () => jsonResponse(200, {
      records: [{
        id: 'recINV12345678901',
        fields: {
          'On Hand Quantity': 4,
          'Manual Order Override': 2,
          'Sell Price': 12,
        },
      }],
    }),
  ]);
  const result = await post(
    { op: 'inventory', itemName: "Joe's Cups", storeName: null, table: 'Clients' },
    { fetchImpl },
  );
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, `/v0/${BASE_ID}/Store%20Inventory`);
  assert.equal(url.searchParams.get('maxRecords'), '1');
  assert.equal(
    url.searchParams.get('filterByFormula'),
    `AND(FIND(LOWER('Joe\\'s Cups'),LOWER(ARRAYJOIN({Item}))),FIND(LOWER('null'),LOWER(ARRAYJOIN({Store Location}))))`,
  );
  assert.deepEqual(result.body.records[0].fields, {
    'On Hand Quantity': 4,
    'Manual Order Override': 2,
  });
});

test('unknown operations and writes are rejected', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return jsonResponse(200, {});
  };
  for (const payload of [{ op: 'create' }, { op: 'update' }, { op: 'delete' }, { method: 'POST' }, {}]) {
    const result = await post(payload, { fetchImpl });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(called, false);
});

test('Netlify handler reads a base64 body and never puts the token in the response', async () => {
  const payload = Buffer.from(JSON.stringify({ op: 'list', table: 'Nope' })).toString('base64');
  const previous = process.env.AIRTABLE_TOKEN;
  process.env.AIRTABLE_TOKEN = TOKEN;
  try {
    const result = await handler({
      httpMethod: 'POST',
      isBase64Encoded: true,
      body: payload,
    });
    assert.equal(result.statusCode, 400);
    assert.equal(result.body.includes(TOKEN), false);
    assert.equal(result.headers['Cache-Control'], 'no-store');
  } finally {
    if (previous === undefined) delete process.env.AIRTABLE_TOKEN;
    else process.env.AIRTABLE_TOKEN = previous;
  }
});

test('client pages through the function and stops on the last page', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push(JSON.parse(options.body));
    const body = calls.length === 1
      ? { records: [{ id: 'rec1', fields: {} }], offset: 'page-2' }
      : { records: [{ id: 'rec2', fields: {} }] };
    return {
      ok: true,
      status: 200,
      json: async () => body,
    };
  };
  try {
    const records = await fetchAllRecords('Daily Sales & Labor');
    assert.deepEqual(records.map((record) => record.id), ['rec1', 'rec2']);
    assert.deepEqual(calls[0], { op: 'list', table: 'Daily Sales & Labor' });
    assert.deepEqual(calls[1], { op: 'list', table: 'Daily Sales & Labor', offset: 'page-2' });
  } finally {
    globalThis.fetch = original;
  }
});

test('client source and handheld page do not call Airtable or read a token', () => {
  const files = [
    'index.html',
    'public/handheld.html',
    'src/utils/airtableClient.js',
    'src/hooks/useAirtableData.js',
    'src/hooks/useInvoiceData.js',
    'src/hooks/useVendorData.js',
    'src/App.jsx',
  ];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.equal(text.includes('api.airtable.com'), false, file);
    assert.equal(text.includes('VITE_AIRTABLE'), false, file);
    assert.equal(text.includes('AIRTABLE_TOKEN'), false, file);
    assert.equal(text.includes('get-token'), false, file);
    assert.equal(text.includes(BASE_ID), false, file);
  }
  assert.equal(existsSync('netlify/functions/get-token.js'), false);
  const app = readFileSync('src/App.jsx', 'utf8');
  assert.match(app, /REFRESH_INTERVAL_MS:\s*5 \* 60 \* 1000/);
  for (const hook of ['useAirtableData.js', 'useInvoiceData.js', 'useVendorData.js']) {
    const text = readFileSync(path.join('src/hooks', hook), 'utf8');
    assert.match(text, /CONFIG\.REFRESH_INTERVAL_MS/);
  }
  const example = readFileSync('.env.example', 'utf8');
  assert.match(example, /^AIRTABLE_TOKEN=$/m);
  assert.equal(/^VITE_AIRTABLE_TOKEN=/m.test(example), false);
});

test('client tree has no direct Airtable URL', () => {
  const roots = ['src', 'public'];
  const pending = [...roots];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      if (statSync(full).isDirectory()) {
        pending.push(full);
        continue;
      }
      const text = readFileSync(full, 'utf8');
      assert.equal(text.includes('api.airtable.com'), false, full);
      assert.equal(text.includes('VITE_AIRTABLE'), false, full);
    }
  }
});

test('base id comes from server env AIRTABLE_BASE_ID, with the demo base as fallback', async () => {
  const a = mockFetch([]);
  await post({ op: 'list', table: 'Invoices' }, { env: { AIRTABLE_TOKEN: TOKEN, AIRTABLE_BASE_ID: 'appNEWCLIENT12345' }, fetchImpl: a.fetchImpl });
  assert.equal(new URL(a.calls[0].url).pathname, '/v0/appNEWCLIENT12345/Invoices');

  const b = mockFetch([]);
  await post({ op: 'list', table: 'tblfrLtcI2LLGkdQn' }, { env: { AIRTABLE_TOKEN: TOKEN, AIRTABLE_BASE_ID: 'not-a-base' }, fetchImpl: b.fetchImpl });
  assert.equal(new URL(b.calls[0].url).pathname, '/v0/' + BASE_ID + '/Invoices');

  const c = mockFetch([]);
  await post({ op: 'list', table: 'Vendors Catalog' }, { env: { AIRTABLE_TOKEN: TOKEN, AIRTABLE_TABLE_VENDORS: 'Vendor List' }, fetchImpl: c.fetchImpl });
  assert.equal(new URL(c.calls[0].url).pathname, '/v0/' + BASE_ID + '/Vendor%20List');
});
