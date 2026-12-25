import { describe, expect, it } from 'vitest';
import {
  calcBundleMenuHpp,
  calcChannelMargin,
  calcDailyBep,
  calcDailyFixedCost,
  calcEffectiveUnitCost,
  calcSingleMenuHpp,
  ceil500,
  classifyMenuMatrix,
  simulateIngredientSpike,
  solveChannelPrices,
  solvePromoExtraPortions,
} from './boncos-engine';

describe('ceil500', () => {
  it('returns 0 for 0', () => {
    expect(ceil500(0)).toBe(0);
  });

  it('keeps exact multiples of 500 unchanged', () => {
    expect(ceil500(15000)).toBe(15000);
    expect(ceil500(20500)).toBe(20500);
  });

  it('rounds fractional or intermediate amounts up to next 500', () => {
    expect(ceil500(15001)).toBe(15500);
    expect(ceil500(20166.67)).toBe(20500);
  });

  it('rejects negative values', () => {
    expect(() => ceil500(-1)).toThrow();
  });
});

describe('calcDailyFixedCost', () => {
  it('divides total monthly fixed costs by 30', () => {
    expect(
      calcDailyFixedCost({
        monthlyRent: 2_000_000,
        monthlyUtility: 700_000,
        monthlySalary: 1_800_000,
      }),
    ).toBe(150_000);
  });

  it('handles zero costs cleanly', () => {
    expect(
      calcDailyFixedCost({
        monthlyRent: 0,
        monthlyUtility: 0,
        monthlySalary: 0,
      }),
    ).toBe(0);
  });

  it('throws on negative monthly cost', () => {
    expect(() =>
      calcDailyFixedCost({
        monthlyRent: -500_000,
        monthlyUtility: 0,
        monthlySalary: 0,
      }),
    ).toThrow();
  });
});

describe('calcEffectiveUnitCost', () => {
  it('calculates Beras 50kg Rp650.000 with 2% shrinkage correctly', () => {
    const cost = calcEffectiveUnitCost({
      currentPrice: 650_000,
      conversionFactor: 50,
      shrinkagePct: 2,
    });
    expect(Math.round(cost)).toBe(13_265);
  });

  it('calculates unit cost without shrinkage (0%)', () => {
    expect(
      calcEffectiveUnitCost({
        currentPrice: 48_000,
        conversionFactor: 1000,
        shrinkagePct: 0,
      }),
    ).toBe(48);
  });

  it('throws when conversionFactor is zero or negative', () => {
    expect(() =>
      calcEffectiveUnitCost({
        currentPrice: 10_000,
        conversionFactor: 0,
        shrinkagePct: 0,
      }),
    ).toThrow();
  });

  it('throws when shrinkagePct exceeds 40 or is negative', () => {
    expect(() =>
      calcEffectiveUnitCost({
        currentPrice: 10_000,
        conversionFactor: 10,
        shrinkagePct: 41,
      }),
    ).toThrow();
    expect(() =>
      calcEffectiveUnitCost({
        currentPrice: 10_000,
        conversionFactor: 10,
        shrinkagePct: -1,
      }),
    ).toThrow();
  });

  it('throws when currentPrice is negative', () => {
    expect(() =>
      calcEffectiveUnitCost({
        currentPrice: -1000,
        conversionFactor: 10,
        shrinkagePct: 0,
      }),
    ).toThrow();
  });
});

describe('calcSingleMenuHpp', () => {
  it('sums recipe items multiplied by effectiveUnitCost plus hiddenCost', () => {
    const hpp = calcSingleMenuHpp(
      [
        { qtyUsed: 120, effectiveUnitCost: 48 },
        { qtyUsed: 150, effectiveUnitCost: 14 },
        { qtyUsed: 25, effectiveUnitCost: 45 },
      ],
      1_500,
    );
    expect(hpp).toBe(10_485);
  });

  it('returns hiddenCost when recipe list is empty', () => {
    expect(calcSingleMenuHpp([], 2_000)).toBe(2_000);
  });

  it('throws on negative qtyUsed or hiddenCost', () => {
    expect(() =>
      calcSingleMenuHpp([{ qtyUsed: -1, effectiveUnitCost: 100 }], 0),
    ).toThrow();
    expect(() => calcSingleMenuHpp([], -100)).toThrow();
  });
});

