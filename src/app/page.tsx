import Link from 'next/link';
import { LandingSimulator } from '@/components/LandingSimulator';

const FEATURES = [
  {
    title: 'Kuliner & Sembako',
    desc: 'Resep BOM untuk warung makan, plus hitung susut/pecah karung beras dan peti telur.',
  },
  {
    title: 'Radar Bahan Naik',
    desc: 'Begitu cabai atau telur naik, semua menu & paket terdampak langsung dihitung ulang.',
  },
  {
    title: 'Tutup Kas 30 Detik',
    desc: 'Tanpa input tiap pembeli. Cukup total uang masuk-keluar & salin estimasi kemarin.',
  },
  {
    title: 'Peta 4 Kuadran & BEP',
    desc: 'Tahu menu juara, capek doang, dan berapa porsi minimal biar sewa & gaji lunas.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-700 text-xs font-black text-white">
              RB
            </span>
            <span className="text-sm font-extrabold text-slate-900">
              Radar Anti-Boncos
            </span>
          </div>
          <Link
            href="/login"
            className="flex min-h-10 items-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Masuk
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <div className="grid items-start gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              TechComFest 2027 · Penjaga Margin UMKM
            </span>
            <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-4xl">
              Cegah warung rugi <span className="text-emerald-700">sebelum</span> barang terjual
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
              Aplikasi kasir cuma mencatat uang yang sudah hilang. Radar Anti-Boncos menghitung potongan ojol, susut sembako, dan lonjakan harga bahan supaya tiap transaksi tetap untung.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {FEATURES.map((f) => (
                <div
                  key={f.title}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5"
                >
                  <h3 className="text-sm font-bold text-slate-900">{f.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-600">{f.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7">
            <LandingSimulator />
          </div>
        </div>
      </main>
    </div>
  );
}
