'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/lib/store-context';
import {
  calcBundleMenuHpp,
  calcEffectiveUnitCost,
  calcSingleMenuHpp,
  effectiveCommissionRate,
} from '@/lib/boncos-engine';
import { formatDateId, formatPct, formatRupiah, todayIso, yesterdayIso } from '@/lib/format';

interface OcrParsedItem {
  raw_name: string;
  detected_price: number;
  matched_ingredient_id: string | null;
  confidence_score: number;
  price_change_pct: number;
}

interface EditableOcrItem extends OcrParsedItem {
  selected: boolean;
}

function Icon({ d, className = 'h-4 w-4 shrink-0' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const MAX_OCR_BYTES = 300 * 1024;

function parseNumber(val: string): number {
  const cleaned = val.replace(/[^0-9]/g, '');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

async function compressImageForOcr(file: File): Promise<Blob> {
  const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('File gambar tidak dapat dibuka.'));
    };
    img.src = url;
  });

  const maxWidth = 1024;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung kompresi gambar.');
  ctx.drawImage(bitmap, 0, 0, width, height);

  const qualities = [0.75, 0.65, 0.55, 0.45, 0.35, 0.25];
  let lastBlob: Blob | null = null;

  for (const quality of qualities) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    );
    if (!blob) continue;
    lastBlob = blob;
    if (blob.size <= MAX_OCR_BYTES) {
      return blob;
    }
  }

  if (!lastBlob) throw new Error('Gagal mengompres gambar struk.');
  return lastBlob;
}

