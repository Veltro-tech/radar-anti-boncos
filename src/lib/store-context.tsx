'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import {
  DEFAULT_CHANNELS,
  type ActiveStoreData,
  type BusinessMode,
  type BundleItem,
  type DailyClosing,
  type Ingredient,
  type Menu,
  type MenuChannelPrice,
  type MenuSalesDaily,
  type RecipeItem,
  type Store,
  type StoreChannel,
} from '@/lib/types';

interface CreateStoreInput {
  name: string;
  business_mode: BusinessMode;
  monthly_rent: number;
  monthly_utility: number;
  monthly_salary: number;
}

interface StoreContextValue {
  user: User | null;
  stores: Store[];
  activeStore: Store | null;
  data: ActiveStoreData;
  loading: boolean;
  dataLoading: boolean;
  error: string | null;
  spikedCount: number;
  selectStore: (storeId: string) => void;
  refreshData: () => Promise<void>;
  refreshStores: () => Promise<void>;
  createStore: (input: CreateStoreInput) => Promise<Store | null>;
  resetDemoStores: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

const EMPTY_DATA: ActiveStoreData = {
  channels: [],
  ingredients: [],
  menus: [],
  recipeItems: [],
  bundleItems: [],
  channelPrices: [],
  closings: [],
  sales: [],
};

const StoreContext = createContext<StoreContextValue | null>(null);
const ACTIVE_STORE_KEY = 'rab_active_store_id';

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [data, setData] = useState<ActiveStoreData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStoreData = useCallback(
    async (storeId: string) => {
      setDataLoading(true);
      setError(null);
      try {
        const [chRes, ingRes, menuRes, clRes] = await Promise.all([
          supabase.from('store_channels').select('*').eq('store_id', storeId).order('is_default', { ascending: false }).order('name'),
          supabase.from('ingredients').select('*').eq('store_id', storeId).order('name'),
          supabase.from('menus').select('*').eq('store_id', storeId).order('item_type').order('name'),
          supabase.from('daily_closings').select('*').eq('store_id', storeId).order('closing_date', { ascending: false }),
        ]);

        const firstErr = chRes.error ?? ingRes.error ?? menuRes.error ?? clRes.error;
        if (firstErr) throw firstErr;

        const channels = (chRes.data ?? []).map((c) => ({
          ...c,
          commission_pct: Number(c.commission_pct),
          tax_on_commission_pct: Number(c.tax_on_commission_pct),
          fixed_fee: Number(c.fixed_fee),
          extra_packaging_cost: Number(c.extra_packaging_cost),
        })) as StoreChannel[];

        const ingredients = (ingRes.data ?? []).map((i) => ({
          ...i,
          conversion_factor: Number(i.conversion_factor),
          current_price: Number(i.current_price),
          prev_price: i.prev_price === null ? null : Number(i.prev_price),
          shrinkage_pct: Number(i.shrinkage_pct),
        })) as Ingredient[];

        const menus = (menuRes.data ?? []).map((m) => ({
          ...m,
          hidden_cost: Number(m.hidden_cost),
          target_profit: Number(m.target_profit),
        })) as Menu[];

        const closings = (clRes.data ?? []).map((cl) => ({
          ...cl,
          cash_in: Number(cl.cash_in),
          qris_in: Number(cl.qris_in),
          ojol_net_in: Number(cl.ojol_net_in),
          purchase_spend: Number(cl.purchase_spend),
          waste_amount: Number(cl.waste_amount),
        })) as DailyClosing[];

        const menuIds = menus.map((m) => m.id);
        const closingIds = closings.map((c) => c.id);

        const [recipeRes, bundleRes, priceRes, salesRes] = await Promise.all([
          menuIds.length > 0
            ? supabase.from('recipe_items').select('*').in('menu_id', menuIds)
            : Promise.resolve({ data: [], error: null }),
          menuIds.length > 0
            ? supabase.from('bundle_items').select('*').in('bundle_menu_id', menuIds)
            : Promise.resolve({ data: [], error: null }),
          menuIds.length > 0
            ? supabase.from('menu_channel_prices').select('*').in('menu_id', menuIds)
            : Promise.resolve({ data: [], error: null }),
          closingIds.length > 0
            ? supabase.from('menu_sales_daily').select('*').in('closing_id', closingIds)
            : Promise.resolve({ data: [], error: null }),
        ]);

        const subErr = recipeRes.error ?? bundleRes.error ?? priceRes.error ?? salesRes.error;
        if (subErr) throw subErr;

        setData({
          channels,
          ingredients,
          menus,
          recipeItems: (recipeRes.data ?? []).map((r) => ({
            ...r,
            qty_used: Number(r.qty_used),
          })) as RecipeItem[],
          bundleItems: (bundleRes.data ?? []).map((b) => ({
            ...b,
            qty: Number(b.qty),
          })) as BundleItem[],
          channelPrices: (priceRes.data ?? []).map((p) => ({
            ...p,
            selling_price: Number(p.selling_price),
          })) as MenuChannelPrice[],
          closings,
          sales: (salesRes.data ?? []).map((s) => ({
            ...s,
            qty_sold: Number(s.qty_sold),
            hpp_snapshot: Number(s.hpp_snapshot),
            price_snapshot: Number(s.price_snapshot),
            commission_pct_snapshot: Number(s.commission_pct_snapshot),
          })) as MenuSalesDaily[],
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat data toko.');
      } finally {
        setDataLoading(false);
      }
    },
    [supabase],
  );

  const loadStores = useCallback(async (): Promise<Store[]> => {
    const { data: rows, error: storeErr } = await supabase
      .from('stores')
      .select('*')
      .order('is_demo', { ascending: false })
      .order('created_at', { ascending: true });

    if (storeErr) {
      setError(storeErr.message);
      return [];
    }

    const parsed = (rows ?? []).map((s) => ({
      ...s,
      monthly_rent: Number(s.monthly_rent),
      monthly_utility: Number(s.monthly_utility),
      monthly_salary: Number(s.monthly_salary),
    })) as Store[];

    setStores(parsed);
    return parsed;
  }, [supabase]);

  const init = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();
      setUser(authUser);

      if (!authUser) {
        setStores([]);
        setActiveStoreId(null);
        setData(EMPTY_DATA);
        return;
      }

      const loaded = await loadStores();
      if (loaded.length === 0) {
        setActiveStoreId(null);
        setData(EMPTY_DATA);
        return;
      }

      const savedId =
        typeof window !== 'undefined' ? window.localStorage.getItem(ACTIVE_STORE_KEY) : null;
      const chosen = loaded.find((s) => s.id === savedId) ?? loaded[0];
      setActiveStoreId(chosen.id);
      await loadStoreData(chosen.id);
    } finally {
      setLoading(false);
    }
  }, [loadStoreData, loadStores, supabase]);

  useEffect(() => {
    void init();
  }, [init]);

  const selectStore = useCallback(
    (storeId: string) => {
      setActiveStoreId(storeId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ACTIVE_STORE_KEY, storeId);
      }
      void loadStoreData(storeId);
    },
    [loadStoreData],
  );

  const refreshData = useCallback(async () => {
    if (!activeStoreId) return;
    await loadStoreData(activeStoreId);
  }, [activeStoreId, loadStoreData]);

  const refreshStores = useCallback(async () => {
    const loaded = await loadStores();
    if (loaded.length > 0 && !loaded.some((s) => s.id === activeStoreId)) {
      const next = loaded[0];
      setActiveStoreId(next.id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ACTIVE_STORE_KEY, next.id);
      }
      await loadStoreData(next.id);
    }
  }, [activeStoreId, loadStoreData, loadStores]);

  const createStore = useCallback(
    async (input: CreateStoreInput): Promise<Store | null> => {
      if (!user) return null;
      setError(null);
      const { data: inserted, error: insErr } = await supabase
        .from('stores')
        .insert({
          user_id: user.id,
          name: input.name.trim(),
          business_mode: input.business_mode,
          monthly_rent: input.monthly_rent,
          monthly_utility: input.monthly_utility,
          monthly_salary: input.monthly_salary,
          is_demo: false,
        })
        .select('*')
        .single();

      if (insErr || !inserted) {
        setError(insErr?.message ?? 'Gagal membuat toko.');
        return null;
      }

      const presets = DEFAULT_CHANNELS[input.business_mode].map((ch) => ({
        ...ch,
        store_id: inserted.id,
      }));
      await supabase.from('store_channels').insert(presets);

      const newStore: Store = {
        ...inserted,
        monthly_rent: Number(inserted.monthly_rent),
        monthly_utility: Number(inserted.monthly_utility),
        monthly_salary: Number(inserted.monthly_salary),
      };
      setStores((prev) => [...prev, newStore]);
      setActiveStoreId(newStore.id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ACTIVE_STORE_KEY, newStore.id);
      }
      await loadStoreData(newStore.id);
      return newStore;
    },
    [loadStoreData, supabase, user],
  );

  const resetDemoStores = useCallback(async (): Promise<boolean> => {
    setError(null);
    const res = await fetch('/api/demo/reset', { method: 'POST' });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? 'Gagal mereset data demo.');
      return false;
    }

    const loaded = await loadStores();
    const currentMode = stores.find((s) => s.id === activeStoreId)?.business_mode;
    const next =
      loaded.find((s) => s.is_demo && s.business_mode === currentMode) ??
      loaded.find((s) => s.is_demo) ??
      loaded[0];

    if (next) {
      setActiveStoreId(next.id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ACTIVE_STORE_KEY, next.id);
      }
      await loadStoreData(next.id);
    }
    return true;
  }, [activeStoreId, loadStoreData, loadStores, stores]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(ACTIVE_STORE_KEY);
    }
    setUser(null);
    setStores([]);
    setActiveStoreId(null);
    setData(EMPTY_DATA);
  }, [supabase]);

  const activeStore = useMemo(
    () => stores.find((s) => s.id === activeStoreId) ?? null,
    [activeStoreId, stores],
  );

  const spikedCount = useMemo(
    () =>
      data.ingredients.filter(
        (ing) =>
          ing.prev_price !== null &&
          ing.prev_price > 0 &&
          (ing.current_price - ing.prev_price) / ing.prev_price >= 0.05,
      ).length,
    [data.ingredients],
  );

  const value: StoreContextValue = {
    user,
    stores,
    activeStore,
    data,
    loading,
    dataLoading,
    error,
    spikedCount,
    selectStore,
    refreshData,
    refreshStores,
    createStore,
    resetDemoStores,
    signOut,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
