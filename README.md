# SCG Ops OS — Real-Time Operations Dashboard

A Vite + React dashboard that pulls live data from Airtable and displays six KPI cards with color-coded status rings, a period toggle (Daily / WTD / MTD), and a summary bar. The browser talks only to a Netlify function. The Airtable token is not in the page.

---

## Quick Start

### 1 — Set the server-only Airtable token

Create a personal access token at [airtable.com/create/tokens](https://airtable.com/create/tokens) with **`data.records:read`** on base `appTxjUklSxnapgJr` only.

**Local:** copy `.env.example` to `.env` and set `AIRTABLE_TOKEN`. Do not use a `VITE_` prefix. Vite would copy a `VITE_` variable into the public JavaScript bundle.

**Netlify:** Site configuration → Environment variables → set `AIRTABLE_TOKEN` to that token, then redeploy. After the new deploy works, delete the old `VITE_AIRTABLE_TOKEN` variable and revoke the old token in Airtable. That old token was shipped in the public bundle and returned by `/.netlify/functions/get-token`.

---

### 2 — Airtable table setup

#### Table 1: `Daily Sales & Labor`

One row per day. Expected column names (edit `FIELDS` in `src/App.jsx` if yours differ):

| Column name        | Type               | Notes                             |
|--------------------|--------------------|-----------------------------------|
| `Date`             | Date               | YYYY-MM-DD                        |
| `Gross Sales`      | Currency / Number  | Daily revenue                     |
| `Labor Cost`       | Currency / Number  | Total labor dollars               |
| `Labor Hours`      | Number             | Total scheduled hours             |
| `Labor %`          | Number             | e.g. `24.5` = 24.5%               |
| `Food Cost %`      | Number             | e.g. `25.0` = 25.0%               |
| `Waste %`          | Number             | e.g. `1.8` = 1.8%                 |
| `SPLH`             | Number             | Sales per labor hour               |
| `Avg Check`        | Number             | Average ticket value              |
| `Transaction Count`| Number (Integer)   | Guest count / ticket count        |

> If `Labor %`, `SPLH`, or `Avg Check` are blank, the dashboard computes them from raw totals.

---

#### Table 2: `KPI Targets`

One row per KPI metric. Expected column names:

| Column name        | Type      | Notes                                                  |
|--------------------|-----------|--------------------------------------------------------|
| `Name`             | Text      | Must exactly match values below ↓                     |
| `Target`           | Number    | The performance goal                                   |
| `Yellow Threshold` | Number    | Boundary between yellow and red                        |
| `Higher is Better` | Checkbox  | ✅ for Sales, SPLH, Avg Check · unchecked for % costs  |

**Required `Name` values** (case-sensitive):

| Name          | Target example | Yellow Threshold example | Higher is Better |
|---------------|---------------|--------------------------|-----------------|
| `Sales`       | `3000`        | `2850` (95% of budget)   | ✅              |
| `Labor %`     | `25`          | `30`                     | ☐               |
| `Food Cost %` | `26`          | `30`                     | ☐               |
| `Waste %`     | `2`           | `5`                      | ☐               |
| `SPLH`        | `65`          | `60`                     | ✅              |
| `Avg Check`   | `13`          | `11.50`                  | ✅              |

**Color logic:**
- **Higher is Better:** Green ≥ Target · Yellow ≥ Yellow Threshold · Red < Yellow Threshold  
- **Lower is Better:** Green ≤ Target · Yellow ≤ Yellow Threshold · Red > Yellow Threshold

---

### 3 — Update the header (optional)

In the `CONFIG` block:

```js
BUSINESS_NAME: 'SCG',        // Left side of header
LOCATION_NAME: 'Main Location', // Center of header
```

---

### 4 — Deploy

Netlify builds with `npm run build` and publishes `dist`. Functions live in `netlify/functions`. The site reads Airtable only through `/.netlify/functions/airtable`, which allows this base and the tables the dashboard and handheld page use. Returned columns are limited to the ones those screens read; a new displayed column has to be added in `netlify/functions/airtable/proxy.cjs`. `/.netlify/functions/get-token` has been removed.

---

## Period Logic

| Period | Data range                          | Aggregation                                      |
|--------|-------------------------------------|--------------------------------------------------|
| Daily  | Most recent date with data          | Single day's values                              |
| WTD    | Monday of current week → today      | Sales & Labor Cost **summed** · rates **averaged** |
| MTD    | 1st of current month → today        | Sales & Labor Cost **summed** · rates **averaged** |

---

## Auto-Refresh

Data refreshes automatically every **5 minutes**. Click the ↻ button in the header to refresh manually.

---

## Customising Field Names

All Airtable column names are defined as constants in `src/App.jsx`:

```js
const F = {
  date:         'Date',
  grossSales:   'Gross Sales',
  // ...
};

const TF = {
  name:            'Name',
  target:          'Target',
  yellowThreshold: 'Yellow Threshold',
  higherIsBetter:  'Higher is Better',
};
```

Change these strings to match your actual Airtable column names.
