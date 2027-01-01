'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useStore } from '@/lib/store-context';
import { OnboardingWizard } from '@/components/OnboardingWizard';
import type { BusinessMode } from '@/lib/types';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Beranda', short: 'BEP' },
  { href: '/bahan', label: 'Bahan', short: 'Bhn' },
  { href: '/menu', label: 'Menu', short: 'Menu' },
  { href: '/simulator', label: 'Simulasi', short: 'Sim' },
  { href: '/tutup-kas', label: 'Tutup Kas', short: 'Kas' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    stores,
    activeStore,
    loading,
    spikedCount,
    selectStore,
    createStore,
    resetDemoStores,
    signOut,
  } = useStore();

  const [resetting, setResetting] = useState(false);
  const [showNewStore, setShowNewStore] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMode, setNewMode] = useState<BusinessMode>('kuliner');
  const [toast, setToast] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-slate-100" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Belum Masuk Akun</h1>
          <p className="mt-1 text-sm text-slate-600">
            Silakan login dulu untuk membuka dashboard dan menyimpan data tokomu.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <Link
              href="/login"
              className="flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Masuk / Daftar
            </Link>
            <Link
              href="/"
              className="flex min-h-11 items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Kembali ke Kalkulator Gratis
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!activeStore) {
    return (
      <div className="min-h-screen bg-slate-50">
        <header className="no-print flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <span className="text-sm font-bold text-emerald-800">Radar Anti-Boncos</span>
          <button
            type="button"
            onClick={async () => {
              await signOut();
              router.push('/');
            }}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            Keluar
          </button>
        </header>
        <OnboardingWizard />
      </div>
    );
  }

  const otherDemoStore = stores.find(
    (s) => s.is_demo && s.id !== activeStore.id,
  );

  async function handleResetDemo() {
    setResetting(true);
    const ok = await resetDemoStores();
    setResetting(false);
    setToast(ok ? 'Data demo berhasil dikembalikan ke awal.' : 'Gagal mereset data demo.');
    setTimeout(() => setToast(null), 3000);
  }

  async function handleCreateStore(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = await createStore({
      name: newName.trim(),
      business_mode: newMode,
      monthly_rent: newMode === 'kuliner' ? 2000000 : 1500000,
      monthly_utility: 500000,
      monthly_salary: 1000000,
    });
    if (created) {
      setNewName('');
      setShowNewStore(false);
      setToast(`Toko "${created.name}" siap dipakai.`);
      setTimeout(() => setToast(null), 3000);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {activeStore.is_demo && (
        <div className="no-print border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              Mode Demo ({activeStore.business_mode === 'kuliner' ? 'Kuliner' : 'Sembako'})
            </span>
            <div className="flex items-center gap-2">
              {otherDemoStore && (
                <button
                  type="button"
                  onClick={() => selectStore(otherDemoStore.id)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Ganti ke {otherDemoStore.business_mode === 'kuliner' ? 'Kuliner' : 'Sembako'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleResetDemo()}
                disabled={resetting}
                className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {resetting ? 'Mereset...' : 'Reset Data Demo'}
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <select
              aria-label="Pilih toko aktif"
              value={activeStore.id}
              onChange={(e) => selectStore(e.target.value)}
              className="min-h-10 max-w-[180px] truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-sm font-semibold text-slate-900 sm:max-w-xs"
            >
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name} ({store.business_mode === 'kuliner' ? 'Kuliner' : 'Sembako'})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNewStore((v) => !v)}
              className="flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + Toko
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/radar"
              className={`relative flex min-h-10 items-center rounded-xl px-2.5 text-xs font-semibold ${
                pathname === '/radar'
                  ? 'bg-red-600 text-white'
                  : spikedCount > 0
                    ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              Radar
              {spikedCount > 0 && (
                <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {spikedCount}
                </span>
              )}
            </Link>
            <span className="hidden rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 sm:inline-block">
              Pro Preview
            </span>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                router.push('/');
              }}
              className="min-h-10 px-2 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              Keluar
            </button>
          </div>
        </div>

        {showNewStore && (
          <form
            onSubmit={(e) => void handleCreateStore(e)}
            className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2.5"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama toko baru"
              className="min-h-10 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
            <select
              value={newMode}
              onChange={(e) => setNewMode(e.target.value as BusinessMode)}
              className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="kuliner">Kuliner</option>
              <option value="sembako">Sembako</option>
            </select>
            <button
              type="submit"
              className="min-h-10 rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white"
            >
              Simpan
            </button>
          </form>
        )}
      </header>

      {toast && (
        <div className="no-print fixed right-4 top-20 z-40 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-5xl px-3 py-4 sm:px-4">{children}</main>

      <nav className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto grid max-w-5xl grid-cols-5">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-14 flex-col items-center justify-center px-1 text-[11px] font-semibold transition ${
                  active ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span
                  className={`mb-0.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.short}
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