describe('calcBundleMenuHpp', () => {
  it('sums single child menus plus bundle hidden cost', () => {
    const hpp = calcBundleMenuHpp(
      [
        { childType: 'single', qty: 1, childHpp: 10_500 },
        { childType: 'single', qty: 1, childHpp: 1_500 },
      ],
      500,
    );
    expect(hpp).toBe(12_500);
  });

  it('throws when nested bundle is passed', () => {
    expect(() =>
      calcBundleMenuHpp([{ childType: 'bundle', qty: 1, childHpp: 12_000 }], 0),
    ).toThrow(/nested bundle/i);
  });
});

describe('calcChannelMargin', () => {
  it('matches default landing page scenario (Rp15k, HPP Rp10.5k, 25% komisi)', () => {
    const res = calcChannelMargin({
      sellingPrice: 15_000,
      hpp: 10_500,
      commissionPct: 25,
      taxOnCommissionPct: 0,
      fixedFee: 0,
      extraPackagingCost: 0,
    });
    expect(res.commissionAmount).toBe(3_750);
    expect(res.netProfit).toBe(750);
    expect(res.isLoss).toBe(false);
  });

  it('flags loss when commission and packaging exceed margin', () => {
    const res = calcChannelMargin({
      sellingPrice: 15_000,
      hpp: 10_500,
      commissionPct: 25,
      taxOnCommissionPct: 11,
      fixedFee: 1_000,
      extraPackagingCost: 1_000,
    });
    expect(res.netProfit).toBeLessThan(0);
    expect(res.isLoss).toBe(true);
  });
});

describe('solveChannelPrices', () => {
  it('computes safe price rounded up to 500 for each channel', () => {
    const results = solveChannelPrices({
      hpp: 10_500,
      targetProfit: 4_875,
      channels: [
        {
          id: 'dine',
          name: 'Dine-In',
          commissionPct: 0,
          taxOnCommissionPct: 0,
          fixedFee: 0,
          extraPackagingCost: 0,
        },
        {
          id: 'shopee',
          name: 'ShopeeFood',
          commissionPct: 25,
          taxOnCommissionPct: 0,
          fixedFee: 0,
          extraPackagingCost: 0,
        },
      ],
    });

    expect(results[0].valid).toBe(true);
    expect(results[0].safePrice).toBe(15_500);
    expect(results[1].valid).toBe(true);
    expect(results[1].safePrice).toBe(20_500);
  });

  it('guards effective commission above 80% without Infinity or NaN', () => {
    const [res] = solveChannelPrices({
      hpp: 10_000,
      targetProfit: 3_000,
      channels: [
        {
          id: 'bad',
          name: 'BadChannel',
          commissionPct: 80,
          taxOnCommissionPct: 11,
          fixedFee: 0,
          extraPackagingCost: 0,
        },
      ],
    });

    expect(res.valid).toBe(false);
    expect(res.safePrice).toBeNull();
    expect(Number.isNaN(res.effectiveCommissionRate)).toBe(false);
  });
});

