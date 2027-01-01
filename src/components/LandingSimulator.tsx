'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { calcChannelMargin, solveChannelPrices } from '@/lib/boncos-engine';
import { formatPct, formatRupiah } from '@/lib/format';

export function LandingSimulator() {
  const router = useRouter();
  const [priceInput, setPriceInput] = useState('15000');
  const [hppInput, setHppInput] = useState('10500');
  const [commissionInput, setCommissionInput] = useState('25');
  const [targetProfitInput, setTargetProfitInput] = useState('4875');
  const [demoLoading, setDemoLoading] = useState(false);

  const sellingPrice = Number(priceInput);
  const hpp = Number(hppInput);
  const commissionPct = Number(commissionInput);
  const targetProfit = Math.max(0, Number(targetProfitInput) || 0);

  const validationError =
    priceInput.trim() === '' || hppInput.trim() === '' || commissionInput.trim() === ''
      ? 'Lengkapi harga, modal, dan komisi.'
      : !Number.isFinite(sellingPrice) || sellingPrice < 0
        ? 'Harga jual tidak boleh negatif.'
        : !Number.isFinite(hpp) || hpp < 0
          ? 'Modal HPP tidak boleh negatif.'
          : !Number.isFinite(commissionPct) || commissionPct < 0
            ? 'Komisi tidak boleh negatif.'
            : commissionPct >= 80
              ? 'Komisi terlalu tinggi, maks 80%.'
              : null;

  const margin = validationError
    ? null
    : calcChannelMargin({
        sellingPrice,
        hpp,
        commissionPct,
        taxOnCommissionPct: 0,
        fixedFee: 0,
        extraPackagingCost: 0,
      });

  const safeSolved = validationError
    ? null
    : solveChannelPrices({
        hpp,
        targetProfit,
        channels: [
          {
            id: 'sim',
            name: 'Ojol',
            commissionPct,
            taxOnCommissionPct: 0,
            fixedFee: 0,
            extraPackagingCost: 0,
          },
        ],
      })[0];

  const isBoncos = margin !== null && (margin.netProfit < 0 || margin.marginPct < 10);

  async function handleDemoClick() {
    setDemoLoading(true);
    try {
      const res = await fetch('/api/demo/login', { method: 'POST' });
      const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (res.ok && body?.ok) {
        router.push('/dashboard');
        return;
      }
      router.push('/login?demo=1');
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
            Kalkulator Ojol 30 Detik
          </p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">
            Cek dulu, jangan sampai laris tapi boncos
          </h2>
        </div>
        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
          Tanpa Login
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Harga Jual (Rp)
          </label>
          <input
            type="number"
            min={0}
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Modal HPP (Rp)
          </label>
          <input
            type="number"
            min={0}
            value={hppInput}
            onChange={(e) => setHppInput(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Komisi Ojol (%)
          </label>
          <input
            type="number"
            min={0}
            max={80}
            value={commissionInput}
            onChange={(e) => setCommissionInput(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold focus:border-emerald-600 focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-3">
        <label className="mb-1 block text-xs font-medium text-slate-600">
          Target untung bersih per porsi (Rp):{' '}
          <strong className="text-slate-900">{formatRupiah(targetProfit)}</strong>
        </label>
        <input
          type="range"
          min={1000}
          max={15000}
          step={125}
          value={targetProfit}
          onChange={(e) => setTargetProfitInput(e.target.value)}
          className="h-2 w-full accent-emerald-700"
        />
      </div>

      {validationError ? (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {validationError}
        </div>
      ) : (
        margin && (
          <div
            className={`mt-4 rounded-2xl border p-4 ${
              isBoncos
                ? 'border-red-200 bg-red-50 text-red-950'
                : 'border-emerald-200 bg-emerald-50 text-emerald-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                  isBoncos ? 'bg-red-600 text-white' : 'bg-emerald-700 text-white'
                }`}
              >
                {margin.netProfit < 0
                  ? 'RUGI PER PORSI!'
                  : isBoncos
                    ? 'AWAS BONCOS!'
                    : 'MARGIN AMAN'}
              </span>
              <span className="text-xs font-semibold opacity-80">
                Margin bersih: {formatPct(margin.marginPct)}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-white/80 p-3">
                <div className="text-xs text-slate-500">Potongan Komisi</div>
                <div className="mt-0.5 text-base font-bold text-red-700">
                  -{formatRupiah(margin.commissionAmount)}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 p-3">
                <div className="text-xs text-slate-500">Laba Bersih / Porsi</div>
                <div
                  className={`mt-0.5 text-base font-bold ${
                    margin.netProfit < 0 ? 'text-red-700' : 'text-emerald-800'
                  }`}
                >
                  {formatRupiah(margin.netProfit)}
                </div>
              </div>
            </div>

            {safeSolved?.valid && safeSolved.safePrice !== null && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">
                    Rekomendasi Harga Aman
                  </div>
                  <div className="text-lg font-extrabold text-slate-900">
                    {formatRupiah(safeSolved.safePrice)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPriceInput(String(safeSolved.safePrice))}
                  className="min-h-11 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Pakai Harga Aman
                </button>
              </div>
            )}
          </div>
        )
      )}

      <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => void handleDemoClick()}
          disabled={demoLoading}
          className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {demoLoading ? 'Membuka Demo...' : 'Coba Demo 1-Klik'}
        </button>
        <Link
          href="/login"
          className="flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Simpan ke Tokoku
        </Link>
      </div>
    </div>
  );
}
