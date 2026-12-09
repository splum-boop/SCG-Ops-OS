import React, { useMemo } from 'react';
import { FIELDS, KPI } from '../App.jsx';
import { getKpiColor } from '../utils/calculations.js';

const COLOR_HEX = { green: '#22c55e', yellow: '#eab308', red: '#ef4444', gray: '#374151' };

const CATEGORIES = [
  { key: 'wasteFood',   label: 'Food / prep',       color: '#6366f1' },
  { key: 'wasteSpoil',  label: 'Spoilage / expired', color: '#eab308' },
  { key: 'wasteDamage', label: 'Damaged',            color: '#38bdf8' },
  { key: 'wasteShrink', label: 'Shrink / unknown',   color: '#ef4444' },
];

function num(v) {
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
}

function money(v) {
  return v == null || !isFinite(v) ? '—' : '$' + Math.round(v).toLocaleString();
}

function pct(v) {
  return v == null || !isFinite(v) ? '—' : v.toFixed(1) + '%';
}

function shortDate(iso) {
  const [, m, d] = String(iso).split('-');
  return parseInt(m, 10) + '/' + parseInt(d, 10);
}

/** Waste % of sales per date (all rows passed in, summed across stores), newest 14 dates ending at endDate. */
function buildTrend(records, endDate, days = 14) {
  const byDate = {};
  for (const r of records) {
    const d = r.fields?.[FIELDS.date];
    const w = num(r.fields?.[FIELDS.wasteDollar]);
    const s = num(r.fields?.[FIELDS.grossSales]);
    if (!d || w === null || !s || (endDate && d > endDate)) continue;
    const b = byDate[d] || (byDate[d] = { waste: 0, sales: 0 });
    b.waste += w;
    b.sales += s;
  }
  return Object.keys(byDate).sort().slice(-days).map(d => ({
    date: d, waste: byDate[d].waste, pct: (byDate[d].waste / byDate[d].sales) * 100,
  }));
}

function Trend({ points, target }) {
  if (points.length < 2) {
    return <div style={{ color: 'var(--text-dim)', fontSize: '12px' }}>Not enough days of waste data yet.</div>;
  }
  const W = 900, H = 170, padL = 30, padB = 22, padT = 8;
  const max = Math.max(6, ...points.map(p => p.pct), target || 0) * 1.1;
  const bw = (W - padL) / points.length;
  const y = v => padT + (H - padT - padB) * (1 - v / max);
  return (
    <svg viewBox={'0 0 ' + W + ' ' + H} style={{ width: '100%', height: 'auto', }} role="img" aria-label="Waste percent of sales, last 14 days">
      {[0, 2, 4, 6].filter(t => t <= max).map(t => (
        <g key={t}>
          <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth="1" />
          <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="var(--text-dim)">{t}%</text>
        </g>
      ))}
      {points.map((p, i) => {
        const color = COLOR_HEX[p.color] || COLOR_HEX.gray;
        const x = padL + i * bw + bw * 0.18;
        return (
          <g key={p.date}>
            <rect x={x} y={y(p.pct)} width={bw * 0.64} height={Math.max(1, y(0) - y(p.pct))} rx="2" fill={color} opacity="0.9">
              <title>{shortDate(p.date) + ': ' + p.pct.toFixed(1) + '% (' + money(p.waste) + ')'}</title>
            </rect>
            {(i % 2 === points.length % 2 || points.length < 8) && (
              <text x={x + bw * 0.32} y={H - 6} textAnchor="middle" fontSize="9" fill="var(--text-dim)">{shortDate(p.date)}</text>
            )}
          </g>
        );
      })}
      {target != null && (
        <g>
          <line x1={padL} x2={W} y1={y(target)} y2={y(target)} stroke="#22c55e" strokeWidth="1" strokeDasharray="4 3" />
          <text x={W} y={y(target) - 3} textAnchor="end" fontSize="9" fill="#22c55e">target {target}%</text>
        </g>
      )}
    </svg>
  );
}

/**
 * Waste panel: waste $ and % of sales for the selected period, a category split, and a 14-day trend.
 * records = Daily Sales & Labor rows for the current location scope (one location or all of them).
 */
export default function WastePanel({ metrics, records, resolvedDate, targetsMap, loading, title }) {
  const t = targetsMap?.[KPI.WASTE];
  const color = metrics && t
    ? getKpiColor(metrics.wastePct, t.target, t.yellowThreshold, t.redThreshold, false)
    : 'gray';

  const trend = useMemo(() => {
    return buildTrend(records || [], resolvedDate).map(p => ({
      ...p,
      color: t ? getKpiColor(p.pct, t.target, t.yellowThreshold, t.redThreshold, false) : 'gray',
    }));
  }, [records, resolvedDate, t]);

  const hasWaste = metrics && metrics.wasteDollar != null;
  const catTotal = hasWaste
    ? CATEGORIES.reduce((a, c) => a + (metrics[c.key] || 0), 0)
    : 0;

  const card = {
    backgroundColor: 'var(--bg-card)', borderRadius: '10px', border: '1px solid var(--border)', padding: '18px 20px',
  };
  const label = {
    fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '1px', color: 'var(--text-dim)',
  };

  return (
    <div style={{ marginTop: '28px' }} data-testid="waste-panel">
      <h2 style={{
        fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase',
        letterSpacing: '1px', marginBottom: '14px',
      }}>
        {title || 'Waste'}
      </h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
        {/* Totals */}
        <div style={card}>
          <div style={label}>Waste $</div>
          {loading ? <div className="skeleton" style={{ width: '90px', height: '34px', marginTop: '6px' }} /> : (
            <div style={{ fontSize: '30px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
              {hasWaste ? money(metrics.wasteDollar) : '—'}
            </div>
          )}
          <div style={{ ...label, marginTop: '14px' }}>% of sales</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: COLOR_HEX[color] }} />
            <span style={{ fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {pct(metrics?.wastePct)}
            </span>
            {t && t.target != null && (
              <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>target {t.target.toFixed(1)}%</span>
            )}
          </div>
        </div>

        {/* Categories */}
        <div style={card}>
          <div style={label}>Where it goes</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
            {CATEGORIES.map(c => {
              const v = hasWaste ? metrics[c.key] || 0 : null;
              const share = catTotal > 0 && v != null ? (v / catTotal) * 100 : 0;
              return (
                <div key={c.key}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{c.label}</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                      {v == null ? '—' : money(v)} <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}>{v == null ? '' : Math.round(share) + '%'}</span>
                    </span>
                  </div>
                  <div style={{ height: '6px', borderRadius: '3px', backgroundColor: 'var(--border)' }}>
                    <div style={{ width: share + '%', height: '100%', borderRadius: '3px', backgroundColor: c.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Trend */}
        <div style={{ ...card, gridColumn: '1 / -1', minWidth: 0 }}>
          <div style={label}>Waste % of sales, last 14 days</div>
          <div style={{ marginTop: '8px' }}>
            <Trend points={trend} target={t?.target ?? null} />
          </div>
        </div>
      </div>
    </div>
  );
}
