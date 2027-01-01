import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST() {
  const email = process.env.DEMO_EMAIL?.trim();
  const password = process.env.DEMO_PASSWORD?.trim();

  if (!email || !password) {
    return NextResponse.json(
      { ok: false, reason: 'DEMO_ENV_NOT_SET' },
      { status: 200 },
    );
  }

  const supabase = await createServerSupabaseClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError) {
    return NextResponse.json(
      { ok: false, reason: signInError.message },
      { status: 401 },
    );
  }

  const { data: demoStores } = await supabase
    .from('stores')
    .select('id')
    .eq('is_demo', true)
    .limit(1);

  if (!demoStores || demoStores.length === 0) {
    await supabase.rpc('reset_demo_store');
  }

  return NextResponse.json({ ok: true });
}
