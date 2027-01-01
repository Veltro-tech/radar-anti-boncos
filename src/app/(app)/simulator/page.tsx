'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Calculator,
  Check,
  Percent,
  Plus,
  Save,
  Settings2,
  X,
} from 'lucide-react';
import {
  calcBundleMenuHpp,
  calcChannelMargin,
  calcEffectiveUnitCost,
  calcSingleMenuHpp,
  solveChannelPrices,
  solvePromoExtraPortions,
} from '@/lib/boncos-engine';
import { formatPct, formatRupiah } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/lib/store-context';
import type { StoreChannel } from '@/lib/types';

type SimTab = 'channel' | 'promo';

interface ChannelDraft {
  commission_pct: string;
  tax_on_commission_pct: string;
  fixed_fee: string;
  extra_packaging_cost: string;
  is_active: boolean;
}

export default function SimulatorPage() {
  const supabase = useMemo(() => createClient(), []);
  const { activeStore, data, refreshData } = useStore();

  const [tab, setTab] = useState<SimTab>('channel');
  const [selectedMenuId, setSelectedMenuId] = useState('');
  const [targetProfitInput, setTargetProfitInput] = useState('');

  const [showChannelEditor, setShowChannelEditor] = useState(false);
  const [channelDrafts, setChannelDrafts] = useState<Record<string, ChannelDraft>>({});
  const [savingChannelId, setSavingChannelId] = useState<string | null>(null);
  const [newChannelName, setNewChannelName] = useState('');
  const [newCommPct, setNewCommPct] = useState('15');
  const [newTaxPct, setNewTaxPct] = useState('0');
  const [newFixedFee, setNewFixedFee] = useState('0');
  const [newPackCost, setNewPackCost] = useState('1000');
  const [addingChannel, setAddingChannel] = useState(false);

  const [applyingChannelId, setApplyingChannelId] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);

  const [promoMenuId, setPromoMenuId] = useState('');
  const [promoChannelId, setPromoChannelId] = useState('');
  const [promoPriceOverride, setPromoPriceOverride] = useState('');
  const [discountPct, setDiscountPct] = useState(15);
  const [baselineDailyQty, setBaselineDailyQty] = useState('20');

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    const drafts: Record<string, ChannelDraft> = {};
    for (const ch of data.channels) {
      drafts[ch.id] = {
        commission_pct: String(ch.commission_pct),
        tax_on_commission_pct: String(ch.tax_on_commission_pct),
        fixed_fee: String(ch.fixed_fee),
        extra_packaging_cost: String(ch.extra_packaging_cost),
        is_active: ch.is_active,
      };
    }
    setChannelDrafts(drafts);
  }, [data.channels]);

  useEffect(() => {
    if (data.menus.length === 0) {
      setSelectedMenuId('');
      setPromoMenuId('');
      return;
    }
    if (!selectedMenuId || !data.menus.some((m) => m.id === selectedMenuId)) {
      const first = data.menus[0];
      setSelectedMenuId(first.id);
      setTargetProfitInput(String(first.target_profit));
    }
    if (!promoMenuId || !data.menus.some((m) => m.id === promoMenuId)) {
      setPromoMenuId(data.menus[0].id);
    }
  }, [data.menus, promoMenuId, selectedMenuId]);

  const activeChannels = useMemo(
    () => data.channels.filter((c) => c.is_active),
    [data.channels],
  );

  useEffect(() => {
    if (activeChannels.length === 0) {
      setPromoChannelId('');
      return;
    }
    if (!promoChannelId || !activeChannels.some((c) => c.id === promoChannelId)) {
      setPromoChannelId(activeChannels[0].id);
    }
  }, [activeChannels, promoChannelId]);

  useEffect(() => {
    if (!promoMenuId || !promoChannelId) return;
    const saved = data.channelPrices.find(
      (cp) => cp.menu_id === promoMenuId && cp.channel_id === promoChannelId,
    );
    setPromoPriceOverride(saved ? String(saved.selling_price) : '');
  }, [data.channelPrices, promoChannelId, promoMenuId]);

  const effectiveCostMap = useMemo(() => {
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

  const menuHppMap = useMemo(() => {
    const singleMap = new Map<string, number>();
    for (const m of data.menus) {
      if (m.item_type !== 'single') continue;
      const items = data.recipeItems
        .filter((ri) => ri.menu_id === m.id)
        .map((ri) => ({
          qtyUsed: ri.qty_used,
          effectiveUnitCost: effectiveCostMap.get(ri.ingredient_id) ?? 0,
        }));
      try {
        singleMap.set(m.id, calcSingleMenuHpp(items, m.hidden_cost));
      } catch {
        singleMap.set(m.id, m.hidden_cost);
      }
    }

    const allMap = new Map<string, number>(singleMap);
    for (const m of data.menus) {
      if (m.item_type !== 'bundle') continue;
      const children = data.bundleItems
        .filter((bi) => bi.bundle_menu_id === m.id)
        .map((bi) => ({
          childType: 'single' as const,
          qty: bi.qty,
          childHpp: singleMap.get(bi.child_menu_id) ?? 0,
        }));
      try {
        allMap.set(m.id, calcBundleMenuHpp(children, m.hidden_cost));
      } catch {
        allMap.set(m.id, m.hidden_cost);
      }
    }
    return allMap;
  }, [data.bundleItems, data.menus, data.recipeItems, effectiveCostMap]);

  const selectedMenu = useMemo(
    () => data.menus.find((m) => m.id === selectedMenuId) ?? null,
    [data.menus, selectedMenuId],
  );

  const selectedMenuHpp = selectedMenu ? menuHppMap.get(selectedMenu.id) ?? 0 : 0;

  const solvedPrices = useMemo(() => {
    if (!selectedMenu) return [];
    const target = Number(targetProfitInput);
    if (!Number.isFinite(target) || target < 0) return [];
    try {
      return solveChannelPrices({
        hpp: selectedMenuHpp,
        targetProfit: target,
        channels: activeChannels.map((c) => ({
          id: c.id,
          name: c.name,
          commissionPct: c.commission_pct,
          taxOnCommissionPct: c.tax_on_commission_pct,
          fixedFee: c.fixed_fee,
          extraPackagingCost: c.extra_packaging_cost,
        })),
      });
    } catch {
      return [];
    }
  }, [activeChannels, selectedMenu, selectedMenuHpp, targetProfitInput]);

  const handleSelectMenu = (menuId: string) => {
    setSelectedMenuId(menuId);
    const found = data.menus.find((m) => m.id === menuId);
    if (found) setTargetProfitInput(String(found.target_profit));
  };

  const handleSaveChannel = async (ch: StoreChannel) => {
    if (!activeStore) return;
    const draft = channelDrafts[ch.id];
    if (!draft) return;

    const comm = Number(draft.commission_pct);
    const tax = Number(draft.tax_on_commission_pct);
    const fixed = Number(draft.fixed_fee);
    const pack = Number(draft.extra_packaging_cost);

    if (!Number.isFinite(comm) || comm < 0 || comm > 60) {
      setFeedback({ type: 'error', text: 'Komisi channel wajib 0% sampai 60%.' });
      return;
    }
    if (!Number.isFinite(tax) || tax < 0 || !Number.isFinite(fixed) || fixed < 0 || !Number.isFinite(pack) || pack < 0) {
      setFeedback({ type: 'error', text: 'Nilai pajak/biaya channel tidak boleh negatif.' });
      return;
    }

    setSavingChannelId(ch.id);
    setFeedback(null);
    try {
      const { error: updErr } = await supabase
        .from('store_channels')
        .update({
          commission_pct: comm,
          tax_on_commission_pct: tax,
          fixed_fee: fixed,
          extra_packaging_cost: pack,
          is_active: draft.is_active,
        })
        .eq('id', ch.id)
        .eq('store_id', activeStore.id);
      if (updErr) throw updErr;
      await refreshData();
      setFeedback({ type: 'success', text: `Channel "${ch.name}" berhasil disimpan.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan channel.',
      });
    } finally {
      setSavingChannelId(null);
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;
    const name = newChannelName.trim();
    const comm = Number(newCommPct);
    const tax = Number(newTaxPct);
    const fixed = Number(newFixedFee);
    const pack = Number(newPackCost);

    if (!name) {
      setFeedback({ type: 'error', text: 'Nama channel wajib diisi.' });
      return;
    }
    if (!Number.isFinite(comm) || comm < 0 || comm > 60) {
      setFeedback({ type: 'error', text: 'Komisi channel wajib 0% sampai 60%.' });
      return;
    }

    setAddingChannel(true);
    setFeedback(null);
    try {
      const { error: insErr } = await supabase.from('store_channels').insert({
        store_id: activeStore.id,
        name,
        commission_pct: comm,
        tax_on_commission_pct: Number.isFinite(tax) && tax >= 0 ? tax : 0,
        fixed_fee: Number.isFinite(fixed) && fixed >= 0 ? fixed : 0,
        extra_packaging_cost: Number.isFinite(pack) && pack >= 0 ? pack : 0,
        is_default: false,
        is_active: true,
      });
      if (insErr) throw insErr;
      setNewChannelName('');
      await refreshData();
      setFeedback({ type: 'success', text: `Channel "${name}" berhasil ditambahkan.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menambah channel.',
      });
    } finally {
      setAddingChannel(false);
    }
  };

  const handleApplyPrice = async (channelId: string, price: number, channelName: string) => {
    if (!selectedMenu) return;
    setApplyingChannelId(channelId);
    setFeedback(null);
    try {
      const { error: upsErr } = await supabase.from('menu_channel_prices').upsert(
        {
          menu_id: selectedMenu.id,
          channel_id: channelId,
          selling_price: price,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'menu_id,channel_id' },
      );
      if (upsErr) throw upsErr;
      await refreshData();
      setFeedback({
        type: 'success',
        text: `Harga ${channelName} untuk "${selectedMenu.name}" diterapkan (${formatRupiah(price)}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menerapkan harga.',
      });
    } finally {
      setApplyingChannelId(null);
    }
  };

  const handleApplyAllPrices = async () => {
    if (!selectedMenu) return;
    const valid = solvedPrices.filter((s) => s.valid && s.safePrice !== null);
    if (valid.length === 0) return;

    setApplyingAll(true);
    setFeedback(null);
    try {
      const now = new Date().toISOString();
      const payload = valid.map((s) => ({
        menu_id: selectedMenu.id,
        channel_id: s.channelId,
        selling_price: s.safePrice as number,
        updated_at: now,
      }));
      const { error: upsErr } = await supabase
        .from('menu_channel_prices')
        .upsert(payload, { onConflict: 'menu_id,channel_id' });
      if (upsErr) throw upsErr;
      await refreshData();
      setFeedback({
        type: 'success',
        text: `${valid.length} harga channel untuk "${selectedMenu.name}" berhasil diterapkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menerapkan semua harga.',
      });
    } finally {
      setApplyingAll(false);
    }
  };

  const promoMenu = useMemo(
    () => data.menus.find((m) => m.id === promoMenuId) ?? null,
    [data.menus, promoMenuId],
  );
  const promoChannel = useMemo(
    () => data.channels.find((c) => c.id === promoChannelId) ?? null,
    [data.channels, promoChannelId],
  );
  const promoResult = useMemo(() => {
    if (!promoMenu || !promoChannel) return null;
    const price = Number(promoPriceOverride);
    const qty = Number(baselineDailyQty);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty < 0) {
      return null;
    }
    try {
      return solvePromoExtraPortions({
        sellingPrice: price,
        hpp: menuHppMap.get(promoMenu.id) ?? 0,
        commissionPct: promoChannel.commission_pct,
        taxOnCommissionPct: promoChannel.tax_on_commission_pct,
        fixedFee: promoChannel.fixed_fee,
        extraPackagingCost: promoChannel.extra_packaging_cost,
        discountPct,
        baselineDailyQty: qty,
      });
    } catch {
      return null;
    }
  }, [baselineDailyQty, discountPct, menuHppMap, promoChannel, promoMenu, promoPriceOverride]);

  if (!activeStore) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">
          Pilih atau buat toko terlebih dahulu untuk membuka Simulator.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 pb-6">
      <header>
        <h1 className="text-xl font-bold text-slate-900">Simulator Harga &amp; Promo</h1>
        <p className="text-sm text-slate-600">
          Cari harga jual aman setelah potongan komisi dan uji dampak diskon sebelum jalan.
        </p>
      </header>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup pesan"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setTab('channel')}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition ${
            tab === 'channel'
              ? 'bg-white text-emerald-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Calculator className="h-4 w-4 shrink-0" />
          Simulator Channel
        </button>
        <button
          type="button"
          onClick={() => setTab('promo')}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition ${
            tab === 'promo'
              ? 'bg-white text-emerald-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Percent className="h-4 w-4 shrink-0" />
          Uji Promo Diskon
        </button>
      </div>

      {data.menus.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-800">Belum ada menu</p>
          <p className="mt-1 text-xs text-slate-500">
            Tambahkan minimal satu menu di halaman Resep &amp; Menu untuk mulai simulasi.
          </p>
          <Link
            href="/menu"
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Buka Resep &amp; Menu
          </Link>
        </div>
      ) : tab === 'channel' ? (
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pilih Menu / Paket
                </label>
                <select
                  value={selectedMenuId}
                  onChange={(e) => handleSelectMenu(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                >
                  {data.menus.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.item_type === 'bundle' ? '(Paket)' : ''} — HPP{' '}
                      {formatRupiah(menuHppMap.get(m.id) ?? 0)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Target Untung Bersih per Porsi (Rp)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={targetProfitInput}
                  onChange={(e) => setTargetProfitInput(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </div>
            </div>

            {selectedMenu && (
              <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-slate-600">
                  HPP Saat Ini:{' '}
                  <span className="font-bold text-slate-900">
                    {formatRupiah(selectedMenuHpp)}
                  </span>{' '}
                  • Target Untung:{' '}
                  <span className="font-bold text-emerald-700">
                    {formatRupiah(Number(targetProfitInput) || 0)}
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setShowChannelEditor((v) => !v)}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Settings2 className="h-4 w-4" />
                    {showChannelEditor ? 'Tutup Pengaturan Channel' : 'Atur Komisi Channel'}
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyAllPrices}
                    disabled={
                      applyingAll || !solvedPrices.some((s) => s.valid && s.safePrice !== null)
                    }
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    {applyingAll ? 'Menerapkan...' : 'Terapkan Semua ke Menu'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {showChannelEditor && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="text-sm font-bold text-slate-900">
                Pengaturan Komisi &amp; Biaya Channel
              </h2>
              <div className="space-y-3">
                {data.channels.map((ch) => {
                  const d = channelDrafts[ch.id];
                  if (!d) return null;
                  return (
                    <div
                      key={ch.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">{ch.name}</span>
                        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            checked={d.is_active}
                            onChange={(e) =>
                              setChannelDrafts((prev) => ({
                                ...prev,
                                [ch.id]: { ...d, is_active: e.target.checked },
                              }))
                            }
                            className="h-4 w-4 accent-emerald-600"
                          />
                          Aktif
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Komisi (%) 0–60
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max="60"
                            step="0.5"
                            value={d.commission_pct}
                            onChange={(e) =>
                              setChannelDrafts((prev) => ({
                                ...prev,
                                [ch.id]: { ...d, commission_pct: e.target.value },
                              }))
                            }
                            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Pajak Komisi (%)
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.5"
                            value={d.tax_on_commission_pct}
                            onChange={(e) =>
                              setChannelDrafts((prev) => ({
                                ...prev,
                                [ch.id]: { ...d, tax_on_commission_pct: e.target.value },
                              }))
                            }
                            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Biaya Tetap (Rp)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            value={d.fixed_fee}
                            onChange={(e) =>
                              setChannelDrafts((prev) => ({
                                ...prev,
                                [ch.id]: { ...d, fixed_fee: e.target.value },
                              }))
                            }
                            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Kemasan Ekstra (Rp)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            value={d.extra_packaging_cost}
                            onChange={(e) =>
                              setChannelDrafts((prev) => ({
                                ...prev,
                                [ch.id]: { ...d, extra_packaging_cost: e.target.value },
                              }))
                            }
                            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleSaveChannel(ch)}
                          disabled={savingChannelId === ch.id}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {savingChannelId === ch.id ? 'Menyimpan...' : 'Simpan Channel'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleAddChannel}
                className="space-y-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 p-3"
              >
                <h3 className="text-xs font-bold text-emerald-900">Tambah Channel Baru</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                  <input
                    type="text"
                    placeholder="Nama (mis. TikTok)"
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-sm sm:col-span-2"
                    required
                  />
                  <input
                    type="number"
                    placeholder="Komisi %"
                    min="0"
                    max="60"
                    step="0.5"
                    value={newCommPct}
                    onChange={(e) => setNewCommPct(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                  />
                  <input
                    type="number"
                    placeholder="Kemasan Rp"
                    min="0"
                    value={newPackCost}
                    onChange={(e) => setNewPackCost(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={addingChannel}
                    className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:max-w-xs">
                  <input
                    type="number"
                    placeholder="Pajak komisi %"
                    min="0"
                    step="0.5"
                    value={newTaxPct}
                    onChange={(e) => setNewTaxPct(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                  />
                  <input
                    type="number"
                    placeholder="Biaya tetap Rp"
                    min="0"
                    value={newFixedFee}
                    onChange={(e) => setNewFixedFee(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                  />
                </div>
              </form>
            </section>
          )}

          {activeChannels.length === 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Tidak ada channel aktif. Buka &quot;Atur Komisi Channel&quot; untuk mengaktifkan channel.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {solvedPrices.map((solved) => {
                const ch = activeChannels.find((c) => c.id === solved.channelId);
                if (!ch) return null;
                const currentSaved = data.channelPrices.find(
                  (cp) => cp.menu_id === selectedMenuId && cp.channel_id === ch.id,
                )?.selling_price;

                const margin =
                  solved.valid && solved.safePrice !== null
                    ? calcChannelMargin({
                        sellingPrice: solved.safePrice,
                        hpp: selectedMenuHpp,
                        commissionPct: ch.commission_pct,
                        taxOnCommissionPct: ch.tax_on_commission_pct,
                        fixedFee: ch.fixed_fee,
                        extraPackagingCost: ch.extra_packaging_cost,
                      })
                    : null;

                return (
                  <article
                    key={solved.channelId}
                    className={`rounded-2xl border p-4 shadow-sm ${
                      solved.valid
                        ? 'border-slate-200 bg-white'
                        : 'border-red-300 bg-red-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {solved.channelName}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Komisi efektif: {formatPct(solved.effectiveCommissionRate * 100)}
                          {ch.fixed_fee > 0 ? ` • Tetap ${formatRupiah(ch.fixed_fee)}` : ''}
                          {ch.extra_packaging_cost > 0
                            ? ` • Kemasan ${formatRupiah(ch.extra_packaging_cost)}`
                            : ''}
                        </p>
                      </div>
                      {!solved.valid && solved.error === 'COMMISSION_TOO_HIGH' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
                          <AlertTriangle className="h-3 w-3" />
                          Komisi Terlalu Tinggi
                        </span>
                      )}
                    </div>

                    {solved.valid && solved.safePrice !== null && margin ? (
                      <div className="mt-3 space-y-3">
                        <div className="flex items-baseline justify-between">
                          <div>
                            <p className="text-xs text-slate-500">Harga Jual Aman</p>
                            <p className="text-2xl font-bold text-emerald-700">
                              {formatRupiah(solved.safePrice)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs text-slate-500">Tersimpan</p>
                            <p className="text-sm font-semibold text-slate-800">
                              {currentSaved !== undefined
                                ? formatRupiah(currentSaved)
                                : 'Belum diatur'}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center text-[11px]">
                          <div>
                            <span className="text-slate-500">Potongan</span>
                            <p className="font-semibold text-red-700">
                              -{formatRupiah(margin.commissionAmount + ch.fixed_fee)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-500">Modal Total</span>
                            <p className="font-semibold text-slate-800">
                              {formatRupiah(margin.totalCost)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-500">Untung Bersih</span>
                            <p className="font-bold text-emerald-700">
                              {formatRupiah(margin.netProfit)}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            handleApplyPrice(
                              solved.channelId,
                              solved.safePrice as number,
                              solved.channelName,
                            )
                          }
                          disabled={applyingChannelId === solved.channelId}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Check className="h-4 w-4" />
                          {applyingChannelId === solved.channelId
                            ? 'Menyimpan...'
                            : 'Terapkan ke Menu'}
                        </button>
                      </div>
                    ) : (
                      <p className="mt-3 text-xs font-medium text-red-800">
                        Potongan komisi efektif melebihi 80%. Harga jual aman tidak bisa dihitung; turunkan komisi channel ini.
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Menu yang Dipromosikan
                </label>
                <select
                  value={promoMenuId}
                  onChange={(e) => setPromoMenuId(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  {data.menus.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.item_type === 'bundle' ? '(Paket)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Channel Penjualan
                </label>
                <select
                  value={promoChannelId}
                  onChange={(e) => setPromoChannelId(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  {activeChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Komisi {formatPct(c.commission_pct)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Harga Jual Saat Ini (Rp)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  value={promoPriceOverride}
                  onChange={(e) => setPromoPriceOverride(e.target.value)}
                  placeholder="Contoh: 25000"
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />
                {!promoPriceOverride && (
                  <p className="mt-1 text-xs text-amber-700">
                    Menu ini belum punya harga tersimpan di channel ini. Isi manual atau terapkan di tab Simulator Channel.
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Rata-rata Penjualan Normal / Hari (porsi)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={baselineDailyQty}
                  onChange={(e) => setBaselineDailyQty(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="discount-slider"
                  className="text-xs font-semibold text-slate-700"
                >
                  Besaran Diskon Promo
                </label>
                <span className="rounded-lg bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-900">
                  {discountPct}%
                </span>
              </div>
              <input
                id="discount-slider"
                type="range"
                min={5}
                max={30}
                step={1}
                value={discountPct}
                onChange={(e) => setDiscountPct(Number(e.target.value))}
                className="h-3 w-full cursor-pointer accent-emerald-600"
              />
              <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                <span>5%</span>
                <span>15%</span>
                <span>30%</span>
              </div>
            </div>
          </section>

          {promoResult && !promoResult.feasible && (
            <section className="rounded-2xl border-2 border-red-400 bg-red-50 p-5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
                <div>
                  <h3 className="text-base font-extrabold text-red-900">
                    RUGI PER PORSI! Promo ini tidak bisa ditutup berapa pun volume penjualannya.
                  </h3>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-red-700">Margin Awal</span>
                      <p className="text-sm font-bold text-slate-900">
                        {formatRupiah(promoResult.baseMargin)}
                      </p>
                    </div>
                    <div>
                      <span className="text-red-700">Margin Saat Promo</span>
                      <p className="text-sm font-bold text-red-700">
                        {formatRupiah(promoResult.promoMargin)}
                      </p>
                    </div>
                    <div>
                      <span className="text-red-700">Penurunan / Porsi</span>
                      <p className="text-sm font-bold text-red-800">
                        -{formatRupiah(promoResult.marginDropPerUnit)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {promoResult && promoResult.feasible && (
            <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
              <div className="rounded-xl bg-emerald-50 p-4 text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Syarat Balik Untung Harian
                </p>
                <p className="mt-1 text-2xl font-extrabold text-emerald-900 sm:text-3xl">
                  +{promoResult.extraUnits ?? 0} porsi ekstra wajib/hari
                </p>
                <p className="mt-1 text-xs text-emerald-800">
                  Total minimal{' '}
                  <span className="font-bold">{promoResult.requiredTotalUnits ?? 0}</span>{' '}
                  porsi/hari (dari biasanya {Number(baselineDailyQty) || 0} porsi) agar untung harian tidak turun.
                </p>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Margin Awal / Porsi</p>
                  <p className="text-lg font-bold text-slate-900">
                    {formatRupiah(promoResult.baseMargin)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Margin Promo / Porsi</p>
                  <p className="text-lg font-bold text-emerald-700">
                    {formatRupiah(promoResult.promoMargin)}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs text-amber-800">Penurunan Margin / Unit</p>
                  <p className="text-lg font-bold text-amber-900">
                    -{formatRupiah(promoResult.marginDropPerUnit)}
                  </p>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