export default function TutupKasPage() {
  const { activeStore, data, loading, dataLoading, refreshData } = useStore();
  const supabase = useMemo(() => createClient(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const today = useMemo(() => todayIso(), []);
  const yesterday = useMemo(() => yesterdayIso(), []);

  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [cashIn, setCashIn] = useState<string>('0');
  const [qrisIn, setQrisIn] = useState<string>('0');
  const [ojolNetIn, setOjolNetIn] = useState<string>('0');
  const [purchaseSpend, setPurchaseSpend] = useState<string>('0');
  const [wasteAmount, setWasteAmount] = useState<string>('0');
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});
  const [estimatedMap, setEstimatedMap] = useState<Record<string, boolean>>({});

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // OCR state
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrItems, setOcrItems] = useState<EditableOcrItem[]>([]);
  const [ocrQuota, setOcrQuota] = useState<number | null>(null);
  const [ocrApplying, setOcrApplying] = useState(false);
  const [ocrAppliedCount, setOcrAppliedCount] = useState<number | null>(null);

  const isLateEntry = selectedDate === yesterday;

  const existingClosing = useMemo(
    () => data.closings.find((c) => c.closing_date === selectedDate) ?? null,
    [data.closings, selectedDate],
  );

  // Build active menu x channel rows from menu_channel_prices
  const activeMenuChannelRows = useMemo(() => {
    const activeMenus = new Map(data.menus.filter((m) => m.is_active).map((m) => [m.id, m]));
    const activeChannels = new Map(
      data.channels.filter((c) => c.is_active).map((c) => [c.id, c]),
    );

    return data.channelPrices
      .map((cp) => {
        const menu = activeMenus.get(cp.menu_id);
        const channel = activeChannels.get(cp.channel_id);
        if (!menu || !channel) return null;
        return {
          key: `${cp.menu_id}:${cp.channel_id}`,
          menu,
          channel,
          sellingPrice: cp.selling_price,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        const menuCmp = a.menu.name.localeCompare(b.menu.name, 'id');
        if (menuCmp !== 0) return menuCmp;
        return a.channel.name.localeCompare(b.channel.name, 'id');
      });
  }, [data.channelPrices, data.channels, data.menus]);

  // Map current HPP per menu
  const currentMenuHppMap = useMemo(() => {
    const ingUnitCost = new Map<string, number>();
    for (const ing of data.ingredients) {
      try {
        ingUnitCost.set(
          ing.id,
          calcEffectiveUnitCost({
            currentPrice: ing.current_price,
            conversionFactor: ing.conversion_factor,
            shrinkagePct: ing.shrinkage_pct,
          }),
        );
      } catch {
        ingUnitCost.set(ing.id, 0);
      }
    }

    const singleHpp = new Map<string, number>();
    for (const menu of data.menus) {
      if (menu.item_type !== 'single') continue;
      const items = data.recipeItems
        .filter((r) => r.menu_id === menu.id)
        .map((r) => ({
          qtyUsed: r.qty_used,
          effectiveUnitCost: ingUnitCost.get(r.ingredient_id) ?? 0,
        }));
      singleHpp.set(menu.id, calcSingleMenuHpp(items, menu.hidden_cost));
    }

    const allHpp = new Map<string, number>(singleHpp);
    for (const menu of data.menus) {
      if (menu.item_type !== 'bundle') continue;
      const children = data.bundleItems
        .filter((b) => b.bundle_menu_id === menu.id)
        .map((b) => ({
          childType: 'single' as const,
          qty: b.qty,
          childHpp: singleHpp.get(b.child_menu_id) ?? 0,
        }));
      allHpp.set(menu.id, calcBundleMenuHpp(children, menu.hidden_cost));
    }

    return allHpp;
  }, [data.bundleItems, data.ingredients, data.menus, data.recipeItems]);

  // Populate form when date or closing data changes
  useEffect(() => {
    setSaveMessage(null);
    setSaveError(null);

    if (existingClosing) {
      setCashIn(String(Math.round(existingClosing.cash_in)));
      setQrisIn(String(Math.round(existingClosing.qris_in)));
      setOjolNetIn(String(Math.round(existingClosing.ojol_net_in)));
      setPurchaseSpend(String(Math.round(existingClosing.purchase_spend)));
      setWasteAmount(String(Math.round(existingClosing.waste_amount)));

      const nextQty: Record<string, string> = {};
      const nextEst: Record<string, boolean> = {};
      for (const sale of data.sales) {
        if (sale.closing_id !== existingClosing.id) continue;
        const key = `${sale.menu_id}:${sale.channel_id}`;
        nextQty[key] = String(sale.qty_sold);
        nextEst[key] = sale.is_estimated;
      }
      setQtyMap(nextQty);
      setEstimatedMap(nextEst);
    } else {
      setCashIn('0');
      setQrisIn('0');
      setOjolNetIn('0');
      setPurchaseSpend('0');
      setWasteAmount('0');
      setQtyMap({});
      setEstimatedMap({});
    }
  }, [existingClosing, data.sales, selectedDate]);

  const previousClosingWithSales = useMemo(() => {
    const candidates = data.closings
      .filter((c) => c.closing_date !== selectedDate)
      .sort((a, b) => b.closing_date.localeCompare(a.closing_date));
    for (const closing of candidates) {
      if (data.sales.some((s) => s.closing_id === closing.id && s.qty_sold > 0)) {
        return closing;
      }
    }
    return null;
  }, [data.closings, data.sales, selectedDate]);

  const handleCopyPrevious = () => {
    if (!previousClosingWithSales) {
      setSaveError('Belum ada data closing sebelumnya untuk disalin.');
      return;
    }

    const nextQty: Record<string, string> = { ...qtyMap };
    const nextEst: Record<string, boolean> = { ...estimatedMap };
    let copiedCount = 0;

    for (const sale of data.sales) {
      if (sale.closing_id !== previousClosingWithSales.id || sale.qty_sold <= 0) continue;
      const key = `${sale.menu_id}:${sale.channel_id}`;
      nextQty[key] = String(sale.qty_sold);
      nextEst[key] = true;
      copiedCount += 1;
    }

    setQtyMap(nextQty);
    setEstimatedMap(nextEst);
    setSaveError(null);
    setSaveMessage(
      `Estimasi cepat disalin dari ${formatDateId(previousClosingWithSales.closing_date)} (${copiedCount} item). Silakan cek & sesuaikan bila perlu.`,
    );
  };

  const handleQtyChange = (key: string, value: string) => {
    const clean = value.replace(/[^0-9]/g, '');
    setQtyMap((prev) => ({ ...prev, [key]: clean }));
    setEstimatedMap((prev) => ({ ...prev, [key]: false }));
  };

  const totalCashIn =
    parseNumber(cashIn) + parseNumber(qrisIn) + parseNumber(ojolNetIn);
  const totalCashOut = parseNumber(purchaseSpend) + parseNumber(wasteAmount);
  const totalUnitsInput = activeMenuChannelRows.reduce(
    (sum, row) => sum + parseNumber(qtyMap[row.key] ?? '0'),
    0,
  );

  const handleSaveClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;

    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);

    try {
      const status = existingClosing ? 'revised' : 'closed';
      const { data: upserted, error: upsertErr } = await supabase
        .from('daily_closings')
        .upsert(
          {
            store_id: activeStore.id,
            closing_date: selectedDate,
            cash_in: parseNumber(cashIn),
            qris_in: parseNumber(qrisIn),
            ojol_net_in: parseNumber(ojolNetIn),
            purchase_spend: parseNumber(purchaseSpend),
            waste_amount: parseNumber(wasteAmount),
            is_late_entry: isLateEntry,
            status,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'store_id,closing_date' },
        )
        .select('id')
        .single();

      if (upsertErr || !upserted) {
        throw new Error(upsertErr?.message ?? 'Gagal menyimpan rekap harian.');
      }

      const closingId = upserted.id;

      // Replace sales snapshot rows for this closing
      const { error: delErr } = await supabase
        .from('menu_sales_daily')
        .delete()
        .eq('closing_id', closingId);

      if (delErr) {
        throw new Error(delErr.message);
      }

      const salesPayload = activeMenuChannelRows
        .map((row) => {
          const qty = parseNumber(qtyMap[row.key] ?? '0');
          if (qty <= 0) return null;
          const effRatePct =
            effectiveCommissionRate(
              row.channel.commission_pct,
              row.channel.tax_on_commission_pct,
            ) * 100;
          return {
            closing_id: closingId,
            menu_id: row.menu.id,
            channel_id: row.channel.id,
            qty_sold: qty,
            hpp_snapshot: Math.round(currentMenuHppMap.get(row.menu.id) ?? 0),
            price_snapshot: Math.round(row.sellingPrice),
            commission_pct_snapshot: Math.round(effRatePct * 100) / 100,
            is_estimated: Boolean(estimatedMap[row.key]),
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null);

      if (salesPayload.length > 0) {
        const { error: insErr } = await supabase
          .from('menu_sales_daily')
          .insert(salesPayload);
        if (insErr) {
          throw new Error(insErr.message);
        }
      }

      await refreshData();
      setSaveMessage(
        existingClosing
          ? `Rekap ${formatDateId(selectedDate)} berhasil diperbarui (status: revisi).`
          : `Tutup kas ${formatDateId(selectedDate)} tersimpan! Harga pokok & harga jual hari ini sudah dikunci.`,
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan tutup kas.');
    } finally {
      setSaving(false);
    }
  };

  const handleOcrFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeStore) return;

    setOcrLoading(true);
    setOcrError(null);
    setOcrAppliedCount(null);
    setOcrItems([]);

    try {
      const compressed = await compressImageForOcr(file);
      const formData = new FormData();
      formData.append('image', compressed, 'struk.jpg');
      formData.append('store_id', activeStore.id);

      const res = await fetch('/api/ocr-receipt', {
        method: 'POST',
        body: formData,
      });

      const body = (await res.json().catch(() => null)) as {
        items?: OcrParsedItem[];
        remaining_daily_quota?: number;
        error?: string;
      } | null;

      if (!res.ok) {
        if (res.status === 429) {
          throw new Error('Kuota scan struk harian sudah penuh. Tenang, data kas Anda aman.');
        }
        throw new Error(
          body?.error ?? 'Pembaca struk sedang sibuk. Anda bisa lanjut input manual.',
        );
      }

      const items = Array.isArray(body?.items) ? body.items : [];
      if (items.length === 0) {
        setOcrError(
          'Tidak ada item yang terbaca jelas dari foto nota. Coba foto ulang yang lebih terang atau lanjut input manual.',
        );
        return;
      }

      setOcrQuota(
        typeof body?.remaining_daily_quota === 'number'
          ? body.remaining_daily_quota
          : null,
      );
      setOcrItems(
        items.map((item) => ({
          ...item,
          selected: Boolean(item.matched_ingredient_id && item.detected_price > 0),
        })),
      );
    } catch (err) {
      setOcrError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca struk belanja. Silakan lanjut input manual.',
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const handleConfirmOcrPrices = async () => {
    const targets = ocrItems.filter(
      (item) => item.selected && item.matched_ingredient_id && item.detected_price > 0,
    );
    if (targets.length === 0) {
      setOcrError('Pilih minimal 1 item yang cocok dengan bahan toko Anda.');
      return;
    }

    setOcrApplying(true);
    setOcrError(null);
    let updated = 0;

    try {
      const ingById = new Map(data.ingredients.map((i) => [i.id, i]));
      for (const item of targets) {
        const ingId = item.matched_ingredient_id;
        if (!ingId) continue;
        const currentIng = ingById.get(ingId);
        if (!currentIng) continue;

        const { error: updErr } = await supabase
          .from('ingredients')
          .update({
            prev_price: currentIng.current_price,
            current_price: item.detected_price,
            updated_at: new Date().toISOString(),
          })
          .eq('id', ingId);

        if (updErr) throw new Error(updErr.message);
        updated += 1;
      }

      await refreshData();
      setOcrAppliedCount(updated);
      setOcrItems([]);
    } catch (err) {
      setOcrError(
        err instanceof Error ? err.message : 'Gagal memperbarui harga bahan dari struk.',
      );
    } finally {
      setOcrApplying(false);
    }
  };

  if (loading || dataLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
        <span className="ml-2 text-sm text-slate-600">Memuat data kas toko...</span>
      </div>
    );
  }

  if (!activeStore) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">Pilih atau buat toko dulu untuk mencatat tutup kas.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 pb-10">
      <header className="space-y-1">
        <h1 className="text-xl font-bold text-slate-900">Tutup Kas 30 Detik</h1>
        <p className="text-sm text-slate-600">
          Catat uang masuk, belanja stok, dan unit terjual harian untuk{' '}
          <span className="font-semibold text-slate-800">{activeStore.name}</span>.
        </p>
      </header>

      {/* Date toggle */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Icon d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" className="h-4 w-4 text-emerald-600" />
            <span>Pilih Tanggal Rekap</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isLateEntry && (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                Input Susulan
              </span>
            )}
            {existingClosing && (
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                Mode Edit Rekap
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(today)}
            className={`min-h-11 rounded-xl border px-3 py-2 text-left text-sm font-medium transition ${
              selectedDate === today
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div className="font-semibold">Hari Ini</div>
            <div className="text-xs opacity-80">{formatDateId(today)}</div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedDate(yesterday)}
            className={`min-h-11 rounded-xl border px-3 py-2 text-left text-sm font-medium transition ${
              selectedDate === yesterday
                ? 'border-amber-500 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div className="font-semibold">Kemarin</div>
            <div className="text-xs opacity-80">Grace Period · {formatDateId(yesterday)}</div>
          </button>
        </div>
      </section>

      {/* Scan Struk Belanja (OCR Assist) */}
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Icon d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1zM8 7h8M8 11h8M8 15h5" className="h-4 w-4 text-emerald-700" />
              <span>Scan Struk Belanja (OCR)</span>
            </div>
            <p className="text-xs text-slate-600">
              Foto nota belanja pasar. Sistem baca harga & cocokkan dengan bahan toko Anda sebelum disimpan.
            </p>
          </div>
          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleOcrFileSelect}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={ocrLoading}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60 sm:w-auto"
            >
              {ocrLoading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Membaca struk...</span>
                </>
              ) : (
                <>
                  <Icon d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3zM12 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
                  <span>Foto / Unggah Nota</span>
                </>
              )}
            </button>
          </div>
        </div>

        {ocrError && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <div className="flex items-start gap-2">
              <Icon d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="flex-1 space-y-2">
                <p>{ocrError}</p>
                <button
                  type="button"
                  onClick={() => setOcrError(null)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Lanjut Input Manual
                </button>
              </div>
            </div>
          </div>
        )}

        {ocrAppliedCount !== null && (
          <div className="mt-3 flex flex-col gap-3 rounded-xl border border-emerald-300 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm text-emerald-800">
              <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>
                Harga <strong>{ocrAppliedCount}</strong> bahan berhasil diperbarui dari nota.
              </span>
            </div>
            <Link
              href="/radar"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <span>Cek Dampak di Radar</span>
              <Icon d="M5 12h14M12 5l7 7-7 7" />
            </Link>
          </div>
        )}

        {ocrItems.length > 0 && (
          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Konfirmasi Item & Harga</h2>
              {ocrQuota !== null && (
                <span className="text-xs text-slate-500">Sisa kuota hari ini: {ocrQuota}</span>
              )}
            </div>

            <div className="space-y-2">
              {ocrItems.map((item, idx) => {
                const matchedIng = data.ingredients.find(
                  (ing) => ing.id === item.matched_ingredient_id,
                );
                const changePct =
                  matchedIng && matchedIng.current_price > 0
                    ? ((item.detected_price - matchedIng.current_price) /
                        matchedIng.current_price) *
                      100
                    : 0;
                const confPct = Math.round(item.confidence_score * 100);

                return (
                  <div
                    key={`${item.raw_name}-${idx}`}
                    className="space-y-2 rounded-xl border border-slate-200 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex min-h-11 flex-1 cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={(e) =>
                            setOcrItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, selected: e.target.checked } : row,
                              ),
                            )
                          }
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 break-words">
                            {item.raw_name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {matchedIng
                              ? `Cocok: ${matchedIng.name} (lama: ${formatRupiah(matchedIng.current_price)})`
                              : 'Belum cocok — pilih bahan di bawah'}
                          </div>
                        </div>
                      </label>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                          confPct >= 80
                            ? 'bg-emerald-100 text-emerald-800'
                            : confPct >= 50
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-800'
                        }`}
                      >
                        Yakin {confPct}%
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        value={item.matched_ingredient_id ?? ''}
                        onChange={(e) => {
                          const nextId = e.target.value || null;
                          setOcrItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    matched_ingredient_id: nextId,
                                    selected: Boolean(nextId && row.detected_price > 0),
                                  }
                                : row,
                            ),
                          );
                        }}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
                      >
                        <option value="">-- Pilih bahan toko --</option>
                        {data.ingredients.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.name} ({ing.purchase_unit})
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          inputMode="numeric"
                          value={item.detected_price}
                          onChange={(e) => {
                            const nextPrice = parseNumber(e.target.value);
                            setOcrItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, detected_price: nextPrice } : row,
                              ),
                            );
                          }}
                          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                          placeholder="Harga baru"
                        />
                        {matchedIng && (
                          <span
                            className={`shrink-0 rounded-lg px-2 py-1 text-xs font-bold ${
                              changePct >= 5
                                ? 'bg-red-100 text-red-700'
                                : changePct < 0
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {changePct >= 0 ? `+${formatPct(changePct)}` : formatPct(changePct)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={handleConfirmOcrPrices}
                disabled={ocrApplying}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {ocrApplying ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" />
                )}
                <span>Konfirmasi & Terapkan Harga</span>
              </button>
              <button
                type="button"
                onClick={() => setOcrItems([])}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Icon d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" />
                <span>Batal</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Main Closing Form */}
      <form onSubmit={handleSaveClosing} className="space-y-5">
        {/* 3 kotak masuk */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Uang Masuk (3 Kotak)</h2>
            <span className="text-xs font-semibold text-emerald-700">
              Total: {formatRupiah(totalCashIn)}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-600">Tunai (Rp)</span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={cashIn}
                onChange={(e) => setCashIn(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-600">QRIS (Rp)</span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={qrisIn}
                onChange={(e) => setQrisIn(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-600">Ojol Netto (Rp)</span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={ojolNetIn}
                onChange={(e) => setOjolNetIn(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>
        </section>

        {/* 2 kotak keluar */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Uang Keluar (2 Kotak)</h2>
            <span className="text-xs font-semibold text-red-700">
              Total: {formatRupiah(totalCashOut)}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-600">Total Belanja Stok (Rp)</span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={purchaseSpend}
                onChange={(e) => setPurchaseSpend(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-600">Waste / Pecah / Basi (Rp)</span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={wasteAmount}
                onChange={(e) => setWasteAmount(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>
        </section>

        {/* Unit terjual */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Unit Terjual per Menu & Channel
              </h2>
              <p className="text-xs text-slate-500">
                Total terinput: <strong>{totalUnitsInput}</strong> porsi/unit. Harga & HPP otomatis dikunci saat disimpan.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyPrevious}
              disabled={!previousClosingWithSales}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              <Icon d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9z" className="h-4 w-4 text-emerald-700" />
              <span>Pakai Estimasi Cepat (Salin Kemarin)</span>
            </button>
          </div>

          {activeMenuChannelRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-600">
              Belum ada harga jual aktif di kombinasi menu & channel. Atur dulu di halaman menu atau simulator.
            </div>
          ) : (
            <div className="space-y-2">
              {activeMenuChannelRows.map((row) => {
                const isEst = Boolean(estimatedMap[row.key]);
                return (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 break-words">
                          {row.menu.name}
                        </span>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {row.channel.name}
                        </span>
                        {isEst && (
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            Estimasi
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        Jual {formatRupiah(row.sellingPrice)} · HPP{' '}
                        {formatRupiah(currentMenuHppMap.get(row.menu.id) ?? 0)}
                      </div>
                    </div>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      placeholder="0"
                      value={qtyMap[row.key] ?? ''}
                      onChange={(e) => handleQtyChange(row.key, e.target.value)}
                      aria-label={`Qty terjual ${row.menu.name} ${row.channel.name}`}
                      className="min-h-11 w-20 shrink-0 rounded-xl border border-slate-300 bg-white px-2 text-center text-base font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {saveError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {saveError}
          </div>
        )}

        {saveMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{saveMessage}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-base font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
        >
          {saving ? (
            <>
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              <span>Menyimpan rekap...</span>
            </>
          ) : (
            <>
              <Icon d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8" className="h-5 w-5" />
              <span>{existingClosing ? 'Simpan Revisi Tutup Kas' : 'Simpan Tutup Kas'}</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
