'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Layers,
  Lock,
  Pencil,
  Plus,
  Save,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  calcBundleMenuHpp,
  calcDailyFixedCost,
  calcEffectiveUnitCost,
  calcSingleMenuHpp,
} from '@/lib/boncos-engine';
import { formatRupiah } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/lib/store-context';
import type { Ingredient, Menu } from '@/lib/types';

type MenuTab = 'single' | 'bundle';

interface DraftRecipeRow {
  ingredient_id: string;
  qty_used: string;
}

interface DraftBundleRow {
  child_menu_id: string;
  qty: string;
}

export default function MenuPage() {
  const supabase = useMemo(() => createClient(), []);
  const { activeStore, data, dataLoading, refreshData, refreshStores } = useStore();

  const [tab, setTab] = useState<MenuTab>('single');

  const [rent, setRent] = useState('0');
  const [utility, setUtility] = useState('0');
  const [salary, setSalary] = useState('0');
  const [savingFixed, setSavingFixed] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [singleFormOpen, setSingleFormOpen] = useState(false);
  const [editingSingle, setEditingSingle] = useState<Menu | null>(null);
  const [sName, setSName] = useState('');
  const [sHiddenCost, setSHiddenCost] = useState('0');
  const [sTargetProfit, setSTargetProfit] = useState('5000');
  const [sAllowGramasi, setSAllowGramasi] = useState(true);
  const [sRecipes, setSRecipes] = useState<DraftRecipeRow[]>([]);
  const [savingSingle, setSavingSingle] = useState(false);
  const [confirmDeleteMenuId, setConfirmDeleteMenuId] = useState<string | null>(null);
  const [deletingMenuId, setDeletingMenuId] = useState<string | null>(null);

  const [bundleFormOpen, setBundleFormOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<Menu | null>(null);
  const [bName, setBName] = useState('');
  const [bHiddenCost, setBHiddenCost] = useState('0');
  const [bTargetProfit, setBTargetProfit] = useState('8000');
  const [bChildren, setBChildren] = useState<DraftBundleRow[]>([]);
  const [savingBundle, setSavingBundle] = useState(false);

  const isSembako = activeStore?.business_mode === 'sembako';

  useEffect(() => {
    if (!activeStore) return;
    setRent(String(activeStore.monthly_rent));
    setUtility(String(activeStore.monthly_utility));
    setSalary(String(activeStore.monthly_salary));
  }, [activeStore]);

  const ingredientMap = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const ing of data.ingredients) map.set(ing.id, ing);
    return map;
  }, [data.ingredients]);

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

  const singleMenus = useMemo(
    () => data.menus.filter((m) => m.item_type === 'single'),
    [data.menus],
  );

  const bundleMenus = useMemo(
    () => data.menus.filter((m) => m.item_type === 'bundle'),
    [data.menus],
  );

  const singleHppMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of singleMenus) {
      const items = data.recipeItems
        .filter((ri) => ri.menu_id === m.id)
        .map((ri) => ({
          qtyUsed: ri.qty_used,
          effectiveUnitCost: effectiveCostMap.get(ri.ingredient_id) ?? 0,
        }));
      try {
        map.set(m.id, calcSingleMenuHpp(items, m.hidden_cost));
      } catch {
        map.set(m.id, m.hidden_cost);
      }
    }
    return map;
  }, [data.recipeItems, effectiveCostMap, singleMenus]);

  const defaultChannel = useMemo(
    () => data.channels.find((c) => c.is_default) ?? data.channels[0] ?? null,
    [data.channels],
  );

  const defaultPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!defaultChannel) return map;
    for (const cp of data.channelPrices) {
      if (cp.channel_id === defaultChannel.id) {
        map.set(cp.menu_id, cp.selling_price);
      }
    }
    return map;
  }, [data.channelPrices, defaultChannel]);

  const liveDailyFixed = useMemo(() => {
    const r = Number(rent);
    const u = Number(utility);
    const s = Number(salary);
    if (
      !Number.isFinite(r) ||
      r < 0 ||
      !Number.isFinite(u) ||
      u < 0 ||
      !Number.isFinite(s) ||
      s < 0
    ) {
      return null;
    }
    try {
      return calcDailyFixedCost({
        monthlyRent: r,
        monthlyUtility: u,
        monthlySalary: s,
      });
    } catch {
      return null;
    }
  }, [rent, salary, utility]);

  const liveSingleHpp = useMemo(() => {
    const hidden = Number(sHiddenCost);
    if (!Number.isFinite(hidden) || hidden < 0) return null;
    const validRows = sRecipes
      .filter((r) => r.ingredient_id && Number(r.qty_used) > 0)
      .map((r) => ({
        qtyUsed: Number(r.qty_used),
        effectiveUnitCost: effectiveCostMap.get(r.ingredient_id) ?? 0,
      }));
    try {
      return calcSingleMenuHpp(validRows, hidden);
    } catch {
      return null;
    }
  }, [effectiveCostMap, sHiddenCost, sRecipes]);

  const liveBundleStats = useMemo(() => {
    const hidden = Number(bHiddenCost);
    if (!Number.isFinite(hidden) || hidden < 0) return null;
    const validChildren = bChildren.filter(
      (c) => c.child_menu_id && Number(c.qty) > 0,
    );
    try {
      const hpp = calcBundleMenuHpp(
        validChildren.map((c) => ({
          childType: 'single' as const,
          qty: Number(c.qty),
          childHpp: singleHppMap.get(c.child_menu_id) ?? 0,
        })),
        hidden,
      );
      const childrenDefaultTotal = validChildren.reduce((sum, c) => {
        const p = defaultPriceMap.get(c.child_menu_id) ?? 0;
        return sum + p * Number(c.qty);
      }, 0);
      const allChildrenPriced =
        validChildren.length > 0 &&
        validChildren.every((c) => defaultPriceMap.has(c.child_menu_id));
      return { hpp, childrenDefaultTotal, allChildrenPriced };
    } catch {
      return null;
    }
  }, [bChildren, bHiddenCost, defaultPriceMap, singleHppMap]);

  const handleSaveFixedCosts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;
    const r = Number(rent);
    const u = Number(utility);
    const s = Number(salary);
    if (
      !Number.isFinite(r) ||
      r < 0 ||
      !Number.isFinite(u) ||
      u < 0 ||
      !Number.isFinite(s) ||
      s < 0
    ) {
      setFeedback({ type: 'error', text: 'Biaya tetap tidak boleh negatif.' });
      return;
    }
    setSavingFixed(true);
    setFeedback(null);
    try {
      const { error: updErr } = await supabase
        .from('stores')
        .update({
          monthly_rent: r,
          monthly_utility: u,
          monthly_salary: s,
        })
        .eq('id', activeStore.id);
      if (updErr) throw updErr;
      await refreshStores();
      setFeedback({ type: 'success', text: 'Biaya tetap bulanan berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan biaya tetap.',
      });
    } finally {
      setSavingFixed(false);
    }
  };

  const openCreateSingle = () => {
    setEditingSingle(null);
    setSName('');
    setSHiddenCost('1000');
    setSTargetProfit('5000');
    setSAllowGramasi(!isSembako);
    setSRecipes(
      data.ingredients.length > 0
        ? [{ ingredient_id: data.ingredients[0].id, qty_used: '' }]
        : [],
    );
    setFeedback(null);
    setSingleFormOpen(true);
  };

  const openEditSingle = (m: Menu) => {
    setEditingSingle(m);
    setSName(m.name);
    setSHiddenCost(String(m.hidden_cost));
    setSTargetProfit(String(m.target_profit));
    setSAllowGramasi(isSembako ? false : m.allow_gramasi_reduction);
    const existing = data.recipeItems
      .filter((ri) => ri.menu_id === m.id)
      .map((ri) => ({
        ingredient_id: ri.ingredient_id,
        qty_used: String(ri.qty_used),
      }));
    setSRecipes(existing);
    setFeedback(null);
    setSingleFormOpen(true);
  };

  const closeSingleForm = () => {
    setSingleFormOpen(false);
    setEditingSingle(null);
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;
    const name = sName.trim();
    const hiddenCost = Number(sHiddenCost);
    const targetProfit = Number(sTargetProfit);
    if (!name) {
      setFeedback({ type: 'error', text: 'Nama menu wajib diisi.' });
      return;
    }
    if (!Number.isFinite(hiddenCost) || hiddenCost < 0) {
      setFeedback({ type: 'error', text: 'Biaya tersembunyi tidak boleh negatif.' });
      return;
    }
    if (!Number.isFinite(targetProfit) || targetProfit < 0) {
      setFeedback({ type: 'error', text: 'Target untung tidak boleh negatif.' });
      return;
    }

    const validRows = sRecipes
      .map((r) => ({ ingredient_id: r.ingredient_id, qty_used: Number(r.qty_used) }))
      .filter((r) => r.ingredient_id && Number.isFinite(r.qty_used) && r.qty_used > 0);

    const allowGramasi = isSembako ? false : sAllowGramasi;

    setSavingSingle(true);
    setFeedback(null);
    try {
      let menuId = editingSingle?.id ?? '';
      if (editingSingle) {
        const { error: updErr } = await supabase
          .from('menus')
          .update({
            name,
            hidden_cost: hiddenCost,
            target_profit: targetProfit,
            allow_gramasi_reduction: allowGramasi,
          })
          .eq('id', editingSingle.id)
          .eq('store_id', activeStore.id);
        if (updErr) throw updErr;

        const { error: delRecipeErr } = await supabase
          .from('recipe_items')
          .delete()
          .eq('menu_id', editingSingle.id);
        if (delRecipeErr) throw delRecipeErr;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('menus')
          .insert({
            store_id: activeStore.id,
            name,
            item_type: 'single',
            hidden_cost: hiddenCost,
            target_profit: targetProfit,
            allow_gramasi_reduction: allowGramasi,
            is_active: true,
          })
          .select('id')
          .single();
        if (insErr || !inserted) throw insErr ?? new Error('Gagal membuat menu.');
        menuId = inserted.id;
      }

      if (validRows.length > 0) {
        const merged = new Map<string, number>();
        for (const r of validRows) {
          merged.set(r.ingredient_id, (merged.get(r.ingredient_id) ?? 0) + r.qty_used);
        }
        const payload = Array.from(merged.entries()).map(([ingredient_id, qty_used]) => ({
          menu_id: menuId,
          ingredient_id,
          qty_used,
        }));
        const { error: insRecErr } = await supabase.from('recipe_items').insert(payload);
        if (insRecErr) throw insRecErr;
      }

      await refreshData();
      closeSingleForm();
      setFeedback({
        type: 'success',
        text: `Menu "${name}" berhasil ${editingSingle ? 'diperbarui' : 'ditambahkan'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan menu.',
      });
    } finally {
      setSavingSingle(false);
    }
  };

  const openCreateBundle = () => {
    setEditingBundle(null);
    setBName('');
    setBHiddenCost('1500');
    setBTargetProfit('8000');
    setBChildren(
      singleMenus.length >= 2
        ? [
            { child_menu_id: singleMenus[0].id, qty: '1' },
            { child_menu_id: singleMenus[1].id, qty: '1' },
          ]
        : [],
    );
    setFeedback(null);
    setBundleFormOpen(true);
  };

  const openEditBundle = (m: Menu) => {
    setEditingBundle(m);
    setBName(m.name);
    setBHiddenCost(String(m.hidden_cost));
    setBTargetProfit(String(m.target_profit));
    const existing = data.bundleItems
      .filter((bi) => bi.bundle_menu_id === m.id)
      .map((bi) => ({ child_menu_id: bi.child_menu_id, qty: String(bi.qty) }));
    setBChildren(existing);
    setFeedback(null);
    setBundleFormOpen(true);
  };

  const closeBundleForm = () => {
    setBundleFormOpen(false);
    setEditingBundle(null);
  };

  const handleSaveBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;
    const name = bName.trim();
    const hiddenCost = Number(bHiddenCost);
    const targetProfit = Number(bTargetProfit);
    if (!name) {
      setFeedback({ type: 'error', text: 'Nama paket wajib diisi.' });
      return;
    }

    const merged = new Map<string, number>();
    for (const row of bChildren) {
      const q = Number(row.qty);
      if (row.child_menu_id && Number.isFinite(q) && q > 0) {
        merged.set(row.child_menu_id, (merged.get(row.child_menu_id) ?? 0) + q);
      }
    }

    if (merged.size < 2) {
      setFeedback({
        type: 'error',
        text: 'Paket bundling minimal berisi 2 menu satuan yang berbeda.',
      });
      return;
    }

    setSavingBundle(true);
    setFeedback(null);
    try {
      let bundleId = editingBundle?.id ?? '';
      if (editingBundle) {
        const { error: updErr } = await supabase
          .from('menus')
          .update({
            name,
            hidden_cost: hiddenCost,
            target_profit: targetProfit,
            allow_gramasi_reduction: false,
          })
          .eq('id', editingBundle.id)
          .eq('store_id', activeStore.id);
        if (updErr) throw updErr;

        const { error: delErr } = await supabase
          .from('bundle_items')
          .delete()
          .eq('bundle_menu_id', editingBundle.id);
        if (delErr) throw delErr;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('menus')
          .insert({
            store_id: activeStore.id,
            name,
            item_type: 'bundle',
            hidden_cost: hiddenCost,
            target_profit: targetProfit,
            allow_gramasi_reduction: false,
            is_active: true,
          })
          .select('id')
          .single();
        if (insErr || !inserted) throw insErr ?? new Error('Gagal membuat paket.');
        bundleId = inserted.id;
      }

      const payload = Array.from(merged.entries()).map(([child_menu_id, qty]) => ({
        bundle_menu_id: bundleId,
        child_menu_id,
        qty,
      }));
      const { error: insBiErr } = await supabase.from('bundle_items').insert(payload);
      if (insBiErr) throw insBiErr;

      await refreshData();
      closeBundleForm();
      setFeedback({
        type: 'success',
        text: `Paket "${name}" berhasil ${editingBundle ? 'diperbarui' : 'ditambahkan'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan paket.',
      });
    } finally {
      setSavingBundle(false);
    }
  };

  const handleDeleteMenu = async (m: Menu) => {
    if (!activeStore) return;
    if (m.item_type === 'single') {
      const usedInBundles = data.bundleItems
        .filter((bi) => bi.child_menu_id === m.id)
        .map((bi) => bundleMenus.find((b) => b.id === bi.bundle_menu_id)?.name)
        .filter((n): n is string => Boolean(n));
      if (usedInBundles.length > 0) {
        setConfirmDeleteMenuId(null);
        setFeedback({
          type: 'error',
          text: `Menu "${m.name}" masih dipakai di paket: ${usedInBundles.join(', ')}. Hapus dari paket dulu.`,
        });
        return;
      }
    }

    setDeletingMenuId(m.id);
    setFeedback(null);
    try {
      const { error: delErr } = await supabase
        .from('menus')
        .delete()
        .eq('id', m.id)
        .eq('store_id', activeStore.id);
      if (delErr) throw delErr;
      setConfirmDeleteMenuId(null);
      await refreshData();
      setFeedback({ type: 'success', text: `"${m.name}" berhasil dihapus.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus menu.',
      });
    } finally {
      setDeletingMenuId(null);
    }
  };

  if (!activeStore) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">
          Pilih atau buat toko terlebih dahulu untuk mengelola menu dan resep.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 pb-6">
      <header>
        <h1 className="text-xl font-bold text-slate-900">Resep, Menu &amp; Paket</h1>
        <p className="text-sm text-slate-600">
          Susun modal per porsi dan biaya tetap harian supaya target jualan akurat.
        </p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Biaya Tetap Bulanan</h2>
            <p className="text-xs text-slate-500">
              Sewa tempat, listrik/gas tetap, dan gaji karyawan tetap per bulan.
            </p>
          </div>
          <div className="rounded-xl bg-emerald-50 px-3 py-1.5 text-left sm:text-right">
            <p className="text-[11px] font-medium text-emerald-700">Beban Tetap / Hari</p>
            <p className="text-sm font-bold text-emerald-900">
              {liveDailyFixed !== null ? formatRupiah(liveDailyFixed) : '-'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveFixedCosts} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Sewa / Bulan (Rp)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={rent}
              onChange={(e) => setRent(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Listrik &amp; Air (Rp)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={utility}
              onChange={(e) => setUtility(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Gaji Tetap (Rp)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={salary}
              onChange={(e) => setSalary(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={savingFixed}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4 shrink-0" />
              {savingFixed ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </section>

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
          onClick={() => setTab('single')}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition ${
            tab === 'single'
              ? 'bg-white text-emerald-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UtensilsCrossed className="h-4 w-4 shrink-0" />
          Menu Satuan ({singleMenus.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('bundle')}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition ${
            tab === 'bundle'
              ? 'bg-white text-emerald-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Layers className="h-4 w-4 shrink-0" />
          Paket Bundling ({bundleMenus.length})
        </button>
      </div>

      {tab === 'single' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-600">
              {data.ingredients.length === 0
                ? 'Tambahkan bahan di Master Bahan agar bisa dimasukkan ke resep.'
                : `${data.ingredients.length} bahan tersedia untuk dipilih di resep.`}
            </p>
            <button
              type="button"
              onClick={openCreateSingle}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4 shrink-0" />
              Tambah Menu Satuan
            </button>
          </div>

          {singleFormOpen && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {editingSingle ? `Edit Menu: ${editingSingle.name}` : 'Menu Satuan Baru'}
                </h3>
                <button
                  type="button"
                  onClick={closeSingleForm}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveSingle} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-1">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nama Menu
                    </label>
                    <input
                      type="text"
                      value={sName}
                      onChange={(e) => setSName(e.target.value)}
                      placeholder="Misal: Ayam Geprek"
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Biaya Tersembunyi (gas/bumbu/dus)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={sHiddenCost}
                      onChange={(e) => setSHiddenCost(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Target Untung Bersih (Rp)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={sTargetProfit}
                      onChange={(e) => setSTargetProfit(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                      required
                    />
                  </div>
                </div>

                <label
                  className={`flex items-start gap-3 rounded-xl border p-3 ${
                    isSembako
                      ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-80'
                      : 'cursor-pointer border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSembako ? false : sAllowGramasi}
                    disabled={isSembako}
                    onChange={(e) => setSAllowGramasi(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-emerald-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                      {isSembako && <Lock className="h-3.5 w-3.5 text-slate-500" />}
                      Boleh sarankan kurangi takaran (Opsi B Radar)
                    </div>
                    <p className="text-xs text-slate-500">
                      {isSembako
                        ? 'Tidak berlaku untuk timbangan baku sembako'
                        : 'Saat harga bahan naik tajam, Radar boleh menghitung penyesuaian gramasi.'}
                    </p>
                  </div>
                </label>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Komposisi Bahan Resep
                    </h4>
                    <button
                      type="button"
                      disabled={data.ingredients.length === 0}
                      onClick={() =>
                        setSRecipes((prev) => [
                          ...prev,
                          {
                            ingredient_id: data.ingredients[0]?.id ?? '',
                            qty_used: '',
                          },
                        ])
                      }
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Bahan
                    </button>
                  </div>

                  {data.ingredients.length === 0 ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                      Belum ada bahan di Master Bahan.{' '}
                      <Link href="/bahan" className="font-semibold underline">
                        Isi Master Bahan dulu
                      </Link>
                      .
                    </div>
                  ) : sRecipes.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500">
                      Belum ada bahan dipilih. HPP akan dihitung dari biaya tersembunyi saja.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {sRecipes.map((row, idx) => {
                        const ing = ingredientMap.get(row.ingredient_id);
                        const unitCost = effectiveCostMap.get(row.ingredient_id) ?? 0;
                        const rowCost =
                          Number(row.qty_used) > 0 ? Number(row.qty_used) * unitCost : 0;

                        return (
                          <div
                            key={`${idx}-${row.ingredient_id}`}
                            className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-12 sm:items-center"
                          >
                            <div className="sm:col-span-6">
                              <select
                                value={row.ingredient_id}
                                onChange={(e) =>
                                  setSRecipes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, ingredient_id: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                              >
                                {data.ingredients.map((option) => (
                                  <option key={option.id} value={option.id}>
                                    {option.name} ({option.base_unit})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex items-center gap-2 sm:col-span-3">
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0.001"
                                step="any"
                                value={row.qty_used}
                                onChange={(e) =>
                                  setSRecipes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, qty_used: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder="Takaran"
                                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                              />
                              <span className="w-10 shrink-0 text-xs font-medium text-slate-500">
                                {ing?.base_unit ?? ''}
                              </span>
                            </div>
                            <div className="flex items-center justify-between sm:col-span-3 sm:justify-end sm:gap-2">
                              <span className="text-xs font-semibold text-slate-700">
                                {formatRupiah(rowCost)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSRecipes((prev) => prev.filter((_, i) => i !== idx))
                                }
                                aria-label="Hapus baris bahan"
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-red-600 hover:bg-red-100"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-xs font-medium text-emerald-800">
                    HPP Final per Porsi (bahan efektif + biaya tersembunyi)
                  </p>
                  <p className="mt-0.5 text-lg font-bold text-emerald-900">
                    {liveSingleHpp !== null ? formatRupiah(liveSingleHpp) : '-'}
                  </p>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={closeSingleForm}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingSingle}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {savingSingle
                      ? 'Menyimpan...'
                      : editingSingle
                        ? 'Simpan Perubahan'
                        : 'Simpan Menu'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {dataLoading && singleMenus.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Memuat daftar menu...
            </div>
          ) : singleMenus.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <UtensilsCrossed className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                Belum ada menu satuan
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Buat menu pertama Anda untuk menghitung modal per porsi.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {singleMenus.map((m) => {
                const hpp = singleHppMap.get(m.id) ?? m.hidden_cost;
                const recipes = data.recipeItems.filter((ri) => ri.menu_id === m.id);
                const defPrice = defaultPriceMap.get(m.id);

                return (
                  <article
                    key={m.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900">{m.name}</h3>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            {recipes.length} bahan
                          </span>
                          {!m.allow_gramasi_reduction && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                              <Lock className="h-3 w-3" />
                              Takaran tetap
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                          <div>
                            <span className="text-slate-400">HPP Final</span>
                            <p className="text-sm font-bold text-emerald-700">
                              {formatRupiah(hpp)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Biaya tersembunyi</span>
                            <p className="font-semibold text-slate-800">
                              {formatRupiah(m.hidden_cost)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Target untung</span>
                            <p className="font-semibold text-slate-800">
                              {formatRupiah(m.target_profit)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">
                              Harga {defaultChannel?.name ?? 'Default'}
                            </span>
                            <p className="font-semibold text-slate-800">
                              {defPrice !== undefined ? formatRupiah(defPrice) : 'Belum diatur'}
                            </p>
                          </div>
                        </div>

                        {recipes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {recipes.map((ri) => {
                              const ing = ingredientMap.get(ri.ingredient_id);
                              return (
                                <span
                                  key={ri.id}
                                  className="rounded-lg bg-slate-50 px-2 py-1 text-[11px] text-slate-600 ring-1 ring-slate-200"
                                >
                                  {ing?.name ?? 'Bahan'}: {ri.qty_used} {ing?.base_unit ?? ''}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditSingle(m)}
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-4 w-4" />
                          Edit
                        </button>
                        {confirmDeleteMenuId === m.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteMenu(m)}
                              disabled={deletingMenuId === m.id}
                              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Yakin
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMenuId(null)}
                              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMenuId(m.id)}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-sm font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-4 w-4" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'bundle' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-600">
              Gabungkan minimal 2 menu satuan. HPP paket dihitung otomatis dari HPP anak.
            </p>
            <button
              type="button"
              onClick={openCreateBundle}
              disabled={singleMenus.length < 2}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4 shrink-0" />
              Tambah Paket Bundling
            </button>
          </div>

          {singleMenus.length < 2 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Minimal butuh 2 menu satuan dulu sebelum membuat paket bundling.
              </span>
            </div>
          )}

          {bundleFormOpen && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {editingBundle ? `Edit Paket: ${editingBundle.name}` : 'Paket Bundling Baru'}
                </h3>
                <button
                  type="button"
                  onClick={closeBundleForm}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveBundle} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nama Paket
                    </label>
                    <input
                      type="text"
                      value={bName}
                      onChange={(e) => setBName(e.target.value)}
                      placeholder="Misal: Paket Kenyang Berdua"
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Biaya Tambahan Paket (box/tas)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={bHiddenCost}
                      onChange={(e) => setBHiddenCost(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Target Untung Bersih (Rp)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={bTargetProfit}
                      onChange={(e) => setBTargetProfit(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Isi Menu Satuan (minimal 2 berbeda)
                    </h4>
                    <button
                      type="button"
                      onClick={() =>
                        setBChildren((prev) => [
                          ...prev,
                          { child_menu_id: singleMenus[0]?.id ?? '', qty: '1' },
                        ])
                      }
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Menu
                    </button>
                  </div>

                  <div className="space-y-2">
                    {bChildren.map((row, idx) => {
                      const childHpp = singleHppMap.get(row.child_menu_id) ?? 0;
                      const qty = Number(row.qty) > 0 ? Number(row.qty) : 0;
                      return (
                        <div
                          key={`${idx}-${row.child_menu_id}`}
                          className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-12 sm:items-center"
                        >
                          <div className="sm:col-span-6">
                            <select
                              value={row.child_menu_id}
                              onChange={(e) =>
                                setBChildren((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, child_menu_id: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                            >
                              {singleMenus.map((sm) => (
                                <option key={sm.id} value={sm.id}>
                                  {sm.name} (HPP {formatRupiah(singleHppMap.get(sm.id) ?? 0)})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-center gap-2 sm:col-span-3">
                            <span className="text-xs text-slate-500">Qty</span>
                            <input
                              type="number"
                              inputMode="numeric"
                              min="1"
                              step="1"
                              value={row.qty}
                              onChange={(e) =>
                                setBChildren((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, qty: e.target.value } : item,
                                  ),
                                )
                              }
                              className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                            />
                          </div>
                          <div className="flex items-center justify-between sm:col-span-3 sm:justify-end sm:gap-2">
                            <span className="text-xs font-semibold text-slate-700">
                              {formatRupiah(childHpp * qty)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setBChildren((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Hapus menu dari paket"
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-red-600 hover:bg-red-100"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {liveBundleStats && (
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-medium text-emerald-800">HPP Paket Final</p>
                      <p className="text-lg font-bold text-emerald-900">
                        {formatRupiah(liveBundleStats.hpp)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-emerald-800">
                        Total Harga Satuan Anak ({defaultChannel?.name ?? 'Default'})
                      </p>
                      <p className="text-lg font-bold text-slate-900">
                        {liveBundleStats.allChildrenPriced
                          ? formatRupiah(liveBundleStats.childrenDefaultTotal)
                          : 'Sebagian belum punya harga'}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={closeBundleForm}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingBundle}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {savingBundle
                      ? 'Menyimpan...'
                      : editingBundle
                        ? 'Simpan Perubahan'
                        : 'Simpan Paket'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {bundleMenus.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <Layers className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                Belum ada paket bundling
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Buat paket hemat untuk menaikkan nilai transaksi tanpa boncos.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {bundleMenus.map((b) => {
                const items = data.bundleItems.filter((bi) => bi.bundle_menu_id === b.id);
                let bundleHpp = b.hidden_cost;
                try {
                  bundleHpp = calcBundleMenuHpp(
                    items.map((bi) => ({
                      childType: 'single' as const,
                      qty: bi.qty,
                      childHpp: singleHppMap.get(bi.child_menu_id) ?? 0,
                    })),
                    b.hidden_cost,
                  );
                } catch {
                  bundleHpp = b.hidden_cost;
                }

                const bundleDefaultPrice = defaultPriceMap.get(b.id);
                const childrenDefaultSum = items.reduce(
                  (sum, bi) => sum + (defaultPriceMap.get(bi.child_menu_id) ?? 0) * bi.qty,
                  0,
                );
                const hasAllChildPrices =
                  items.length > 0 &&
                  items.every((bi) => defaultPriceMap.has(bi.child_menu_id));
                const priceDiff =
                  bundleDefaultPrice !== undefined && hasAllChildPrices
                    ? childrenDefaultSum - bundleDefaultPrice
                    : null;

                return (
                  <article
                    key={b.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900">{b.name}</h3>
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                            Paket Bundling
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {items.map((bi) => {
                            const child = singleMenus.find((sm) => sm.id === bi.child_menu_id);
                            return (
                              <span
                                key={bi.id}
                                className="rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200"
                              >
                                {bi.qty}× {child?.name ?? 'Menu'}
                              </span>
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                          <div>
                            <span className="text-slate-400">HPP Paket</span>
                            <p className="text-sm font-bold text-emerald-700">
                              {formatRupiah(bundleHpp)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">
                              Harga Paket ({defaultChannel?.name ?? 'Default'})
                            </span>
                            <p className="font-semibold text-slate-800">
                              {bundleDefaultPrice !== undefined
                                ? formatRupiah(bundleDefaultPrice)
                                : 'Belum diatur'}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Total Satuan Anak</span>
                            <p className="font-semibold text-slate-800">
                              {hasAllChildPrices
                                ? formatRupiah(childrenDefaultSum)
                                : 'Belum lengkap'}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Selisih Hemat</span>
                            <p
                              className={`font-semibold ${
                                priceDiff === null
                                  ? 'text-slate-500'
                                  : priceDiff > 0
                                    ? 'text-emerald-700'
                                    : priceDiff < 0
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                              }`}
                            >
                              {priceDiff === null
                                ? '-'
                                : priceDiff > 0
                                  ? `Hemat ${formatRupiah(priceDiff)}`
                                  : priceDiff < 0
                                    ? `Lebih mahal ${formatRupiah(Math.abs(priceDiff))}`
                                    : 'Sama'}
                            </p>
                          </div>
                        </div>

                        {bundleDefaultPrice === undefined && (
                          <Link
                            href="/simulator"
                            className="inline-flex text-xs font-semibold text-emerald-700 underline"
                          >
                            Atur harga jual paket di Simulator →
                          </Link>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditBundle(b)}
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-4 w-4" />
                          Edit
                        </button>
                        {confirmDeleteMenuId === b.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteMenu(b)}
                              disabled={deletingMenuId === b.id}
                              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Yakin
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMenuId(null)}
                              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMenuId(b.id)}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-sm font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-4 w-4" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