describe('solvePromoExtraPortions', () => {
  it('returns positive extra units needed for a 15% discount promo', () => {
    const res = solvePromoExtraPortions({
      sellingPrice: 25_000,
      hpp: 10_500,
      commissionPct: 20,
      taxOnCommissionPct: 0,
      fixedFee: 0,
      extraPackagingCost: 1_000,
      discountPct: 15,
      baselineDailyQty: 20,
    });

    expect(res.feasible).toBe(true);
    expect(res.promoMargin).toBeLessThan(res.baseMargin);
    expect(res.extraUnits).toBeGreaterThan(0);
    expect(res.requiredTotalUnits).toBe(20 + (res.extraUnits ?? 0));
  });

  it('returns feasible: false when discount pushes margin <= 0', () => {
    const res = solvePromoExtraPortions({
      sellingPrice: 15_000,
      hpp: 10_500,
      commissionPct: 25,
      taxOnCommissionPct: 0,
      fixedFee: 0,
      extraPackagingCost: 0,
      discountPct: 20,
      baselineDailyQty: 20,
    });

    expect(res.feasible).toBe(false);
    expect(res.extraUnits).toBeNull();
  });

  it('returns 0 extra units when discount is 0%', () => {
    const res = solvePromoExtraPortions({
      sellingPrice: 20_000,
      hpp: 10_000,
      commissionPct: 20,
      taxOnCommissionPct: 0,
      fixedFee: 0,
      extraPackagingCost: 0,
      discountPct: 0,
      baselineDailyQty: 15,
    });

    expect(res.feasible).toBe(true);
    expect(res.extraUnits).toBe(0);
  });
});

describe('simulateIngredientSpike', () => {
  const channels = [
    {
      id: 'dine',
      name: 'Dine-In',
      commissionPct: 0,
      taxOnCommissionPct: 0,
      fixedFee: 0,
      extraPackagingCost: 0,
    },
    {
      id: 'gofood',
      name: 'GoFood',
      commissionPct: 20,
      taxOnCommissionPct: 0,
      fixedFee: 0,
      extraPackagingCost: 1_000,
    },
  ];

  it('cascades Cabai Rawit spike across single and bundle menus with Option A and Option B', () => {
    const result = simulateIngredientSpike({
      ingredientId: 'cabai',
      oldUnitCost: 45,
      newUnitCost: 72,
      channels,
      channelPrices: [
        { menuId: 'geprek', channelId: 'dine', sellingPrice: 16_000 },
        { menuId: 'geprek', channelId: 'gofood', sellingPrice: 21_500 },
        { menuId: 'bundle', channelId: 'dine', sellingPrice: 20_000 },
      ],
      menus: [
        {
          id: 'geprek',
          name: 'Ayam Geprek',
          itemType: 'single',
          hiddenCost: 1_500,
          targetProfit: 5_500,
          allowGramasiReduction: true,
          recipeItems: [{ ingredientId: 'cabai', qtyUsed: 25, unitCost: 45 }],
          baseOtherHpp: 7_875,
        },
        {
          id: 'esteh',
          name: 'Es Teh',
          itemType: 'single',
          hiddenCost: 500,
          targetProfit: 3_000,
          allowGramasiReduction: true,
          recipeItems: [],
          baseOtherHpp: 1_000,
        },
        {
          id: 'bundle',
          name: 'Paket Kenyang',
          itemType: 'bundle',
          hiddenCost: 500,
          targetProfit: 6_500,
          allowGramasiReduction: true,
          bundleItems: [
            { childMenuId: 'geprek', qty: 1 },
            { childMenuId: 'esteh', qty: 1 },
          ],
        },
      ],
    });

    expect(result.priceChangePct).toBeCloseTo(60, 1);
    expect(result.affectedMenus).toHaveLength(2);

    const geprek = result.affectedMenus.find((m) => m.menuId === 'geprek');
    expect(geprek).toBeDefined();
    expect(geprek?.hppDelta).toBe(675);
    expect(geprek?.optionA.find((c) => c.channelId === 'dine')?.priceDelta).toBeGreaterThanOrEqual(500);
    expect(geprek?.optionB.available).toBe(true);
    // 675 / 72 = 9.375 gr, which is > 30% of 25 gr (7.5 gr)
    expect(geprek?.optionB.warning).toBe('EXCEEDS_QUALITY_LIMIT');

    const bundle = result.affectedMenus.find((m) => m.menuId === 'bundle');
    expect(bundle).toBeDefined();
    expect(bundle?.hppDelta).toBe(675);
  });

  it('disables Option B for sembako menus with allowGramasiReduction = false', () => {
    const result = simulateIngredientSpike({
      ingredientId: 'telur',
      oldUnitCost: 26_000,
      newUnitCost: 30_000,
      channels: [channels[0]],
      channelPrices: [{ menuId: 'telur1', channelId: 'dine', sellingPrice: 30_000 }],
      menus: [
        {
          id: 'telur1',
          name: 'Telur Ayam 1 kg',
          itemType: 'single',
          hiddenCost: 500,
          targetProfit: 3_000,
          allowGramasiReduction: false,
          recipeItems: [{ ingredientId: 'telur', qtyUsed: 1, unitCost: 26_000 }],
        },
      ],
    });

    expect(result.affectedMenus[0].optionB.available).toBe(false);
    expect(result.affectedMenus[0].optionB.reason).toBe('DISALLOWED_STANDARD_WEIGHT');
  });
});

