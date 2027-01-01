export function formatRupiah(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const prefix = safe < 0 ? '-Rp' : 'Rp';
  return `${prefix}${Math.abs(safe).toLocaleString('id-ID')}`;
}

export function formatPct(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(digits).replace(/\.0$/, '')}%`;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function yesterdayIso(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - 1);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateId(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function buildWhatsappSummary(input: {
  storeName: string;
  businessMode: 'kuliner' | 'sembako';
  dateRangeLabel: string;
  omzet: number;
  labaKotor: number;
  labaBersih: number;
  waste: number;
  komisiOjol: number;
  bepText: string;
  spikedIngredients: Array<{ name: string; changePct: number }>;
}): string {
  const lines = [
    `*Laporan Radar Anti-Boncos*`,
    `Toko: ${input.storeName} (${input.businessMode === 'kuliner' ? 'Kuliner' : 'Sembako'})`,
    `Periode: ${input.dateRangeLabel}`,
    ``,
    `Omzet: ${formatRupiah(input.omzet)}`,
    `Laba Kotor: ${formatRupiah(input.labaKotor)}`,
    `Laba Bersih Riil: ${formatRupiah(input.labaBersih)}`,
    `Kebocoran Komisi: ${formatRupiah(input.komisiOjol)}`,
    `Waste / Susut: ${formatRupiah(input.waste)}`,
    `Target BEP Harian: ${input.bepText}`,
  ];

  if (input.spikedIngredients.length > 0) {
    lines.push(``);
    lines.push(`*Peringatan Bahan Naik:*`);
    for (const item of input.spikedIngredients) {
      lines.push(`- ${item.name}: +${formatPct(item.changePct)}`);
    }
  }

  return lines.join('\n');
}
