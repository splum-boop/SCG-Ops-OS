import React, { useMemo } from 'react';
import { FIELDS } from '../App.jsx';
import { getPeriodRows } from '../utils/calculations.js';

const FUEL_BLUE = '#38bdf8';
const INSTORE_PURPLE = '#6366f1';

function num(v) {
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
}

function money(v) {
  return v == null || !isFinite(v) ? '—' : '$' + Math.round(v).toLocaleString();
}

function gallons(v) {
  return v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString();
}

function cpg(v) {
  return v == null || !isFinite(v) ? '—' : v.toFixed(1) + '¢';
}

function shortDate(iso) {
  const [, m, d] = String(iso).split('-');
  return parseInt(m, 10) + '/' + parseInt(d, 10);
}

/** Sum fuel + in-store sales over rows that carry fuel data. */
function sumFuel(rows) {
  const fuelRows = rows.filter(r => num(r.fields?.[FIELDS.fuelGallons]) !== null);
  if (fuelRows.length === 0) return null;
  const sum = key => fuelRows.reduce((a, r) => a + (num(r.fields?.[key]) || 0), 0);
  const gal = sum(FIELDS.fuelGallons);
  const sales = sum(FIELDS.fuelSales);
  const margin = sum(FIELDS.fuelMargin);
  return {
    gallons: gal,
    fuelSales: sales,
    margin,
    cpg: gal > 0 ? (margin / gal) * 100 : null,
    price: gal > 0 ? sales / gal : null,
    inStore: sum(FIELDS.grossSales),
  };
}

/** Gallons per date, newest 14 dates ending at endDate. */
function buildTrend(records, endDate, days = 14) {
  const byDate = {};
  for (const r of records) {
    const d = r.fields?.[FIELDS.date];
    const g = num(r.fields?.[FIELDS.fuelGallons]);
    if (!d || g === null || (endDate && d > endDate)) continue;
    const b = byDate[d] || (byDate[d] = { gallons: 0, sales: 0 });
    b.gallons += g;
    b.sales += num(r.fields?.[FIELDS.fuelSales]) || 0;
  }
  return Object.keys(byDate).sort().slice(-days).map(d => ({ date: d, ...byDate[d] }));
}

