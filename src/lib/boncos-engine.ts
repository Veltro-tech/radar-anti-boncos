export type MenuItemType = 'single' | 'bundle';
export type MenuQuadrant = 'juara' | 'capek_doang' | 'harta_karun' | 'beban';

export interface DailyFixedCostInput {
  monthlyRent: number;
  monthlyUtility: number;
  monthlySalary: number;
}

export interface EffectiveUnitCostInput {
  currentPrice: number;
  conversionFactor: number;
  shrinkagePct: number;
}

export interface SingleRecipeItem {
  qtyUsed: number;
  effectiveUnitCost: number;
}

export interface BundleCostItem {
  childType: MenuItemType;
  qty: number;
  childHpp: number;
}

export interface ChannelConfig {
  id: string;
  name: string;
  commissionPct: number;
  taxOnCommissionPct: number;
  fixedFee: number;
  extraPackagingCost: number;
}

export interface ChannelMarginInput {
  sellingPrice: number;
  hpp: number;
  commissionPct: number;
  taxOnCommissionPct: number;
  fixedFee: number;
  extraPackagingCost: number;
}

export interface ChannelMarginResult {
  effectiveCommissionRate: number;
  commissionAmount: number;
  netRevenue: number;
  totalCost: number;
  netProfit: number;
  marginPct: number;
  isLoss: boolean;
}

export interface SolvedChannelPrice {
  channelId: string;
  channelName: string;
  effectiveCommissionRate: number;
  valid: boolean;
  safePrice: number | null;
  error?: 'COMMISSION_TOO_HIGH';
}

export interface PromoExtraPortionsInput {
  sellingPrice: number;
  hpp: number;
  commissionPct: number;
  taxOnCommissionPct: number;
  fixedFee: number;
  extraPackagingCost: number;
  discountPct: number;
  baselineDailyQty: number;
}

export interface PromoExtraPortionsResult {
  feasible: boolean;
  baseMargin: number;
  promoMargin: number;
  marginDropPerUnit: number;
  extraUnits: number | null;
  requiredTotalUnits: number | null;
}

export interface SpikeRecipeItem {
  ingredientId: string;
  qtyUsed: number;
  unitCost: number;
}

export interface SpikeBundleItem {
  childMenuId: string;
  qty: number;
}

export interface SpikeMenuInput {
  id: string;
  name: string;
  itemType: MenuItemType;
  hiddenCost: number;
  targetProfit: number;
  allowGramasiReduction: boolean;
  recipeItems?: SpikeRecipeItem[];
  baseOtherHpp?: number;
  bundleItems?: SpikeBundleItem[];
}

export interface SpikeChannelPriceInput {
  menuId: string;
  channelId: string;
  sellingPrice: number;
}

export interface SimulateIngredientSpikeInput {
  ingredientId: string;
  oldUnitCost: number;
  newUnitCost: number;
  menus: SpikeMenuInput[];
  channels: ChannelConfig[];
  channelPrices: SpikeChannelPriceInput[];
}

export interface SpikeOptionAChannelResult {
  channelId: string;
  channelName: string;
  currentPrice: number;
  recommendedPrice: number | null;
  priceDelta: number;
}

export interface SpikeOptionBResult {
  available: boolean;
  reason?: 'DISALLOWED_STANDARD_WEIGHT' | 'BUNDLE_MENU' | 'ZERO_NEW_COST';
  deltaQty: number | null;
  reductionPct: number | null;
  warning?: 'EXCEEDS_QUALITY_LIMIT';
}

export interface AffectedMenuResult {
  menuId: string;
  name: string;
  itemType: MenuItemType;
  oldHpp: number;
  newHpp: number;
  hppDelta: number;
  optionA: SpikeOptionAChannelResult[];
  optionB: SpikeOptionBResult;
}

export interface SimulateIngredientSpikeResult {
  ingredientId: string;
  priceChangePct: number;
  affectedMenus: AffectedMenuResult[];
}

export interface DailyBepSaleItem {
  qty: number;
  netUnitPrice: number;
  hpp: number;
}

export interface DailyBepInput {
  dailyFixedCost: number;
  sales: DailyBepSaleItem[];
}

export interface DailyBepResult {
  achievable: boolean;
  avgContributionMargin: number;
  requiredUnits: number | null;
}

export interface MenuMatrixStat {
  menuId: string;
  name: string;
  qtySold: number;
  avgContributionMargin: number;
}

export interface MenuMatrixClassifiedItem extends MenuMatrixStat {
  quadrant: MenuQuadrant;
}

export interface ClassifyMenuMatrixResult {
  status: 'INSUFFICIENT_DATA' | 'OK';
  popThreshold: number | null;
  cmThreshold: number | null;
  items: MenuMatrixClassifiedItem[];
}