describe('calcDailyBep', () => {
  it('calculates required units using weighted average contribution margin', () => {
    const res = calcDailyBep({
      dailyFixedCost: 150_000,
      sales: [
        { qty: 20, netUnitPrice: 15_000, hpp: 10_000 }, // CM = 5000 -> total 100k
        { qty: 10, netUnitPrice: 5_000, hpp: 1_500 }, // CM = 3500 -> total 35k
      ],
    });
    // avg CM = 135000 / 30 = 4500; ceil(150000 / 4500) = 34
    expect(res.achievable).toBe(true);
    expect(res.avgContributionMargin).toBe(4_500);
    expect(res.requiredUnits).toBe(34);
  });

  it('returns achievable: false when average CM <= 0 or total qty is 0', () => {
    expect(
      calcDailyBep({
        dailyFixedCost: 150_000,
        sales: [{ qty: 10, netUnitPrice: 10_000, hpp: 11_000 }],
      }),
    ).toEqual({
      achievable: false,
      avgContributionMargin: -1_000,
      requiredUnits: null,
    });

    expect(
      calcDailyBep({
        dailyFixedCost: 150_000,
        sales: [],
      }),
    ).toEqual({
      achievable: false,
      avgContributionMargin: 0,
      requiredUnits: null,
    });
  });
});

describe('classifyMenuMatrix', () => {
  it('returns INSUFFICIENT_DATA when closingDaysCount < 3', () => {
    const res = classifyMenuMatrix({
      closingDaysCount: 2,
      menuStats: [{ menuId: 'a', name: 'A', qtySold: 10, avgContributionMargin: 5_000 }],
    });
    expect(res.status).toBe('INSUFFICIENT_DATA');
    expect(res.items).toEqual([]);
  });

  it('classifies all 4 Kasavana-Smith quadrants accurately when days >= 3', () => {
    const res = classifyMenuMatrix({
      closingDaysCount: 5,
      menuStats: [
        { menuId: 'juara', name: 'Juara', qtySold: 30, avgContributionMargin: 8_000 },
        { menuId: 'capek', name: 'Capek Doang', qtySold: 30, avgContributionMargin: 2_000 },
        { menuId: 'harta', name: 'Harta Karun', qtySold: 5, avgContributionMargin: 9_000 },
        { menuId: 'beban', name: 'Beban', qtySold: 5, avgContributionMargin: 1_000 },
      ],
    });

    expect(res.status).toBe('OK');
    const byId = Object.fromEntries(res.items.map((item) => [item.menuId, item.quadrant]));
    expect(byId.juara).toBe('juara');
    expect(byId.capek).toBe('capek_doang');
    expect(byId.harta).toBe('harta_karun');
    expect(byId.beban).toBe('beban');
  });
});
