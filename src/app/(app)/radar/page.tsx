'use client';

import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/lib/store-context';
import {
  calcEffectiveUnitCost,
  calcSingleMenuHpp,
  simulateIngredientSpike,
  type AffectedMenuResult,
  type ChannelConfig,
  type SpikeMenuInput,
} from '@/lib/boncos-engine';
import { formatPct, formatRupiah } from '@/lib/format';
import type { Ingredient } from '@/lib/types';

function Icon({ d, className = 'h-4 w-4 shrink-0' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

type RadarTab = 'detected' | 'simulation';

function isSpiked(ing: Ingredient): boolean {
  return (
    ing.prev_price !== null &&
    ing.prev_price > 0 &&
    (ing.current_price - ing.prev_price) / ing.prev_price >= 0.05
  );
}

export default function RadarPage() {
  const { activeStore, data, loading, dataLoading, refreshData } = useStore();
  const supabase = useMemo(() => createClient(), []);

  const [tab, setTab] = useState<RadarTab>('detected');
  const [confirmedIds, setConfirmedIds] = useState<Record<string, boolean>>({});
  const [selectedIngId, setSelectedIngId] = useState<string>('');
  const [simPct, setSimPct] = useState<number>(20);
  const [manualPriceInput, setManualPriceInput] = useState<string>('');

  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const spikedIngredients = useMemo(
    () =>
      data.ingredients
        .filter(isSpiked)
        .map((ing) => ({
          ing,
          changePct:
            ing.prev_price && ing.prev_price > 0
              ? ((ing.current_price - ing.prev_price) / ing.prev_price) * 100
              : 0,
        }))
        .sort((a, b) => b.changePct - a.changePct),
    [data.ingredients],
  );

  const activeChannels = useMemo<ChannelConfig[]>(
    () =>
      data.channels
        .filter((c) => c.is_active)
        .map((c) => ({
          id: c.id,
          name: c.name,
          commissionPct: c.commission_pct,
          taxOnCommissionPct: c.tax_on_commission_pct,
          fixedFee: c.fixed_fee,
          extraPackagingCost: c.extra_packaging_cost,
        })),
    [data.channels],
  );

  // Build effective unit costs using current prices
  const currentUnitCostMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const ing of data.ingredients) {
      try {
        map.set(
          ing.id,
          calcEffectiveUnitCost({
            currentPrice: ing.current_price,
            conversionFactor: ing.conversion_factor,
            shrinkagePct: ing.shrinkage_pct,
          }),
        );
      } catch {
        map.set(ing.id, 0);
      }
    }
    return map;
  }, [data.ingredients]);

  const buildSpikeMenus = (targetIngId: string, oldUnitCost: number): SpikeMenuInput[] => {
    const activeMenus = data.menus.filter((m) => m.is_active);
    const singleHppByMenu = new Map<string, number>();

    const singleInputs: SpikeMenuInput[] = activeMenus
      .filter((m) => m.item_type === 'single')
      .map((menu) => {
        const items = data.recipeItems
          .filter((r) => r.menu_id === menu.id)
          .map((r) => ({
            ingredientId: r.ingredient_id,
            qtyUsed: r.qty_used,
            unitCost:
              r.ingredient_id === targetIngId
                ? oldUnitCost
                : (currentUnitCostMap.get(r.ingredient_id) ?? 0),
          }));

        singleHppByMenu.set(
          menu.id,
          calcSingleMenuHpp(
            items.map((it) => ({ qtyUsed: it.qtyUsed, effectiveUnitCost: it.unitCost })),
            menu.hidden_cost,
          ),
        );

        return {
          id: menu.id,
          name: menu.name,
          itemType: 'single',
          hiddenCost: menu.hidden_cost,
          targetProfit: menu.target_profit,
          allowGramasiReduction:
            activeStore?.business_mode === 'sembako' ? false : menu.allow_gramasi_reduction,
          recipeItems: items,
        };
      });

    const bundleInputs: SpikeMenuInput[] = activeMenus
      .filter((m) => m.item_type === 'bundle')
      .map((menu) => ({
        id: menu.id,
        name: menu.name,
        itemType: 'bundle',
        hiddenCost: menu.hidden_cost,
        targetProfit: menu.target_profit,
        allowGramasiReduction: false,
        bundleItems: data.bundleItems
          .filter((b) => b.bundle_menu_id === menu.id)
          .map((b) => ({
            childMenuId: b.child_menu_id,
            qty: b.qty,
          })),
      }));

    return [...singleInputs, ...bundleInputs];
  };

  const channelPricesInput = useMemo(
    () =>
      data.channelPrices.map((cp) => ({
        menuId: cp.menu_id,
        channelId: cp.channel_id,
        sellingPrice: cp.selling_price,
      })),
    [data.channelPrices],
  );

  // Simulation target ingredient
  const simIngredient = useMemo(
    () =>
      data.ingredients.find((i) => i.id === selectedIngId) ??
      data.ingredients[0] ??
      null,
    [data.ingredients, selectedIngId],
  );

  const simNewPurchasePrice = useMemo(() => {
    if (!simIngredient) return 0;
    const manual = Number(manualPriceInput.replace(/[^0-9]/g, ''));
    if (manualPriceInput.trim() !== '' && Number.isFinite(manual) && manual >= 0) {
      return manual;
    }
    return Math.round(simIngredient.current_price * (1 + simPct / 100));
  }, [manualPriceInput, simIngredient, simPct]);

  const simResult = useMemo(() => {
    if (!simIngredient) return null;
    try {
      const oldUnitCost = calcEffectiveUnitCost({
        currentPrice: simIngredient.current_price,
        conversionFactor: simIngredient.conversion_factor,
        shrinkagePct: simIngredient.shrinkage_pct,
      });
      const newUnitCost = calcEffectiveUnitCost({
        currentPrice: simNewPurchasePrice,
        conversionFactor: simIngredient.conversion_factor,
        shrinkagePct: simIngredient.shrinkage_pct,
      });
      return simulateIngredientSpike({
        ingredientId: simIngredient.id,
        oldUnitCost,
        newUnitCost,
        menus: buildSpikeMenus(simIngredient.id, oldUnitCost),
        channels: activeChannels,
        channelPrices: channelPricesInput,
      });
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChannels, channelPricesInput, currentUnitCostMap, data.bundleItems, data.menus, data.recipeItems, simIngredient, simNewPurchasePrice]);

  const handleApplyOptionA = async (menu: AffectedMenuResult) => {
    const key = `A:${menu.menuId}`;
    setApplyingKey(key);
    setActionError(null);
    setActionMessage(null);

    try {
      const rows = menu.optionA
        .filter((ch) => ch.recommendedPrice !== null && ch.recommendedPrice > 0)
        .map((ch) => ({
          menu_id: menu.menuId,
          channel_id: ch.channelId,
          selling_price: Math.round(ch.recommendedPrice ?? 0),
          updated_at: new Date().toISOString(),
        }));

      if (rows.length === 0) {
        throw new Error('Tidak ada rekomendasi harga baru yang valid untuk menu ini.');
      }

      const { error: upsertErr } = await supabase
        .from('menu_channel_prices')
        .upsert(rows, { onConflict: 'menu_id,channel_id' });

      if (upsertErr) throw new Error(upsertErr.message);

      await refreshData();
      setActionMessage(`Harga jual "${menu.name}" berhasil diperbarui (Opsi A).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menerapkan Opsi A.');
    } finally {
      setApplyingKey(null);
    }
  };

  const handleApplyOptionB = async (ingredientId: string, menu: AffectedMenuResult) => {
    if (!menu.optionB.available || menu.optionB.deltaQty === null) return;

    const key = `B:${ingredientId}:${menu.menuId}`;
    setApplyingKey(key);
    setActionError(null);
    setActionMessage(null);

    try {
      const recipeItem = data.recipeItems.find(
        (r) => r.menu_id === menu.menuId && r.ingredient_id === ingredientId,
      );
      if (!recipeItem) {
        throw new Error('Baris resep bahan ini tidak ditemukan.');
      }

      const nextQty = Math.max(
        0,
        Math.round((recipeItem.qty_used - menu.optionB.deltaQty) * 100) / 100,
      );

      const { error: updErr } = await supabase
        .from('recipe_items')
        .update({ qty_used: nextQty })
        .eq('id', recipeItem.id);

      if (updErr) throw new Error(updErr.message);

      await refreshData();
      setActionMessage(
        `Takaran bahan pada "${menu.name}" berhasil disesuaikan menjadi ${nextQty} (Opsi B).`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menerapkan Opsi B.');
    } finally {
      setApplyingKey(null);
    }
  };

  const renderAffectedMenuCard = (ingredient: Ingredient, menu: AffectedMenuResult) => {
    const busyA = applyingKey === `A:${menu.menuId}`;
    const busyB = applyingKey === `B:${ingredient.id}:${menu.menuId}`;
    const optionBDisabledReason =
      menu.optionB.reason === 'DISALLOWED_STANDARD_WEIGHT'
        ? 'Tidak berlaku untuk takaran timbangan baku'
        : menu.optionB.reason === 'BUNDLE_MENU'
          ? 'Menu paket/bundling — sesuaikan takaran di menu satuan'
          : 'Tidak tersedia karena harga bahan baru Rp0';

    return (
      <div
        key={`${ingredient.id}-${menu.menuId}`}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">{menu.name}</h3>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                {menu.itemType === 'bundle' ? 'Paket / Bundle' : 'Menu Satuan'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              HPP: {formatRupiah(menu.oldHpp)} →{' '}
              <strong className="text-red-700">{formatRupiah(menu.newHpp)}</strong>{' '}
              <span className="font-semibold text-red-600">
                (+{formatRupiah(menu.hppDelta)})
              </span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Opsi A */}
          <div className="flex flex-col justify-between space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <Icon d="M22 7l-8.5 8.5-5-5L2 17M16 7h6v6" className="h-4 w-4 text-emerald-700" />
                <span>Opsi A — Naikkan Harga (Kelipatan Rp500)</span>
              </div>
              <div className="space-y-1.5">
                {menu.optionA.map((ch) => (
                  <div
                    key={ch.channelId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-700">{ch.channelName}</span>
                    <div className="text-right">
                      <span className="text-slate-500">
                        {formatRupiah(ch.currentPrice)}
                      </span>{' '}
                      →{' '}
                      <strong className="text-slate-900">
                        {ch.recommendedPrice !== null
                          ? formatRupiah(ch.recommendedPrice)
                          : 'Komisi terlalu tinggi'}
                      </strong>
                      {ch.priceDelta > 0 && (
                        <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          +{formatRupiah(ch.priceDelta)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleApplyOptionA(menu)}
              disabled={busyA}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busyA && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
              <span>Terapkan Opsi A</span>
            </button>
          </div>

          {/* Opsi B */}
          <div className="flex flex-col justify-between space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Icon d="M12 3v18M3 7h18M6 7l-3 7h6l-3-7zM18 7l-3 7h6l-3-7z" className="h-4 w-4 text-slate-700" />
                <span>Opsi B — Sesuaikan Gramasi / Takaran</span>
              </div>

              {!menu.optionB.available ? (
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-600">
                  {optionBDisabledReason}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-lg bg-white p-2.5 text-xs text-slate-700">
                    Kurangi pemakaian <strong>{ingredient.name}</strong> sebesar{' '}
                    <strong className="text-slate-900">
                      {(menu.optionB.deltaQty ?? 0).toFixed(2)} {ingredient.base_unit}
                    </strong>{' '}
                    ({formatPct(menu.optionB.reductionPct ?? 0)}).
                  </div>

                  {menu.optionB.warning === 'EXCEEDS_QUALITY_LIMIT' && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                      <Icon d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        Pengurangan melebihi 30%. Risiko porsi terasa berkurang atau kualitas rasa turun.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleApplyOptionB(ingredient.id, menu)}
              disabled={!menu.optionB.available || busyB}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyB && <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-700 border-t-transparent" />}
              <span>
                {menu.optionB.available ? 'Terapkan Opsi B' : 'Opsi B Tidak Tersedia'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (loading || dataLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
        <span className="ml-2 text-sm text-slate-600">Memindai lonjakan harga bahan...</span>
      </div>
    );
  }

  if (!activeStore) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">Pilih atau buat toko dulu untuk memantau radar harga.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 pb-10">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Icon d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M12 12l5-5" className="h-5 w-5 text-red-600" />
          <h1 className="text-xl font-bold text-slate-900">Radar Bahan Naik</h1>
        </div>
        <p className="text-sm text-slate-600">
          Deteksi otomatis kenaikan harga bahan &gt;= 5% dan hitung dampak ke menu satuan serta paket di{' '}
          <span className="font-semibold text-slate-800">{activeStore.name}</span>.
        </p>
      </header>

      {/* Tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setTab('detected')}
          className={`min-h-11 rounded-xl px-3 text-sm font-semibold transition ${
            tab === 'detected'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Terdeteksi ({spikedIngredients.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('simulation')}
          className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition ${
            tab === 'simulation'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Icon d="M4 6h16M4 12h16M4 18h16M8 6v0M16 12v0M10 18v0" />
          <span>Simulasi Lonjakan</span>
        </button>
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {actionError}
        </div>
      )}

      {actionMessage && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{actionMessage}</span>
        </div>
      )}

      {tab === 'detected' ? (
        spikedIngredients.length === 0 ? (
          <div className="space-y-3 rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Belum ada bahan yang naik &gt;= 5% saat ini.
            </p>
            <p className="text-xs text-slate-500">
              Anda tetap bisa menguji skenario kenaikan harga lewat tab Simulasi Lonjakan.
            </p>
            <button
              type="button"
              onClick={() => setTab('simulation')}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Icon d="M4 6h16M4 12h16M4 18h16" />
              <span>Buka Simulasi Lonjakan</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {spikedIngredients.map(({ ing, changePct }) => {
              const confirmed = Boolean(confirmedIds[ing.id]);
              let cascade = null;
              if (confirmed && ing.prev_price !== null) {
                try {
                  const oldUnitCost = calcEffectiveUnitCost({
                    currentPrice: ing.prev_price,
                    conversionFactor: ing.conversion_factor,
                    shrinkagePct: ing.shrinkage_pct,
                  });
                  const newUnitCost = calcEffectiveUnitCost({
                    currentPrice: ing.current_price,
                    conversionFactor: ing.conversion_factor,
                    shrinkagePct: ing.shrinkage_pct,
                  });
                  cascade = simulateIngredientSpike({
                    ingredientId: ing.id,
                    oldUnitCost,
                    newUnitCost,
                    menus: buildSpikeMenus(ing.id, oldUnitCost),
                    channels: activeChannels,
                    channelPrices: channelPricesInput,
                  });
                } catch {
                  cascade = null;
                }
              }

              return (
                <section
                  key={ing.id}
                  className="space-y-3 rounded-2xl border border-red-200 bg-red-50/40 p-4 shadow-sm"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-slate-900">{ing.name}</h2>
                        <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">
                          +{formatPct(changePct)}
                        </span>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                          Confidence 100%
                        </span>
                      </div>
                      <p className="text-sm text-slate-700">
                        Harga {ing.purchase_unit}:{' '}
                        <span className="text-slate-500 line-through">
                          {formatRupiah(ing.prev_price ?? 0)}
                        </span>{' '}
                        → <strong className="text-red-700">{formatRupiah(ing.current_price)}</strong>
                      </p>
                    </div>

                    {!confirmed ? (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmedIds((prev) => ({ ...prev, [ing.id]: true }))
                        }
                        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-bold text-white hover:bg-red-700"
                      >
                        <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" />
                        <span>Konfirmasi 1-Tap</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-100 px-3 text-xs font-bold text-emerald-800">
                        <Icon d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" />
                        <span>Terkonfirmasi</span>
                      </span>
                    )}
                  </div>

                  {confirmed && cascade && (
                    <div className="space-y-3 pt-1">
                      {cascade.affectedMenus.length === 0 ? (
                        <div className="rounded-xl bg-white p-3 text-xs text-slate-600">
                          Bahan ini belum dipakai oleh menu aktif mana pun.
                        </div>
                      ) : (
                        cascade.affectedMenus.map((menu) =>
                          renderAffectedMenuCard(ing, menu),
                        )
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Mode simulasi memakai harga uji sementara — tidak mengubah harga bahan asli sampai Anda menerapkannya secara manual.
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-semibold text-slate-700">Pilih Bahan</span>
                <select
                  value={simIngredient?.id ?? ''}
                  onChange={(e) => {
                    setSelectedIngId(e.target.value);
                    setManualPriceInput('');
                  }}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900"
                >
                  {data.ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({formatRupiah(ing.current_price)}/{ing.purchase_unit})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Harga Baru Manual (Opsional, Rp)
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder={simIngredient ? String(simNewPurchasePrice) : '0'}
                  value={manualPriceInput}
                  onChange={(e) => setManualPriceInput(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                />
              </label>
            </div>

            {simIngredient && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Geser Simulasi Kenaikan
                  </span>
                  <span className="font-bold text-red-700">
                    {formatRupiah(simIngredient.current_price)} →{' '}
                    {formatRupiah(simNewPurchasePrice)} (
                    {simResult && simResult.priceChangePct >= 0
                      ? `+${formatPct(simResult.priceChangePct)}`
                      : formatPct(simResult?.priceChangePct ?? 0)}
                    )
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={simPct}
                  onChange={(e) => {
                    setSimPct(Number(e.target.value));
                    setManualPriceInput('');
                  }}
                  className="h-3 w-full cursor-pointer accent-red-600"
                />
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>+5%</span>
                  <span>+25%</span>
                  <span>+50%</span>
                  <span>+75%</span>
                  <span>+100%</span>
                </div>
              </div>
            )}
          </section>

          {simIngredient && simResult && (
            <div className="space-y-3">
              {simResult.affectedMenus.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
                  Belum ada menu aktif yang terdampak kenaikan {simIngredient.name}.
                </div>
              ) : (
                simResult.affectedMenus.map((menu) =>
                  renderAffectedMenuCard(simIngredient, menu),
                )
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
