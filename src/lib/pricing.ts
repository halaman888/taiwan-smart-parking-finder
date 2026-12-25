import type { ChainBrand, ParkingLot, PaymentMethod } from '../types';

export const BRAND_META: Record<
  ChainBrand,
  {
    label: string;
    shortLabel: string;
    color: string;
    bgClass: string;
    textClass: string;
    borderClass: string;
    pinBg: string;
    pinBorder: string;
    isTopChain: boolean;
  }
> = {
  dodohome: {
    label: '嘟嘟房',
    shortLabel: '嘟',
    color: '#F97316',
    bgClass: 'bg-orange-500/15',
    textClass: 'text-orange-400',
    borderClass: 'border-orange-500/40',
    pinBg: '#F97316',
    pinBorder: '#C2410C',
    isTopChain: true,
  },
  'taiwan-parking': {
    label: '台灣聯通',
    shortLabel: '聯',
    color: '#0EA5E9',
    bgClass: 'bg-sky-500/15',
    textClass: 'text-sky-400',
    borderClass: 'border-sky-500/40',
    pinBg: '#0EA5E9',
    pinBorder: '#0369A1',
    isTopChain: true,
  },
  '24tps': {
    label: '24TPS',
    shortLabel: '24',
    color: '#10B981',
    bgClass: 'bg-emerald-500/15',
    textClass: 'text-emerald-400',
    borderClass: 'border-emerald-500/40',
    pinBg: '#10B981',
    pinBorder: '#047857',
    isTopChain: true,
  },
  other: {
    label: '一般場站',
    shortLabel: 'P',
    color: '#64748B',
    bgClass: 'bg-slate-500/15',
    textClass: 'text-slate-400',
    borderClass: 'border-slate-500/30',
    pinBg: '#475569',
    pinBorder: '#1E293B',
    isTopChain: false,
  },
};

export function isTaiwanHoliday(date = new Date()): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

export interface FeeEstimate {
  rawCost: number;
  discountHoursApplied: number;
  discountSaved: number;
  finalCost: number;
  hourlyRate: number;
  dailyMax: number;
  isHoliday: boolean;
  capApplied: boolean;
  eligibleForCreditCard: boolean;
}

/**
 * Calculates estimated parking fee based on weekday/holiday hourly rates,
 * daily cap, and optional credit-card free parking hours for the 3 major chains.
 */
export function estimateParkingFee(
  lot: ParkingLot,
  durationHours: number,
  options: {
    isHoliday: boolean;
    applyCreditCard: boolean;
    creditCardFreeHours: number;
    userPaymentMethods?: PaymentMethod[];
  }
): FeeEstimate {
  const hourlyRate = options.isHoliday ? lot.holidayRatePerHour : lot.weekdayRatePerHour;
  const dailyMax = options.isHoliday ? lot.dailyMaxHoliday : lot.dailyMaxWeekday;

  const rawUncapped = Math.ceil(durationHours * hourlyRate);
  const rawCost = dailyMax > 0 ? Math.min(rawUncapped, dailyMax) : rawUncapped;

  // Determine free hours for this lot brand
  let effectiveFreeHours = 0;
  let eligibleForCreditCard = false;

  if (options.applyCreditCard && BRAND_META[lot.brand].isTopChain) {
    eligibleForCreditCard = true;
    // Check if user configured a credit card specifically matching this brand
    const matchingCard = (options.userPaymentMethods || [])
      .filter(
        (m) =>
          m.provider === 'credit_card' &&
          m.freeHoursPerDay > 0 &&
          (!m.supportedBrands?.length || m.supportedBrands.includes(lot.brand))
      )
      .sort((a, b) => b.freeHoursPerDay - a.freeHoursPerDay)[0];

    effectiveFreeHours = matchingCard
      ? Math.max(options.creditCardFreeHours, matchingCard.freeHoursPerDay)
      : options.creditCardFreeHours;
  }

  const discountHoursApplied = Math.min(durationHours, effectiveFreeHours);
  const billableHours = Math.max(0, durationHours - discountHoursApplied);
  const discountedUncapped = Math.ceil(billableHours * hourlyRate);
  const capApplied = dailyMax > 0 && discountedUncapped > dailyMax;
  const finalCost = dailyMax > 0 ? Math.min(discountedUncapped, dailyMax) : discountedUncapped;
  const discountSaved = Math.max(0, rawCost - finalCost);

  return {
    rawCost,
    discountHoursApplied,
    discountSaved,
    finalCost,
    hourlyRate,
    dailyMax,
    isHoliday: options.isHoliday,
    capApplied,
    eligibleForCreditCard,
  };
}

export function formatHeightMeters(cm: number): string {
  return `${(cm / 100).toFixed(1)}m`;
}

export function formatParkingTypeLabel(type: ParkingLot['parkingType']): string {
  switch (type) {
    case 'flat':
      return '平面車位';
    case 'mechanical':
      return '機械車位';
    case 'mixed':
      return '平面 / 機械混合';
  }
}

export function buildNavigationUrls(lat: number, lng: number, name: string) {
  const encodedName = encodeURIComponent(name);
  return {
    googleMaps: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`,
    appleMaps: `https://maps.apple.com/?daddr=${lat},${lng}&q=${encodedName}&dirflg=d`,
  };
}
