'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Package,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { calcEffectiveUnitCost } from '@/lib/boncos-engine';
import { formatPct, formatRupiah } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/lib/store-context';
import type { BusinessMode, Ingredient } from '@/lib/types';

const PURCHASE_UNITS = ['kg', 'karung', 'peti', 'liter', 'paket'] as const;
const BASE_UNITS = ['gr', 'kg', 'ml', 'pcs', 'gelas'] as const;

interface IngredientTemplate {
  name: string;
  purchase_unit: string;
  base_unit: string;
  conversion_factor: number;
  current_price: number;
  shrinkage_pct: number;
}

const TEMPLATES: Record<BusinessMode, IngredientTemplate[]> = {
  kuliner: [
    {
      name: 'Ayam Fillet',
      purchase_unit: 'kg',
      base_unit: 'gr',
      conversion_factor: 1000,
      current_price: 42000,
      shrinkage_pct: 10,
    },
    {
      name: 'Beras',
      purchase_unit: 'karung',
      base_unit: 'gr',
      conversion_factor: 5000,
      current_price: 75000,
      shrinkage_pct: 2,
    },
    {
      name: 'Cabai Rawit Merah',
      purchase_unit: 'kg',
      base_unit: 'gr',
      conversion_factor: 1000,
      current_price: 60000,
      shrinkage_pct: 12,
    },
    {
      name: 'Minyak Goreng',
      purchase_unit: 'liter',
      base_unit: 'ml',
      conversion_factor: 1000,
      current_price: 18000,
      shrinkage_pct: 3,
    },
  ],
  sembako: [
    {
      name: 'Beras Premium Karung 50kg',
      purchase_unit: 'karung',
      base_unit: 'kg',
      conversion_factor: 50,
      current_price: 720000,
      shrinkage_pct: 2,
    },
    {
      name: 'Telur Ayam Peti 15kg',
      purchase_unit: 'peti',
      base_unit: 'kg',
      conversion_factor: 15,
      current_price: 390000,
      shrinkage_pct: 4,
    },
    {
      name: 'Minyak Goreng Dus 12L',
      purchase_unit: 'paket',
      base_unit: 'kg',
      conversion_factor: 12,
      current_price: 210000,
      shrinkage_pct: 1,
    },
  ],
};

interface FormState {
  name: string;
  purchase_unit: string;
  base_unit: string;
  conversion_factor: string;
  current_price: string;
  shrinkage_pct: string;
}

const DEFAULT_FORM: FormState = {
  name: '',
  purchase_unit: 'kg',
  base_unit: 'gr',
  conversion_factor: '1000',
  current_price: '',
  shrinkage_pct: '0',
};

