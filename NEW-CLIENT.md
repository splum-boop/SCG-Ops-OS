# New client setup: copy the SCG Ops OS dashboard

Use this when a new client signs up. You duplicate the Airtable base and put a copy of this dashboard on its own Netlify site. You do not edit any code. The dashboard finds tables by **name**, and a duplicated base keeps table and field names. The only thing that has to be set per client is the base ID.

## What is set where

| Setting | Where | Needed per client? |
|---|---|---|
| Airtable token | Netlify env var AIRTABLE_TOKEN (server only) | Yes, a new token scoped to the new base |
| Airtable base | Netlify env var AIRTABLE_BASE_ID | Yes |
| Table names | Read by name. Optional overrides: AIRTABLE_TABLE_DAILY_SALES, AIRTABLE_TABLE_KPI_TARGETS, AIRTABLE_TABLE_STORE_LOCATIONS, AIRTABLE_TABLE_INVOICES, AIRTABLE_TABLE_VENDORS, AIRTABLE_TABLE_STORE_USERS, AIRTABLE_TABLE_ITEMS, AIRTABLE_TABLE_INVENTORY | Only if the client renamed a table |

If AIRTABLE_BASE_ID is not set, the dashboard uses the demo base, so the demo keeps working as it is. None of these variables start with VITE_, so none of them reach the browser.

## Steps

1. **Duplicate the Airtable base.** In Airtable, open the SCG Ops OS base, click the dropdown next to its name, choose Duplicate base. Choose "Duplicate structure only" for a clean start, or "Duplicate structure and records" if you want the sample data as a starting point.
2. **Copy the new base ID.** Open the new base. The ID starts with "app" and is in the URL (airtable.com/appXXXXXXXXXXXXXX/...).
3. **Create a token for the new base.** Go to airtable.com/create/tokens, create a personal access token with the scope data.records:read, and give it access to the new base only.
4. **Create a new Netlify site from this repo.** In Netlify: Add new site, Import an existing project, GitHub, pick splum-boop/SCG-Ops-OS. The build command (npm run build) and publish folder (dist) come from netlify.toml.
5. **Set the environment variables** on the new site (Site configuration, Environment variables):
   - AIRTABLE_TOKEN = the token from step 3
   - AIRTABLE_BASE_ID = the base ID from step 2
   - Only if a table was renamed: the matching AIRTABLE_TABLE_... variable = the new table name (or table ID).
6. **Deploy.** Trigger a deploy (Deploys, Trigger deploy). Open the site and check that sales, labor, waste, fuel (if the client sells fuel), invoices and the vendor schedule show data.
7. **Set the custom domain** (Domain management, Add a domain), for example dashboard-clientname.sidwellconsultinggroup.com, and follow Netlify's DNS instructions.
8. **Update Make.com.** Open each Make scenario that writes to this client's data and change its Airtable module to the new base (and re-select the table). Also update any webhook or email step that links to the dashboard so it uses the new domain.
9. **Update emails.** Any email template that links to the dashboard should use the new client's dashboard address.
10. **Load the client's data.** Either connect their POS or enter daily numbers in Daily Sales & Labor. The daily sample-data script is for the demo only; do not point it at a client base.

## Things to know

- Fuel shows for any location that has Fuel Gallons filled in. Nothing is tied to a specific store name.
- The Invoice Overview uses the locations from the Store Locations table, ordered by Store #.
- Field names must match the dashboard's names (see README.md). Renaming a field breaks the tile that reads it.
