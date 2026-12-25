export type ChainBrand = 'dodohome' | 'taiwan-parking' | '24tps' | 'other';
export type ParkingType = 'flat' | 'mechanical' | 'mixed';
export type PaymentProvider = 'line_pay' | 'jkopay' | 'apple_pay' | 'google_pay' | 'credit_card';

export interface DestinationPlace {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
}

export interface ParkingLot {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  brand: ChainBrand;
  walkingMeters: number;
  walkingMinutes: number;
  isOpenNow: boolean | null;
  businessStatus: string;
  openingHours: string[];
  rating: number | null;
  userRatingCount: number;
  googleMapsUri: string;
  parkingType: ParkingType;
  heightLimitCm: number;
  weekdayRatePerHour: number;
  holidayRatePerHour: number;
  dailyMaxWeekday: number;
  dailyMaxHoliday: number;
  rateNote: string;
  rateSource: string;
  availableSpaces: number; // -1 means unavailable
  totalSpaces: number; // -1 means unknown
  availabilityUpdatedAt: string | null;
  hasEvCharging: boolean;
  evConnectorCount: number;
  supportsOnlinePayment: boolean;
  paymentUrl: string;
}

export interface UserVehicle {
  id: string;
  ownerId: string;
  plateNumber: string;
  nickname: string;
  vehicleHeightCm: number;
  isEv: boolean;
  isDefault: boolean;
  createdAt: string;
}

export interface PaymentMethod {
  id: string;
  ownerId: string;
  provider: PaymentProvider;
  label: string;
  maskedDigits?: string;
  supportedBrands?: ChainBrand[];
  freeHoursPerDay: number;
  isDefault: boolean;
  createdAt: string;
}

export interface ActiveParkingSession {
  id: string;
  ownerId: string;
  lotId: string;
  lotName: string;
  lotBrand: ChainBrand;
  lotLat: number;
  lotLng: number;
  vehiclePlate: string;
  freeHours: number;
  reminderMinutesBefore: number;
  startedAt: string;
  endedAt?: string;
  floor?: string;
  spotNumber?: string;
  memo?: string;
  photoDataUrl?: string;
  supportsOnlinePayment: boolean;
  paymentUrl?: string;
  status: 'active' | 'completed';
}

export interface ParkingLotSupplement {
  id: string;
  ownerId: string;
  lotId: string;
  brand: ChainBrand;
  parkingType: ParkingType;
  heightLimitCm: number;
  weekdayRatePerHour: number;
  holidayRatePerHour: number;
  dailyMaxWeekday: number;
  dailyMaxHoliday: number;
  rateNote: string;
  totalSpaces: number;
  availableSpaces: number;
  hasEvCharging: boolean;
  supportsOnlinePayment: boolean;
  paymentUrl: string;
  source: 'tdx' | 'dodohome' | 'taiwan-parking' | '24tps' | 'community';
  updatedAt: { toMillis?: () => number } | string;
}

export interface FavoriteLocation {
  id: string;
  ownerId: string;
  slotIndex: 1 | 2 | 3;
  label: string;
  query: string;
  updatedAt: { toMillis?: () => number } | string;
}

export interface SyncReport {
  syncedAt: string;
  operators: {
    brand: string;
    name: string;
    url: string;
    reachable: boolean;
    httpStatus: number;
    parsedCount: number;
    checkedAt: string;
    note: string;
  }[];
  tdx: {
    configured: boolean;
    syncedCities: string[];
    totalRealtimeLots: number;
    note: string;
  };
}
