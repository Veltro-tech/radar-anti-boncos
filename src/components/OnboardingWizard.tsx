'use client';

import { useState } from 'react';
import { useStore } from '@/lib/store-context';
import type { BusinessMode } from '@/lib/types';
import { formatRupiah } from '@/lib/format';
import { calcDailyFixedCost } from '@/lib/boncos-engine';

export function OnboardingWizard() {
  const { createStore, resetDemoStores, error } = useStore();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<BusinessMode>('kuliner');
  const [rent, setRent] = useState('1500000');
  const [utility, setUtility] = useState('500000');
  const [salary, setSalary] = useState('1500000');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const monthlyRent = Math.max(0, Number(rent) || 0);
  const monthlyUtility = Math.max(0, Number(utility) || 0);
  const monthlySalary = Math.max(0, Number(salary) || 0);
  const dailyFixed = calcDailyFixedCost({ monthlyRent, monthlyUtility, monthlySalary });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await createStore({
        name: name.trim(),
        business_mode: mode,
        monthly_rent: monthlyRent,
        monthly_utility: monthlyUtility,
        monthly_salary: monthlySalary,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLoadDemo() {
    setDemoLoading(true);
    try {
      await resetDemoStores();
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          Langkah Awal
        </span>
        <h1 className="mt-3 text-xl font-bold text-slate-900">
          Siapkan Toko Pertamamu
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Pilih jenis usaha supaya rumus susut, channel jual, dan penjaga margin langsung pas.
        </p>

        <button
          type="button"
          onClick={() => void handleLoadDemo()}
          disabled={demoLoading}
          className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
        >
          {demoLoading ? 'Memuat data demo...' : 'Muat 2 Toko Demo Instan (Kuliner & Sembako)'}
        </button>

        <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
          <div className="h-px flex-1 bg-slate-200" />
          <span>atau buat toko sendiri</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Usaha
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={mode === 'kuliner' ? 'Contoh: Ayam Geprek Barokah' : 'Contoh: Toko Beras Maju'}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Jenis Usaha
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('kuliner')}
                className={`min-h-11 rounded-xl border px-3 py-2 text-left text-xs font-semibold ${
                  mode === 'kuliner'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <div className="text-sm font-bold">Kuliner</div>
                <div className="font-normal opacity-80">Resep BOM & Ojol</div>
              </button>
              <button
                type="button"
                onClick={() => setMode('sembako')}
                className={`min-h-11 rounded-xl border px-3 py-2 text-left text-xs font-semibold ${
                  mode === 'sembako'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <div className="text-sm font-bold">Sembako</div>
                <div className="font-normal opacity-80">Karung/Peti & Susut</div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Sewa / bln
              </label>
              <input
                type="number"
                min={0}
                value={rent}
                onChange={(e) => setRent(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Listrik & Gas / bln
              </label>
              <input
                type="number"
                min={0}
                value={utility}
                onChange={(e) => setUtility(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Gaji / bln
              </label>
              <input
                type="number"
                min={0}
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-700">
            Beban tetap harian otomatis: <strong>{formatRupiah(dailyFixed)} / hari</strong>
          </div>

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
          )}

          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="min-h-11 w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Buat Toko & Mulai Pakai'}
          </button>
        </form>
      </div>
    </div>
  );
}
