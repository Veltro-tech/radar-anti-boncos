'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/lib/store-context';
import {
  calcDailyBep,
  calcDailyFixedCost,
  classifyMenuMatrix,
  type MenuMatrixStat,
  type MenuQuadrant,
} from '@/lib/boncos-engine';
import { buildWhatsappSummary, formatDateId, formatPct, formatRupiah } from '@/lib/format';

function Icon({ d, className = 'h-4 w-4 shrink-0' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

interface ClosingSummaryRow {
  closingDate: string;
  omzet: number;
  labaKotor: number;
  komisi: number;
  waste: number;
  dailyProfitBeforeFixed: number;
  totalUnits: number;
}

const QUADRANT_META: Record<
  MenuQuadrant,
  { title: string; subtitle: string; cardClass: string; badgeClass: string }
> = {
  juara: {
    title: 'Juara',
    subtitle: 'Laku keras & untung tebal — pertahankan kualitas',
    cardClass: 'border-emerald-200 bg-emerald-50/60',
    badgeClass: 'bg-emerald-600 text-white',
  },
  capek_doang: {
    title: 'Capek Doang',
    subtitle: 'Laku keras tapi untung tipis — naikkan harga atau cek porsi',
    cardClass: 'border-amber-200 bg-amber-50/60',
    badgeClass: 'bg-amber-600 text-white',
  },
  harta_karun: {
    title: 'Harta Karun',
    subtitle: 'Untung tebal tapi jarang dipesan — dorong promosi',
    cardClass: 'border-sky-200 bg-sky-50/60',
    badgeClass: 'bg-sky-600 text-white',
  },
  beban: {
    title: 'Beban',
    subtitle: 'Kurang laku & untung tipis — pertimbangkan ganti atau hapus',
    cardClass: 'border-red-200 bg-red-50/60',
    badgeClass: 'bg-red-600 text-white',
  },
};

export default function DashboardPage() {
  const { activeStore, data, loading, dataLoading } = useStore();
  const [toast, setToast] = useState<string | null>(null);

  const dailyFixedCost = useMemo(() => {
    if (!activeStore) return 0;
    return calcDailyFixedCost({
      monthlyRent: activeStore.monthly_rent,
      monthlyUtility: activeStore.monthly_utility,
      monthlySalary: activeStore.monthly_salary,
    });
  }, [activeStore]);

  const last7Closings = useMemo(
    () =>
      [...data.closings]
        .sort((a, b) => b.closing_date.localeCompare(a.closing_date))
        .slice(0, 7)
        .reverse(),
    [data.closings],
  );

  const closingRows = useMemo<ClosingSummaryRow[]>(() => {
    const salesByClosing = new Map<string, typeof data.sales>();
    for (const s of data.sales) {
      const list = salesByClosing.get(s.closing_id) ?? [];
      list.push(s);
      salesByClosing.set(s.closing_id, list);
    }

    return last7Closings.map((cl) => {
      const clSales = salesByClosing.get(cl.id) ?? [];
      if (clSales.length === 0) {
        const fallbackOmzet = cl.cash_in + cl.qris_in + cl.ojol_net_in;
        return {
          closingDate: cl.closing_date,
          omzet: fallbackOmzet,
          labaKotor: fallbackOmzet - cl.purchase_spend,
          komisi: 0,
          waste: cl.waste_amount,
          dailyProfitBeforeFixed: fallbackOmzet - cl.purchase_spend - cl.waste_amount,
          totalUnits: 0,
        };
      }

      let omzet = 0;
      let komisi = 0;
      let labaKotor = 0;
      let totalUnits = 0;

      for (const s of clSales) {
        const unitCommission = s.price_snapshot * (s.commission_pct_snapshot / 100);
        omzet += s.price_snapshot * s.qty_sold;
        komisi += unitCommission * s.qty_sold;
        labaKotor += (s.price_snapshot - unitCommission - s.hpp_snapshot) * s.qty_sold;
        totalUnits += s.qty_sold;
      }

      return {
        closingDate: cl.closing_date,
        omzet,
        labaKotor,
        komisi,
        waste: cl.waste_amount,
        dailyProfitBeforeFixed: labaKotor - cl.waste_amount,
        totalUnits,
      };
    });
  }, [data.sales, last7Closings]);

  const totals = useMemo(() => {
    const days = closingRows.length;
    const omzet = closingRows.reduce((s, r) => s + r.omzet, 0);
    const labaKotor = closingRows.reduce((s, r) => s + r.labaKotor, 0);
    const komisi = closingRows.reduce((s, r) => s + r.komisi, 0);
    const waste = closingRows.reduce((s, r) => s + r.waste, 0);
    const totalFixed = dailyFixedCost * days;
    const labaBersih = labaKotor - totalFixed - waste;
    return { days, omzet, labaKotor, komisi, waste, totalFixed, labaBersih };
  }, [closingRows, dailyFixedCost]);

  // BEP for latest closing day
  const latestClosing = last7Closings[last7Closings.length - 1] ?? null;
  const latestBep = useMemo(() => {
    if (!latestClosing) {
      return {
        result: calcDailyBep({ dailyFixedCost, sales: [] }),
        soldUnits: 0,
      };
    }

    const sales = data.sales
      .filter((s) => s.closing_id === latestClosing.id)
      .map((s) => ({
        qty: s.qty_sold,
        netUnitPrice: s.price_snapshot * (1 - s.commission_pct_snapshot / 100),
        hpp: s.hpp_snapshot,
      }));

    const soldUnits = sales.reduce((sum, s) => sum + s.qty, 0);
    return {
      result: calcDailyBep({ dailyFixedCost, sales }),
      soldUnits,
    };
  }, [dailyFixedCost, data.sales, latestClosing]);

  // 4 Quadrant Menu Matrix
  const menuMatrix = useMemo(() => {
    const closingIds = new Set(last7Closings.map((c) => c.id));
    const menuNames = new Map(data.menus.map((m) => [m.id, m.name]));
    const agg = new Map<string, { qty: number; cmTotal: number }>();

    for (const s of data.sales) {
      if (!closingIds.has(s.closing_id)) continue;
      const unitCm =
        s.price_snapshot * (1 - s.commission_pct_snapshot / 100) - s.hpp_snapshot;
      const prev = agg.get(s.menu_id) ?? { qty: 0, cmTotal: 0 };
      agg.set(s.menu_id, {
        qty: prev.qty + s.qty_sold,
        cmTotal: prev.cmTotal + unitCm * s.qty_sold,
      });
    }

    const menuStats: MenuMatrixStat[] = Array.from(agg.entries()).map(([menuId, val]) => ({
      menuId,
      name: menuNames.get(menuId) ?? 'Menu',
      qtySold: val.qty,
      avgContributionMargin: val.qty > 0 ? val.cmTotal / val.qty : 0,
    }));

    return classifyMenuMatrix({
      closingDaysCount: last7Closings.length,
      menuStats,
    });
  }, [data.menus, data.sales, last7Closings]);

  const spikedIngredients = useMemo(
    () =>
      data.ingredients
        .filter(
          (ing) =>
            ing.prev_price !== null &&
            ing.prev_price > 0 &&
            (ing.current_price - ing.prev_price) / ing.prev_price >= 0.05,
        )
        .map((ing) => ({
          name: ing.name,
          changePct:
            ing.prev_price && ing.prev_price > 0
              ? ((ing.current_price - ing.prev_price) / ing.prev_price) * 100
              : 0,
        })),
    [data.ingredients],
  );

  const dateRangeLabel =
    last7Closings.length > 0
      ? `${formatDateId(last7Closings[0].closing_date)} - ${formatDateId(
          last7Closings[last7Closings.length - 1].closing_date,
        )}`
      : 'Belum ada data closing';

  const bepText = latestBep.result.achievable
    ? `${latestBep.soldUnits} / ${latestBep.result.requiredUnits} unit`
    : 'BEP Tidak Mungkin Tercapai';

  const handleCopyWa = async () => {
    if (!activeStore) return;
    const text = buildWhatsappSummary({
      storeName: activeStore.name,
      businessMode: activeStore.business_mode,
      dateRangeLabel,
      omzet: totals.omzet,
      labaKotor: totals.labaKotor,
      labaBersih: totals.labaBersih,
      waste: totals.waste,
      komisiOjol: totals.komisi,
      bepText,
      spikedIngredients,
    });

    try {
      await navigator.clipboard.writeText(text);
      setToast('Ringkasan berhasil disalin! Siap ditempel ke WhatsApp.');
      window.setTimeout(() => setToast(null), 3500);
    } catch {
      setToast('Gagal menyalin otomatis. Pastikan browser mengizinkan akses clipboard.');
      window.setTimeout(() => setToast(null), 3500);
    }
  };

  // Chart calculations (SVG)
  const chartMaxVal = useMemo(() => {
    const maxBar = Math.max(
      dailyFixedCost,
      ...closingRows.map((r) => Math.max(0, r.dailyProfitBeforeFixed)),
      10000,
    );
    return maxBar * 1.15;
  }, [closingRows, dailyFixedCost]);

  const chartHeight = 160;
  const chartWidth = 340;
  const fixedLineY = chartHeight - (dailyFixedCost / chartMaxVal) * chartHeight;

  if (loading || dataLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
        <span className="ml-2 text-sm text-slate-600">Menyiapkan dasbor laba riil...</span>
      </div>
    );
  }

  if (!activeStore) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">Pilih atau buat toko dulu untuk melihat dasbor.</p>
      </div>
    );
  }

  const bepRatio =
    latestBep.result.achievable &&
    latestBep.result.requiredUnits &&
    latestBep.result.requiredUnits > 0
      ? Math.min(100, (latestBep.soldUnits / latestBep.result.requiredUnits) * 100)
      : 0;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 pb-10">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-slate-900">Dasbor Laba Riil</h1>
          <p className="text-sm text-slate-600">
            {activeStore.name} · {dateRangeLabel}
          </p>
        </div>

        <div className="no-print flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyWa}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <Icon d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9z" />
            <span>Salin ke WA</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Icon d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
            <span>Cetak / Simpan PDF</span>
          </button>
        </div>
      </header>

      {toast && (
        <div className="no-print flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800">
          <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{toast}</span>
        </div>
      )}

      {/* 4 Main KPI Cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              Omzet ({totals.days} hari)
            </span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              Terukur Riil
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {formatRupiah(totals.omzet)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Laba Kotor</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              Terukur Riil
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {formatRupiah(totals.labaKotor)}
          </div>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-sm ${
            totals.labaBersih >= 0
              ? 'border-emerald-200 bg-emerald-50/40'
              : 'border-red-200 bg-red-50/50'
          }`}
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">Laba Bersih Riil</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              Terukur Riil
            </span>
          </div>
          <div
            className={`flex items-center gap-1.5 text-2xl font-bold ${
              totals.labaBersih >= 0 ? 'text-emerald-800' : 'text-red-700'
            }`}
          >
            {totals.labaBersih >= 0 ? (
              <Icon d="M22 7l-8.5 8.5-5-5L2 17M16 7h6v6" className="h-5 w-5 shrink-0" />
            ) : (
              <Icon d="M22 17l-8.5-8.5-5 5L2 7M16 17h6v-6" className="h-5 w-5 shrink-0" />
            )}
            <span>{formatRupiah(totals.labaBersih)}</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-600">
            Sudah dikurangi beban tetap {formatRupiah(totals.totalFixed)} & waste{' '}
            {formatRupiah(totals.waste)}.
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">Deteksi Kebocoran</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              Terukur Riil
            </span>
          </div>
          <div className="text-2xl font-bold text-amber-900">
            {formatRupiah(totals.komisi + totals.waste)}
          </div>
          <p className="mt-1 text-[11px] text-slate-600">
            Komisi ojol: {formatRupiah(totals.komisi)} · Waste: {formatRupiah(totals.waste)}
          </p>
        </div>
      </section>

      {/* BEP Progress Bar */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Target BEP Harian</h2>
            <p className="text-xs text-slate-500">
              Beban tetap harian: <strong>{formatRupiah(dailyFixedCost)}</strong>
              {latestClosing ? ` · Data terakhir: ${formatDateId(latestClosing.closing_date)}` : ''}
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
            Estimasi Simulasi
          </span>
        </div>

        {!latestBep.result.achievable ? (
          <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2 text-sm text-red-800">
              <Icon d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01" className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <div className="font-bold">BEP Tidak Mungkin Tercapai</div>
                <p className="text-xs">
                  Margin kontribusi rata-rata saat ini tidak cukup menutup modal per porsi atau belum ada data unit terjual.
                </p>
              </div>
            </div>
            <Link
              href="/simulator"
              className="no-print inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700"
            >
              <span>Perbaiki di Simulator</span>
              <Icon d="M5 12h14M12 5l7 7-7 7" />
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>
                Terjual {latestBep.soldUnits} dari target {latestBep.result.requiredUnits} unit
              </span>
              <span
                className={
                  bepRatio >= 100 ? 'text-emerald-700' : 'text-amber-700'
                }
              >
                {formatPct(bepRatio)}
              </span>
            </div>
            <div className="h-4 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all ${
                  bepRatio >= 100 ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
                style={{ width: `${bepRatio}%` }}
              />
            </div>
            <p className="text-xs text-slate-500">
              Rata-rata margin kontribusi per unit:{' '}
              <strong>{formatRupiah(latestBep.result.avgContributionMargin)}</strong>
            </p>
          </div>
        )}
      </section>

      {/* 7-day SVG Bar Chart */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Laba Harian vs Beban Tetap (7 Hari Terakhir)
            </h2>
            <p className="text-xs text-slate-500">
              Garis putus-putus = beban tetap harian ({formatRupiah(dailyFixedCost)})
            </p>
          </div>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
            Terukur Riil
          </span>
        </div>

        {closingRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
            Belum ada data tutup kas. Mulai catat hari ini agar grafik tampil.
          </div>
        ) : (
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight + 34}`}
              className="h-auto w-full"
              role="img"
              aria-label="Grafik perbandingan laba harian terhadap beban tetap"
            >
              {/* Baseline */}
              <line
                x1={0}
                y1={chartHeight}
                x2={chartWidth}
                y2={chartHeight}
                stroke="#cbd5e1"
                strokeWidth="1"
              />

              {/* Fixed cost dashed line */}
              <line
                x1={0}
                y1={fixedLineY}
                x2={chartWidth}
                y2={fixedLineY}
                stroke="#ef4444"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />

              {closingRows.map((row, idx) => {
                const slot = chartWidth / closingRows.length;
                const barW = Math.min(34, slot * 0.62);
                const x = idx * slot + (slot - barW) / 2;
                const safeProfit = Math.max(0, row.dailyProfitBeforeFixed);
                const barH = (safeProfit / chartMaxVal) * chartHeight;
                const y = chartHeight - barH;
                const fill =
                  row.dailyProfitBeforeFixed >= dailyFixedCost
                    ? '#059669'
                    : row.dailyProfitBeforeFixed > 0
                      ? '#f59e0b'
                      : '#dc2626';
                const shortDate = row.closingDate.slice(5);

                return (
                  <g key={row.closingDate}>
                    <rect x={x} y={y} width={barW} height={Math.max(4, barH)} rx={5} fill={fill} />
                    <text
                      x={x + barW / 2}
                      y={chartHeight + 16}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#475569"
                    >
                      {shortDate}
                    </text>
                    <text
                      x={x + barW / 2}
                      y={chartHeight + 28}
                      textAnchor="middle"
                      fontSize="8.5"
                      fill="#64748b"
                    >
                      {row.dailyProfitBeforeFixed >= 0
                        ? `${Math.round(row.dailyProfitBeforeFixed / 1000)}k`
                        : `${Math.round(row.dailyProfitBeforeFixed / 1000)}k`}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      {/* 4 Quadrant Menu Matrix */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" className="h-4 w-4 text-slate-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Peta Menu 4 Kuadran (Kasavana-Smith)
            </h2>
          </div>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
            Terukur Riil
          </span>
        </div>

        {menuMatrix.status === 'INSUFFICIENT_DATA' ? (
          <div className="space-y-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Data belum cukup untuk peta 4 kuadran ({last7Closings.length}/3 hari closing).
            </p>
            <p className="text-xs text-slate-600">
              Catat minimal 3 hari tutup kas agar pengelompokan menu Juara, Capek Doang, Harta Karun, dan Beban akurat.
            </p>
            <Link
              href="/tutup-kas"
              className="no-print inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <span>Isi Tutup Kas Sekarang</span>
              <Icon d="M5 12h14M12 5l7 7-7 7" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['juara', 'capek_doang', 'harta_karun', 'beban'] as MenuQuadrant[]).map(
              (quadrant) => {
                const meta = QUADRANT_META[quadrant];
                const items = menuMatrix.items.filter((it) => it.quadrant === quadrant);

                return (
                  <div
                    key={quadrant}
                    className={`space-y-2 rounded-xl border p-3 ${meta.cardClass}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                        >
                          {meta.title} ({items.length})
                        </span>
                        <p className="mt-1 text-[11px] text-slate-600">{meta.subtitle}</p>
                      </div>
                    </div>

                    {items.length === 0 ? (
                      <p className="text-xs italic text-slate-500">Tidak ada menu di kuadran ini.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {items.map((item) => (
                          <li
                            key={item.menuId}
                            className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs"
                          >
                            <span className="font-semibold text-slate-900 break-words">
                              {item.name}
                            </span>
                            <span className="shrink-0 text-slate-600">
                              {item.qtySold}x · {formatRupiah(item.avgContributionMargin)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              },
            )}
          </div>
        )}
      </section>
    </div>
  );
}