function Trend({ points }) {
  if (points.length < 2) {
    return <div style={{ color: 'var(--text-dim)', fontSize: '12px' }}>Not enough days of fuel data yet.</div>;
  }
  const W = 900, H = 170, padL = 40, padB = 22, padT = 8;
  const max = Math.max(...points.map(p => p.gallons)) * 1.15;
  const bw = (W - padL) / points.length;
  const y = v => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, 1000, 2000, 3000, 4000, 5000, 6000].filter(t => t <= max);
  return (
    <svg viewBox={'0 0 ' + W + ' ' + H} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Fuel gallons, last 14 days">
      {ticks.map(t => (
        <g key={t}>
          <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth="1" />
          <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="var(--text-dim)">{t >= 1000 ? (t / 1000) + 'k' : t}</text>
        </g>
      ))}
      {points.map((p, i) => {
        const x = padL + i * bw + bw * 0.18;
        return (
          <g key={p.date}>
            <rect x={x} y={y(p.gallons)} width={bw * 0.64} height={Math.max(1, y(0) - y(p.gallons))} rx="2" fill={FUEL_BLUE} opacity="0.9">
              <title>{shortDate(p.date) + ': ' + gallons(p.gallons) + ' gal (' + money(p.sales) + ')'}</title>
            </rect>
            {(i % 2 === points.length % 2 || points.length < 8) && (
              <text x={x + bw * 0.32} y={H - 6} textAnchor="middle" fontSize="9" fill="var(--text-dim)">{shortDate(p.date)}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function SplitBar({ inStore, fuel }) {
  const total = (inStore || 0) + (fuel || 0);
  const fuelShare = total > 0 ? (fuel / total) * 100 : 0;
  return (
    <div>
      <div style={{ display: 'flex', height: '10px', borderRadius: '5px', overflow: 'hidden', backgroundColor: 'var(--border)', marginTop: '10px' }}>
        <div style={{ width: (100 - fuelShare) + '%', backgroundColor: INSTORE_PURPLE }} />
        <div style={{ width: fuelShare + '%', backgroundColor: FUEL_BLUE }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>
        <span>In-store {total > 0 ? Math.round(100 - fuelShare) + '%' : ''}</span>
        <span>Fuel {total > 0 ? Math.round(fuelShare) + '%' : ''}</span>
      </div>
    </div>
  );
}

/**
 * Fuel panel (c-store / travel center): gallons, fuel sales, margin and cents per gallon for the selected
 * period, fuel vs in-store sales side by side, and a 14-day gallons trend.
 * fuelRecords = Daily Sales & Labor rows of the fuel location(s) only. Renders nothing if they have no fuel.
 */
export default function FuelPanel({ fuelRecords, period, resolvedDate, loading, title }) {
  const rows = useMemo(() => getPeriodRows(fuelRecords || [], period, resolvedDate), [fuelRecords, period, resolvedDate]);
  const f = useMemo(() => sumFuel(rows), [rows]);
  const trend = useMemo(() => buildTrend(fuelRecords || [], resolvedDate), [fuelRecords, resolvedDate]);

  if (!loading && !f) return null;

  const card = {
    backgroundColor: 'var(--bg-card)', borderRadius: '10px', border: '1px solid var(--border)', padding: '18px 20px',
  };
  const label = {
    fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '1px', color: 'var(--text-dim)',
  };
  const big = { fontSize: '30px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' };
  const mid = { fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '4px' };

  return (
    <div style={{ marginTop: '28px' }} data-testid="fuel-panel">
      <h2 style={{
        fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase',
        letterSpacing: '1px', marginBottom: '14px',
      }}>
        {title || 'Fuel'}
      </h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
        {/* Gallons + margin */}
        <div style={card}>
          <div style={label}>Fuel Gallons</div>
          <div style={big}>{loading ? '…' : gallons(f?.gallons)}</div>
          <div style={{ display: 'flex', gap: '24px', marginTop: '14px' }}>
            <div>
              <div style={label}>Margin $</div>
              <div style={mid}>{money(f?.margin)}</div>
            </div>
            <div>
              <div style={label}>Margin ¢/gal</div>
              <div style={mid}>{cpg(f?.cpg)}</div>
            </div>
          </div>
        </div>

        {/* Fuel vs in-store sales */}
        <div style={card}>
          <div style={{ display: 'flex', gap: '24px' }}>
            <div style={{ flex: 1 }}>
              <div style={label}>Fuel Sales $</div>
              <div style={big}>{loading ? '…' : money(f?.fuelSales)}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>
                {f?.price != null ? '$' + f.price.toFixed(2) + '/gal avg' : ''}
              </div>
            </div>
            <div style={{ width: '1px', backgroundColor: 'var(--border)' }} />
            <div style={{ flex: 1 }}>
              <div style={label}>In-Store Sales $</div>
              <div style={big}>{loading ? '…' : money(f?.inStore)}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '4px' }}>excl. fuel</div>
            </div>
          </div>
          <SplitBar inStore={f?.inStore} fuel={f?.fuelSales} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-secondary)', marginTop: '8px' }}>
            <span>Total sales (fuel + in-store)</span>
            <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{money((f?.fuelSales || 0) + (f?.inStore || 0))}</span>
          </div>
        </div>

        {/* Trend */}
        <div style={{ ...card, gridColumn: '1 / -1', minWidth: 0 }}>
          <div style={label}>Fuel gallons, last 14 days</div>
          <div style={{ marginTop: '8px' }}>
            <Trend points={trend} />
          </div>
        </div>
      </div>
    </div>
  );
}