export default function BahanPage() {
  const supabase = useMemo(() => createClient(), []);
  const { activeStore, data, dataLoading, refreshData } = useStore();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [spikeBanner, setSpikeBanner] = useState<{
    name: string;
    changePct: number;
  } | null>(null);
  const [blockedDelete, setBlockedDelete] = useState<{
    ingredientName: string;
    menuNames: string[];
  } | null>(null);

  const menuNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of data.menus) map.set(m.id, m.name);
    return map;
  }, [data.menus]);

  const usageMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ri of data.recipeItems) {
      const mName = menuNameMap.get(ri.menu_id);
      if (!mName) continue;
      const list = map.get(ri.ingredient_id) ?? [];
      if (!list.includes(mName)) list.push(mName);
      map.set(ri.ingredient_id, list);
    }
    return map;
  }, [data.recipeItems, menuNameMap]);

  const liveEffectiveCost = useMemo(() => {
    const price = Number(form.current_price);
    const factor = Number(form.conversion_factor);
    const shrink = Number(form.shrinkage_pct);
    if (
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(factor) ||
      factor <= 0 ||
      !Number.isFinite(shrink) ||
      shrink < 0 ||
      shrink > 40
    ) {
      return null;
    }
    try {
      return calcEffectiveUnitCost({
        currentPrice: price,
        conversionFactor: factor,
        shrinkagePct: shrink,
      });
    } catch {
      return null;
    }
  }, [form.conversion_factor, form.current_price, form.shrinkage_pct]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...DEFAULT_FORM,
      purchase_unit: activeStore?.business_mode === 'sembako' ? 'karung' : 'kg',
      base_unit: activeStore?.business_mode === 'sembako' ? 'kg' : 'gr',
      conversion_factor: activeStore?.business_mode === 'sembako' ? '50' : '1000',
    });
    setFeedback(null);
    setBlockedDelete(null);
    setFormOpen(true);
  };

  const openEdit = (ing: Ingredient) => {
    setEditing(ing);
    setForm({
      name: ing.name,
      purchase_unit: ing.purchase_unit,
      base_unit: ing.base_unit,
      conversion_factor: String(ing.conversion_factor),
      current_price: String(ing.current_price),
      shrinkage_pct: String(ing.shrinkage_pct),
    });
    setFeedback(null);
    setBlockedDelete(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
    setForm(DEFAULT_FORM);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;

    const name = form.name.trim();
    const conversionFactor = Number(form.conversion_factor);
    const currentPrice = Number(form.current_price);
    const shrinkagePct = Number(form.shrinkage_pct);

    if (!name) {
      setFeedback({ type: 'error', text: 'Nama bahan wajib diisi.' });
      return;
    }
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
      setFeedback({ type: 'error', text: 'Isi per kemasan harus lebih dari 0.' });
      return;
    }
    if (!Number.isFinite(currentPrice) || currentPrice < 0) {
      setFeedback({ type: 'error', text: 'Harga beli tidak boleh negatif.' });
      return;
    }
    if (!Number.isFinite(shrinkagePct) || shrinkagePct < 0 || shrinkagePct > 40) {
      setFeedback({ type: 'error', text: 'Susut wajib di antara 0% sampai 40%.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    setSpikeBanner(null);

    try {
      if (editing) {
        const oldPrice = editing.current_price;
        const priceChanged = currentPrice !== oldPrice;
        const nextPrevPrice = priceChanged ? oldPrice : editing.prev_price;

        const { error: updErr } = await supabase
          .from('ingredients')
          .update({
            name,
            purchase_unit: form.purchase_unit,
            base_unit: form.base_unit,
            conversion_factor: conversionFactor,
            current_price: currentPrice,
            prev_price: nextPrevPrice,
            shrinkage_pct: shrinkagePct,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editing.id)
          .eq('store_id', activeStore.id);

        if (updErr) throw updErr;

        await refreshData();
        closeForm();

        if (oldPrice > 0 && (currentPrice - oldPrice) / oldPrice >= 0.05) {
          const pct = ((currentPrice - oldPrice) / oldPrice) * 100;
          setSpikeBanner({ name, changePct: pct });
        }
        setFeedback({ type: 'success', text: `Bahan "${name}" berhasil diperbarui.` });
      } else {
        const { error: insErr } = await supabase.from('ingredients').insert({
          store_id: activeStore.id,
          name,
          purchase_unit: form.purchase_unit,
          base_unit: form.base_unit,
          conversion_factor: conversionFactor,
          current_price: currentPrice,
          prev_price: null,
          shrinkage_pct: shrinkagePct,
        });

        if (insErr) throw insErr;

        await refreshData();
        closeForm();
        setFeedback({ type: 'success', text: `Bahan "${name}" berhasil ditambahkan.` });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan bahan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleApplyTemplate = async () => {
    if (!activeStore) return;
    setTemplateBusy(true);
    setFeedback(null);
    setBlockedDelete(null);

    try {
      const existingNames = new Set(
        data.ingredients.map((i) => i.name.trim().toLowerCase()),
      );
      const candidates = TEMPLATES[activeStore.business_mode].filter(
        (item) => !existingNames.has(item.name.trim().toLowerCase()),
      );

      if (candidates.length === 0) {
        setFeedback({
          type: 'success',
          text: 'Semua bahan template sudah ada di toko ini.',
        });
        return;
      }

      const payload = candidates.map((item) => ({
        store_id: activeStore.id,
        ...item,
        prev_price: null,
      }));

      const { error: insErr } = await supabase.from('ingredients').insert(payload);
      if (insErr) throw insErr;

      await refreshData();
      setFeedback({
        type: 'success',
        text: `${candidates.length} bahan template berhasil ditambahkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat template bahan.',
      });
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleRequestDelete = (ing: Ingredient) => {
    setFeedback(null);
    const usedBy = usageMap.get(ing.id) ?? [];
    if (usedBy.length > 0) {
      setConfirmDeleteId(null);
      setBlockedDelete({ ingredientName: ing.name, menuNames: usedBy });
      return;
    }
    setBlockedDelete(null);
    setConfirmDeleteId(ing.id);
  };

  const handleConfirmDelete = async (ing: Ingredient) => {
    if (!activeStore) return;
    const usedBy = usageMap.get(ing.id) ?? [];
    if (usedBy.length > 0) {
      setConfirmDeleteId(null);
      setBlockedDelete({ ingredientName: ing.name, menuNames: usedBy });
      return;
    }

    setDeletingId(ing.id);
    setFeedback(null);
    try {
      const { error: delErr } = await supabase
        .from('ingredients')
        .delete()
        .eq('id', ing.id)
        .eq('store_id', activeStore.id);
      if (delErr) throw delErr;
      setConfirmDeleteId(null);
      await refreshData();
      setFeedback({ type: 'success', text: `Bahan "${ing.name}" berhasil dihapus.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus bahan.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  if (!activeStore) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">
          Pilih atau buat toko terlebih dahulu untuk mengelola bahan baku.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 pb-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Master Bahan</h1>
          <p className="text-sm text-slate-600">
            Catat harga beli, konversi kemasan, dan susut bahan agar HPP tidak meleset.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={handleApplyTemplate}
            disabled={templateBusy || dataLoading}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            {templateBusy
              ? 'Menambahkan...'
              : `Template Cepat (${activeStore.business_mode === 'kuliner' ? 'Kuliner' : 'Sembako'})`}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4 shrink-0" />
            Tambah Bahan
          </button>
        </div>
      </header>

      {spikeBanner && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                Harga {spikeBanner.name} naik {formatPct(spikeBanner.changePct)}!
              </p>
              <p className="text-xs text-amber-800">
                Kenaikan 5% atau lebih bisa menggerus untung menu. Cek dampak HPP di Radar.
              </p>
            </div>
          </div>
          <Link
            href="/radar"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white transition hover:bg-amber-700"
          >
            Buka Radar Bahan Naik
          </Link>
        </div>
      )}

      {blockedDelete && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <p className="text-sm font-semibold text-red-900">
                  Tidak bisa menghapus &quot;{blockedDelete.ingredientName}&quot;
                </p>
                <p className="mt-1 text-xs text-red-800">
                  Bahan ini masih dipakai di resep menu berikut. Ganti atau hapus bahannya dari menu dulu:
                </p>
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs font-medium text-red-900">
                  {blockedDelete.menuNames.map((mName) => (
                    <li key={mName}>{mName}</li>
                  ))}
                </ul>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBlockedDelete(null)}
              aria-label="Tutup peringatan"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-red-700 hover:bg-red-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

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

      {formOpen && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              {editing ? `Edit Bahan: ${editing.name}` : 'Tambah Bahan Baru'}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              aria-label="Tutup form"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Bahan
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Misal: Ayam Fillet, Beras Premium"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Satuan Beli
                </label>
                <select
                  value={form.purchase_unit}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, purchase_unit: e.target.value }))
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                >
                  {PURCHASE_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Satuan Pakai (di resep)
                </label>
                <select
                  value={form.base_unit}
                  onChange={(e) => setForm((f) => ({ ...f, base_unit: e.target.value }))}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                >
                  {BASE_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Isi per 1 {form.purchase_unit} ({form.base_unit})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="any"
                  value={form.conversion_factor}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, conversion_factor: e.target.value }))
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Harga Beli per {form.purchase_unit} (Rp)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="any"
                  value={form.current_price}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, current_price: e.target.value }))
                  }
                  placeholder="42000"
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Susut (%) (0–40)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="40"
                  step="0.5"
                  value={form.shrinkage_pct}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, shrinkage_pct: e.target.value }))
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  required
                />
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-xs font-medium text-emerald-800">
                Harga Efektif per Satuan Pakai (sudah hitung susut)
              </p>
              <p className="mt-0.5 text-lg font-bold text-emerald-900">
                {liveEffectiveCost !== null
                  ? `${formatRupiah(liveEffectiveCost)} / ${form.base_unit}`
                  : '-'}
              </p>
              {editing && (
                <p className="mt-1 text-xs text-emerald-700">
                  Harga beli sebelumnya: {formatRupiah(editing.current_price)} /{' '}
                  {editing.purchase_unit}
                </p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeForm}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Bahan'}
              </button>
            </div>
          </form>
        </section>
      )}

      {dataLoading && data.ingredients.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Memuat daftar bahan...
        </div>
      ) : data.ingredients.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">
            Belum ada bahan baku
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Pakai tombol Template Cepat di atas atau tambah bahan satu per satu.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {data.ingredients.map((ing) => {
            let effectiveCost = 0;
            try {
              effectiveCost = calcEffectiveUnitCost({
                currentPrice: ing.current_price,
                conversionFactor: ing.conversion_factor,
                shrinkagePct: ing.shrinkage_pct,
              });
            } catch {
              effectiveCost = 0;
            }
            const usedBy = usageMap.get(ing.id) ?? [];
            const changePct =
              ing.prev_price !== null && ing.prev_price > 0
                ? ((ing.current_price - ing.prev_price) / ing.prev_price) * 100
                : 0;
            const isSpiked = changePct >= 5;

            return (
              <article
                key={ing.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{ing.name}</h3>
                      {isSpiked && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                          <AlertTriangle className="h-3 w-3" />
                          Naik {formatPct(changePct)}
                        </span>
                      )}
                      {usedBy.length > 0 && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          Dipakai {usedBy.length} menu
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 text-xs text-slate-600 sm:grid-cols-4">
                      <div>
                        <span className="text-slate-400">Harga beli</span>
                        <p className="font-semibold text-slate-800">
                          {formatRupiah(ing.current_price)} / {ing.purchase_unit}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Konversi</span>
                        <p className="font-semibold text-slate-800">
                          1 {ing.purchase_unit} = {ing.conversion_factor} {ing.base_unit}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Susut</span>
                        <p className="font-semibold text-slate-800">
                          {formatPct(ing.shrinkage_pct)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Harga efektif</span>
                        <p className="font-bold text-emerald-700">
                          {formatRupiah(effectiveCost)} / {ing.base_unit}
                        </p>
                      </div>
                    </div>

                    {ing.prev_price !== null && (
                      <p className="text-xs text-slate-500">
                        Harga lama: {formatRupiah(ing.prev_price)} / {ing.purchase_unit}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(ing)}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-4 w-4" />
                      Edit
                    </button>
                    {confirmDeleteId === ing.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(ing)}
                          disabled={deletingId === ing.id}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {deletingId === ing.id ? 'Hapus...' : 'Yakin Hapus'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(ing)}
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
  );
}