const MAX_EFFECTIVE_COMMISSION_RATE = 0.8;
const MAX_SHRINKAGE_PCT = 40;
const MAX_GRAMASI_REDUCTION_RATIO = 0.3;

function assertFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite number >= 0`);
  }
}

export function effectiveCommissionRate(
  commissionPct: number,
  taxOnCommissionPct: number,
): number {
  assertFiniteNonNegative(commissionPct, 'commissionPct');
  assertFiniteNonNegative(taxOnCommissionPct, 'taxOnCommissionPct');
  return (commissionPct / 100) * (1 + taxOnCommissionPct / 100);
}

export function ceil500(value: number): number {
  assertFiniteNonNegative(value, 'value');
  if (value === 0) return 0;
  return Math.ceil(value / 500) * 500;
}

export function calcDailyFixedCost(input: DailyFixedCostInput): number {
  assertFiniteNonNegative(input.monthlyRent, 'monthlyRent');
  assertFiniteNonNegative(input.monthlyUtility, 'monthlyUtility');
  assertFiniteNonNegative(input.monthlySalary, 'monthlySalary');
  return (input.monthlyRent + input.monthlyUtility + input.monthlySalary) / 30;
}

export function calcEffectiveUnitCost(input: EffectiveUnitCostInput): number {
  assertFiniteNonNegative(input.currentPrice, 'currentPrice');
  if (!Number.isFinite(input.conversionFactor) || input.conversionFactor <= 0) {
    throw new RangeError('conversionFactor must be a finite number > 0');
  }
  if (
    !Number.isFinite(input.shrinkagePct) ||
    input.shrinkagePct < 0 ||
    input.shrinkagePct > MAX_SHRINKAGE_PCT
  ) {
    throw new RangeError(`shrinkagePct must be between 0 and ${MAX_SHRINKAGE_PCT}`);
  }
  const usableFactor = input.conversionFactor * (1 - input.shrinkagePct / 100);
  return input.currentPrice / usableFactor;
}

export function calcSingleMenuHpp(
  recipeItems: SingleRecipeItem[],
  hiddenCost: number,
): number {
  assertFiniteNonNegative(hiddenCost, 'hiddenCost');
  const ingredientTotal = recipeItems.reduce((sum, item) => {
    assertFiniteNonNegative(item.qtyUsed, 'qtyUsed');
    assertFiniteNonNegative(item.effectiveUnitCost, 'effectiveUnitCost');
    return sum + item.qtyUsed * item.effectiveUnitCost;
  }, 0);
  return ingredientTotal + hiddenCost;
}

export function calcBundleMenuHpp(
  bundleItems: BundleCostItem[],
  bundleHiddenCost: number,
): number {
  assertFiniteNonNegative(bundleHiddenCost, 'bundleHiddenCost');
  const childrenTotal = bundleItems.reduce((sum, item) => {
    if (item.childType !== 'single') {
      throw new Error('Nested bundle is not allowed; child menu must be single');
    }
    assertFiniteNonNegative(item.qty, 'qty');
    assertFiniteNonNegative(item.childHpp, 'childHpp');
    return sum + item.qty * item.childHpp;
  }, 0);
  return childrenTotal + bundleHiddenCost;
}

export function calcChannelMargin(input: ChannelMarginInput): ChannelMarginResult {
  assertFiniteNonNegative(input.sellingPrice, 'sellingPrice');
  assertFiniteNonNegative(input.hpp, 'hpp');
  assertFiniteNonNegative(input.fixedFee, 'fixedFee');
  assertFiniteNonNegative(input.extraPackagingCost, 'extraPackagingCost');

  const r = effectiveCommissionRate(input.commissionPct, input.taxOnCommissionPct);
  const commissionAmount = input.sellingPrice * r;
  const netRevenue = input.sellingPrice - commissionAmount - input.fixedFee;
  const totalCost = input.hpp + input.extraPackagingCost;
  const netProfit = netRevenue - totalCost;
  const marginPct = input.sellingPrice > 0 ? (netProfit / input.sellingPrice) * 100 : 0;

  return {
    effectiveCommissionRate: r,
    commissionAmount,
    netRevenue,
    totalCost,
    netProfit,
    marginPct,
    isLoss: netProfit < 0,
  };
}

export function solveChannelPrices(input: {
  hpp: number;
  targetProfit: number;
  channels: ChannelConfig[];
}): SolvedChannelPrice[] {
  assertFiniteNonNegative(input.hpp, 'hpp');
  assertFiniteNonNegative(input.targetProfit, 'targetProfit');

  return input.channels.map((channel) => {
    const r = effectiveCommissionRate(channel.commissionPct, channel.taxOnCommissionPct);
    if (r > MAX_EFFECTIVE_COMMISSION_RATE) {
      return {
        channelId: channel.id,
        channelName: channel.name,
        effectiveCommissionRate: r,
        valid: false,
        safePrice: null,
        error: 'COMMISSION_TOO_HIGH',
      };
    }

    const numerator =
      input.hpp + channel.extraPackagingCost + channel.fixedFee + input.targetProfit;
    const rawPrice = numerator / (1 - r);
    return {
      channelId: channel.id,
      channelName: channel.name,
      effectiveCommissionRate: r,
      valid: true,
      safePrice: ceil500(rawPrice),
    };
  });
}

export function solvePromoExtraPortions(
  input: PromoExtraPortionsInput,
): PromoExtraPortionsResult {
  assertFiniteNonNegative(input.sellingPrice, 'sellingPrice');
  assertFiniteNonNegative(input.hpp, 'hpp');
  assertFiniteNonNegative(input.fixedFee, 'fixedFee');
  assertFiniteNonNegative(input.extraPackagingCost, 'extraPackagingCost');
  assertFiniteNonNegative(input.baselineDailyQty, 'baselineDailyQty');
  if (!Number.isFinite(input.discountPct) || input.discountPct < 0 || input.discountPct >= 100) {
    throw new RangeError('discountPct must be between 0 and < 100');
  }

  const r = effectiveCommissionRate(input.commissionPct, input.taxOnCommissionPct);
  const unitCost = input.hpp + input.extraPackagingCost;
  const baseMargin = input.sellingPrice * (1 - r) - input.fixedFee - unitCost;
  const discountedPrice = input.sellingPrice * (1 - input.discountPct / 100);
  const promoMargin = discountedPrice * (1 - r) - input.fixedFee - unitCost;
  const marginDropPerUnit = baseMargin - promoMargin;

  if (promoMargin <= 0) {
    return {
      feasible: false,
      baseMargin,
      promoMargin,
      marginDropPerUnit,
      extraUnits: null,
      requiredTotalUnits: null,
    };
  }

  if (input.discountPct === 0 || baseMargin <= 0 || input.baselineDailyQty === 0) {
    return {
      feasible: true,
      baseMargin,
      promoMargin,
      marginDropPerUnit,
      extraUnits: 0,
      requiredTotalUnits: input.baselineDailyQty,
    };
  }

  const requiredTotalUnits = Math.ceil((input.baselineDailyQty * baseMargin) / promoMargin);
  const extraUnits = Math.max(0, requiredTotalUnits - input.baselineDailyQty);

  return {
    feasible: true,
    baseMargin,
    promoMargin,
    marginDropPerUnit,
    extraUnits,
    requiredTotalUnits,
  };
}

export function simulateIngredientSpike(
  input: SimulateIngredientSpikeInput,
): SimulateIngredientSpikeResult {
  assertFiniteNonNegative(input.oldUnitCost, 'oldUnitCost');
  assertFiniteNonNegative(input.newUnitCost, 'newUnitCost');

  const priceChangePct =
    input.oldUnitCost > 0
      ? ((input.newUnitCost - input.oldUnitCost) / input.oldUnitCost) * 100
      : 0;

  const singleHppCache = new Map<string, { oldHpp: number; newHpp: number }>();

  for (const menu of input.menus) {
    if (menu.itemType !== 'single') continue;
    const items = menu.recipeItems ?? [];
    const baseOther = menu.baseOtherHpp ?? 0;

    let oldTotal = baseOther + menu.hiddenCost;
    let newTotal = baseOther + menu.hiddenCost;
    for (const item of items) {
      oldTotal += item.qtyUsed * item.unitCost;
      const updatedCost =
        item.ingredientId === input.ingredientId ? input.newUnitCost : item.unitCost;
      newTotal += item.qtyUsed * updatedCost;
    }
    singleHppCache.set(menu.id, { oldHpp: oldTotal, newHpp: newTotal });
  }

  const affectedMenus: AffectedMenuResult[] = [];

  for (const menu of input.menus) {
    let oldHpp = 0;
    let newHpp = 0;
    let matchedQtyUsed = 0;

    if (menu.itemType === 'single') {
      const cached = singleHppCache.get(menu.id);
      if (!cached) continue;
      oldHpp = cached.oldHpp;
      newHpp = cached.newHpp;
      matchedQtyUsed = (menu.recipeItems ?? [])
        .filter((item) => item.ingredientId === input.ingredientId)
        .reduce((sum, item) => sum + item.qtyUsed, 0);
    } else {
      oldHpp = menu.hiddenCost;
      newHpp = menu.hiddenCost;
      for (const child of menu.bundleItems ?? []) {
        const cached = singleHppCache.get(child.childMenuId);
        if (!cached) continue;
        oldHpp += child.qty * cached.oldHpp;
        newHpp += child.qty * cached.newHpp;
      }
    }

    const hppDelta = newHpp - oldHpp;
    if (hppDelta === 0) continue;

    const solvedPrices = solveChannelPrices({
      hpp: newHpp,
      targetProfit: menu.targetProfit,
      channels: input.channels,
    });

    const optionA: SpikeOptionAChannelResult[] = solvedPrices.map((solved) => {
      const current =
        input.channelPrices.find(
          (cp) => cp.menuId === menu.id && cp.channelId === solved.channelId,
        )?.sellingPrice ?? 0;
      const priceDelta =
        solved.valid && solved.safePrice !== null
          ? Math.max(0, solved.safePrice - current)
          : 0;
      return {
        channelId: solved.channelId,
        channelName: solved.channelName,
        currentPrice: current,
        recommendedPrice: solved.safePrice,
        priceDelta,
      };
    });

    let optionB: SpikeOptionBResult;
    if (!menu.allowGramasiReduction) {
      optionB = {
        available: false,
        reason: 'DISALLOWED_STANDARD_WEIGHT',
        deltaQty: null,
        reductionPct: null,
      };
    } else if (menu.itemType !== 'single' || matchedQtyUsed <= 0) {
      optionB = {
        available: false,
        reason: 'BUNDLE_MENU',
        deltaQty: null,
        reductionPct: null,
      };
    } else if (input.newUnitCost <= 0) {
      optionB = {
        available: false,
        reason: 'ZERO_NEW_COST',
        deltaQty: null,
        reductionPct: null,
      };
    } else {
      const deltaQty = hppDelta / input.newUnitCost;
      const ratio = deltaQty / matchedQtyUsed;
      optionB = {
        available: true,
        deltaQty,
        reductionPct: ratio * 100,
        ...(ratio > MAX_GRAMASI_REDUCTION_RATIO ? { warning: 'EXCEEDS_QUALITY_LIMIT' } : {}),
      };
    }

    affectedMenus.push({
      menuId: menu.id,
      name: menu.name,
      itemType: menu.itemType,
      oldHpp,
      newHpp,
      hppDelta,
      optionA,
      optionB,
    });
  }

  return {
    ingredientId: input.ingredientId,
    priceChangePct,
    affectedMenus,
  };
}

export function calcDailyBep(input: DailyBepInput): DailyBepResult {
  assertFiniteNonNegative(input.dailyFixedCost, 'dailyFixedCost');

  let totalQty = 0;
  let totalCm = 0;
  for (const sale of input.sales) {
    assertFiniteNonNegative(sale.qty, 'qty');
    totalQty += sale.qty;
    totalCm += (sale.netUnitPrice - sale.hpp) * sale.qty;
  }

  if (totalQty === 0) {
    return { achievable: false, avgContributionMargin: 0, requiredUnits: null };
  }

  const avgContributionMargin = totalCm / totalQty;
  if (avgContributionMargin <= 0) {
    return { achievable: false, avgContributionMargin, requiredUnits: null };
  }

  return {
    achievable: true,
    avgContributionMargin,
    requiredUnits: Math.ceil(input.dailyFixedCost / avgContributionMargin),
  };
}

export function classifyMenuMatrix(input: {
  closingDaysCount: number;
  menuStats: MenuMatrixStat[];
}): ClassifyMenuMatrixResult {
  if (input.closingDaysCount < 3 || input.menuStats.length === 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      popThreshold: null,
      cmThreshold: null,
      items: [],
    };
  }

  const totalQty = input.menuStats.reduce((sum, item) => sum + item.qtySold, 0);
  const popThreshold = (totalQty / input.menuStats.length) * 0.7;
  const cmThreshold =
    totalQty > 0
      ? input.menuStats.reduce((sum, item) => sum + item.avgContributionMargin * item.qtySold, 0) /
        totalQty
      : 0;

  const items: MenuMatrixClassifiedItem[] = input.menuStats.map((item) => {
    const highPop = item.qtySold >= popThreshold;
    const highCm = item.avgContributionMargin >= cmThreshold;

    let quadrant: MenuQuadrant;
    if (highPop && highCm) quadrant = 'juara';
    else if (highPop && !highCm) quadrant = 'capek_doang';
    else if (!highPop && highCm) quadrant = 'harta_karun';
    else quadrant = 'beban';

    return { ...item, quadrant };
  });

  return {
    status: 'OK',
    popThreshold,
    cmThreshold,
    items,
  };
}
