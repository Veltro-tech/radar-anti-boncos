export type BusinessMode = 'kuliner' | 'sembako';
export type MenuItemType = 'single' | 'bundle';
export type ClosingStatus = 'draft' | 'closed' | 'revised';

export interface Store {
  id: string;
  user_id: string;
  name: string;
  business_mode: BusinessMode;
  monthly_rent: number;
  monthly_utility: number;
  monthly_salary: number;
  is_demo: boolean;
  created_at: string;
}

export interface StoreChannel {
  id: string;
  store_id: string;
  name: string;
  commission_pct: number;
  tax_on_commission_pct: number;
  fixed_fee: number;
  extra_packaging_cost: number;
  is_default: boolean;
  is_active: boolean;
}

export interface Ingredient {
  id: string;
  store_id: string;
  name: string;
  purchase_unit: string;
  base_unit: string;
  conversion_factor: number;
  current_price: number;
  prev_price: number | null;
  shrinkage_pct: number;
  updated_at: string;
}

export interface Menu {
  id: string;
  store_id: string;
  name: string;
  item_type: MenuItemType;
  hidden_cost: number;
  target_profit: number;
  allow_gramasi_reduction: boolean;
  is_active: boolean;
}

export interface RecipeItem {
  id: string;
  menu_id: string;
  ingredient_id: string;
  qty_used: number;
}

export interface BundleItem {
  id: string;
  bundle_menu_id: string;
  child_menu_id: string;
  qty: number;
}

export interface MenuChannelPrice {
  id: string;
  menu_id: string;
  channel_id: string;
  selling_price: number;
  updated_at: string;
}

export interface DailyClosing {
  id: string;
  store_id: string;
  closing_date: string;
  cash_in: number;
  qris_in: number;
  ojol_net_in: number;
  purchase_spend: number;
  waste_amount: number;
  is_late_entry: boolean;
  status: ClosingStatus;
  updated_at: string;
}

export interface MenuSalesDaily {
  id: string;
  closing_id: string;
  menu_id: string;
  channel_id: string;
  qty_sold: number;
  hpp_snapshot: number;
  price_snapshot: number;
  commission_pct_snapshot: number;
  is_estimated: boolean;
}

export interface ActiveStoreData {
  channels: StoreChannel[];
  ingredients: Ingredient[];
  menus: Menu[];
  recipeItems: RecipeItem[];
  bundleItems: BundleItem[];
  channelPrices: MenuChannelPrice[];
  closings: DailyClosing[];
  sales: MenuSalesDaily[];
}

export const DEFAULT_CHANNELS: Record<
  BusinessMode,
  Array<Omit<StoreChannel, 'id' | 'store_id'>>
> = {
  kuliner: [
    {
      name: 'Dine-In',
      commission_pct: 0,
      tax_on_commission_pct: 0,
      fixed_fee: 0,
      extra_packaging_cost: 0,
      is_default: true,
      is_active: true,
    },
    {
      name: 'GoFood',
      commission_pct: 20,
      tax_on_commission_pct: 0,
      fixed_fee: 1000,
      extra_packaging_cost: 1000,
      is_default: false,
      is_active: true,
    },
    {
      name: 'GrabFood',
      commission_pct: 20,
      tax_on_commission_pct: 0,
      fixed_fee: 1000,
      extra_packaging_cost: 1000,
      is_default: false,
      is_active: true,
    },
    {
      name: 'ShopeeFood',
      commission_pct: 25,
      tax_on_commission_pct: 0,
      fixed_fee: 0,
      extra_packaging_cost: 1000,
      is_default: false,
      is_active: true,
    },
  ],
  sembako: [
    {
      name: 'Eceran Kios',
      commission_pct: 0,
      tax_on_commission_pct: 0,
      fixed_fee: 0,
      extra_packaging_cost: 0,
      is_default: true,
      is_active: true,
    },
    {
      name: 'Grosir',
      commission_pct: 0,
      tax_on_commission_pct: 0,
      fixed_fee: 0,
      extra_packaging_cost: 0,
      is_default: false,
      is_active: true,
    },
    {
      name: 'Marketplace',
      commission_pct: 8,
      tax_on_commission_pct: 0,
      fixed_fee: 0,
      extra_packaging_cost: 1000,
      is_default: false,
      is_active: true,
    },
  ],
};
