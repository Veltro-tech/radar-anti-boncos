import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const MAX_IMAGE_BYTES = 300 * 1024;
const DEMO_DAILY_LIMIT = 10;
const USER_DAILY_LIMIT = 30;

const quotaMap = new Map<string, number>();

interface GeminiParsedItem {
  raw_name: string;
  detected_price: number;
  matched_ingredient_id: string | null;
  confidence_score: number;
}

function getQuotaKey(userId: string): string {
  const day = new Date().toISOString().slice(0, 10);
  return `${userId}:${day}`;
}

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GEMINI_API_KEY belum dikonfigurasi di server.' },
      { status: 502 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Payload form-data tidak valid.' }, { status: 400 });
  }

  const file = formData.get('image');
  const storeId = String(formData.get('store_id') ?? '').trim();

  if (!(file instanceof File) || !storeId) {
    return NextResponse.json(
      { error: 'File gambar dan store_id wajib dikirim.' },
      { status: 400 },
    );
  }

  if (file.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      { error: 'Ukuran gambar melebihi batas 300KB.' },
      { status: 413 },
    );
  }

  const { data: store } = await supabase
    .from('stores')
    .select('id, is_demo')
    .eq('id', storeId)
    .single();

  if (!store) {
    return NextResponse.json({ error: 'Toko tidak ditemukan.' }, { status: 404 });
  }

  const limit = store.is_demo ? DEMO_DAILY_LIMIT : USER_DAILY_LIMIT;
  const key = getQuotaKey(user.id);
  const used = quotaMap.get(key) ?? 0;

  if (used >= limit) {
    return NextResponse.json(
      { error: 'Kuota scan struk harian sudah habis.', remaining_daily_quota: 0 },
      { status: 429 },
    );
  }

  const { data: ingredients } = await supabase
    .from('ingredients')
    .select('id, name, purchase_unit, current_price')
    .eq('store_id', storeId);

  const ingredientList = ingredients ?? [];
  const base64Image = Buffer.from(await file.arrayBuffer()).toString('base64');
  const mimeType = file.type || 'image/jpeg';

  const prompt = [
    'Kamu membaca foto nota/struk belanja pasar Indonesia.',
    'Cocokkan setiap barang belanja dengan daftar bahan toko ini (jika mirip):',
    JSON.stringify(
      ingredientList.map((ing) => ({
        id: ing.id,
        name: ing.name,
        purchase_unit: ing.purchase_unit,
      })),
    ),
    'Balas HANYA JSON valid tanpa markdown dengan format:',
    '{"items":[{"raw_name":"string","detected_price":number,"matched_ingredient_id":"uuid atau null","confidence_score":0..1}]}',
    'Harga harus angka bulat Rupiah (contoh: 72000). Jika nota tidak terbaca, balas {"items":[]}.',
  ].join('\n');

  let geminiRes: Response;
  try {
    geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64Image } },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      },
    );
  } catch {
    return NextResponse.json(
      { error: 'Koneksi ke AI pembaca nota timeout atau terputus.' },
      { status: 502 },
    );
  }

  if (!geminiRes.ok) {
    return NextResponse.json(
      { error: `AI pembaca nota gagal (${geminiRes.status}).` },
      { status: 502 },
    );
  }

  const payload = (await geminiRes.json().catch(() => null)) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  } | null;

  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{"items":[]}';
  let parsedItems: GeminiParsedItem[] = [];
  try {
    const parsed = JSON.parse(rawText) as { items?: GeminiParsedItem[] };
    parsedItems = Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return NextResponse.json(
      { error: 'Format jawaban AI tidak terbaca. Lanjut input manual.' },
      { status: 502 },
    );
  }

  quotaMap.set(key, used + 1);

  const byId = new Map(ingredientList.map((i) => [i.id, Number(i.current_price)]));
  const items = parsedItems.map((item) => {
    const matchedId =
      item.matched_ingredient_id && byId.has(item.matched_ingredient_id)
        ? item.matched_ingredient_id
        : null;
    const prevPrice = matchedId ? (byId.get(matchedId) ?? 0) : 0;
    const detectedPrice = Number.isFinite(Number(item.detected_price))
      ? Math.max(0, Math.round(Number(item.detected_price)))
      : 0;
    const changePct =
      matchedId && prevPrice > 0
        ? Math.round(((detectedPrice - prevPrice) / prevPrice) * 1000) / 10
        : 0;

    return {
      raw_name: String(item.raw_name ?? '').trim() || 'Item tidak bernama',
      detected_price: detectedPrice,
      matched_ingredient_id: matchedId,
      confidence_score: Math.min(1, Math.max(0, Number(item.confidence_score) || 0)),
      price_change_pct: changePct,
    };
  });

  return NextResponse.json({
    status: 'parsed',
    items,
    remaining_daily_quota: Math.max(0, limit - (used + 1)),
  });
}
