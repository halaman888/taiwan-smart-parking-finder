import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Pencil,
  Ruler,
  Search,
  Star,
  Timer,
  User as UserIcon,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  ActiveParkingSession,
  ChainBrand,
  DestinationPlace,
  FavoriteLocation,
  ParkingLot,
  ParkingLotSupplement,
  ParkingType,
  PaymentMethod,
  PaymentProvider,
  SyncReport,
  UserVehicle,
} from './types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  BRAND_META,
  formatHeightMeters,
  formatParkingTypeLabel,
  isTaiwanHoliday,
} from './lib/pricing';
import { ParkingMap } from './components/ParkingMap';
import { LotDetailModal } from './components/LotDetailModal';
import { ActiveSessionTab } from './components/ActiveSessionTab';
import { ProfileSettingsTab } from './components/ProfileSettingsTab';
import {
  FavoriteLocationsModal,
  type FavoriteSlotDraft,
} from './components/FavoriteLocationsModal';

type TabKey = 'explore' | 'active' | 'profile';
type TopChainBrand = 'dodohome' | 'taiwan-parking' | '24tps';
type SortKey = 'distance' | 'rate' | 'spaces';

interface AutocompleteSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
}

const QUICK_DESTINATIONS = ['台北101', '板橋車站', '信義威秀影城', '台中逢甲夜市', '台南赤崁樓'];

function toTimestampMillis(val: ParkingLotSupplement['updatedAt'] | undefined): number {
  if (!val) return 0;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof val === 'object' && typeof val.toMillis === 'function') {
    return val.toMillis();
  }
  return 0;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [isDark, setIsDark] = useState(true);

  // Auth & Firestore user data
  const [user, setUser] = useState<User | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authFallbackUrl, setAuthFallbackUrl] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<UserVehicle[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [sessions, setSessions] = useState<ActiveParkingSession[]>([]);
  const [favorites, setFavorites] = useState<FavoriteLocation[]>([]);
  const [showFavoriteModal, setShowFavoriteModal] = useState(false);
  const [supplementsByLotId, setSupplementsByLotId] = useState<
    Record<string, ParkingLotSupplement>
  >({});

  // Search & Autocomplete
  const [searchInput, setSearchInput] = useState('台北101');
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [destination, setDestination] = useState<DestinationPlace | null>(null);
  const [lots, setLots] = useState<ParkingLot[]>([]);
  const [cityLabel, setCityLabel] = useState('台北市');
  const [liveSourceLabel, setLiveSourceLabel] = useState('載入即時車位中...');
  const [loadingLots, setLoadingLots] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [selectedLot, setSelectedLot] = useState<ParkingLot | null>(null);
  const [detailLot, setDetailLot] = useState<ParkingLot | null>(null);
  const [sheetExpanded, setSheetExpanded] = useState(false);

  // Filters & Display (multi-select credit-card chains)
  const [selectedBrands, setSelectedBrands] = useState<TopChainBrand[]>([]);
  const [flatOnly, setFlatOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [evOnly, setEvOnly] = useState(false);
  const [onlinePayOnly, setOnlinePayOnly] = useState(false);
  const [isHoliday, setIsHoliday] = useState(() => isTaiwanHoliday());
  const [sortBy, setSortBy] = useState<SortKey>('distance');

  const toggleBrand = (brand: TopChainBrand) => {
    setSelectedBrands((prev) =>
      prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]
    );
  };

  const sessionTokenRef = useRef<string | null>(null);
  const lastSearchKeyRef = useRef<string>('');
  const failedAutocompleteRef = useRef<boolean>(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Firebase Auth & Scoped Firestore Listeners
  useEffect(() => {
    let unsubVehicles: Unsubscribe | null = null;
    let unsubPayments: Unsubscribe | null = null;
    let unsubSessions: Unsubscribe | null = null;
    let unsubFavorites: Unsubscribe | null = null;
    let unsubSupplements: Unsubscribe | null = null;

    const cleanup = () => {
      unsubVehicles?.();
      unsubPayments?.();
      unsubSessions?.();
      unsubFavorites?.();
      unsubSupplements?.();
      unsubVehicles = null;
      unsubPayments = null;
      unsubSessions = null;
      unsubFavorites = null;
      unsubSupplements = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      cleanup();
      setUser(currentUser);
      if (!currentUser) {
        setVehicles([]);
        setPaymentMethods([]);
        setSessions([]);
        setFavorites([]);
        setSupplementsByLotId({});
        return;
      }

      setAuthNotice(null);
      setAuthFallbackUrl(null);

      unsubVehicles = onSnapshot(
        query(collection(db, 'userVehicles'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const list: UserVehicle[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserVehicle, 'id'>),
          }));
          list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
          setVehicles(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'userVehicles')
      );

      unsubPayments = onSnapshot(
        query(collection(db, 'paymentMethods'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const list: PaymentMethod[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PaymentMethod, 'id'>),
          }));
          list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
          setPaymentMethods(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'paymentMethods')
      );

      unsubSessions = onSnapshot(
        query(collection(db, 'activeParkingSessions'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const list: ActiveParkingSession[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ActiveParkingSession, 'id'>),
          }));
          list.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
          setSessions(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'activeParkingSessions')
      );

      unsubFavorites = onSnapshot(
        query(collection(db, 'favoriteLocations'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const list: FavoriteLocation[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FavoriteLocation, 'id'>),
          }));
          list.sort((a, b) => a.slotIndex - b.slotIndex);
          setFavorites(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'favoriteLocations')
      );

      unsubSupplements = onSnapshot(
        collection(db, 'parkingLotSupplements'),
        (snap) => {
          const nextMap: Record<string, ParkingLotSupplement> = {};
          for (const d of snap.docs) {
            const data = d.data() as Omit<ParkingLotSupplement, 'id'>;
            const key = data.lotId || d.id;
            const existing = nextMap[key];
            if (
              !existing ||
              toTimestampMillis(data.updatedAt) > toTimestampMillis(existing.updatedAt)
            ) {
              nextMap[key] = { id: d.id, ...data };
            }
          }
          setSupplementsByLotId(nextMap);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'parkingLotSupplements')
      );
    });

    return () => {
      cleanup();
      unsubAuth();
    };
  }, []);

  const ensureSignedIn = async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGoogle();
    if (res.needsStandaloneTab && res.standaloneUrl) {
      setAuthFallbackUrl(res.standaloneUrl);
      setAuthNotice(res.errorMessage || '請在新分頁開啟以完成 Google 登入。');
      return null;
    }
    if (res.errorMessage) {
      setAuthNotice(res.errorMessage);
      return null;
    }
    return res.user;
  };

  const fetchNearbyParking = async (dest: DestinationPlace) => {
    const key = `${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}`;
    if (lastSearchKeyRef.current === key) return;
    lastSearchKeyRef.current = key;

    setLoadingLots(true);
    setApiError(null);
    setSelectedLot(null);
    try {
      const resp = await fetch('/api/parking/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          center: { lat: dest.lat, lng: dest.lng },
          radiusMeters: 1200,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || `搜尋附近停車場失敗 (${resp.status})`);
      }
      setLots(data?.lots || []);
      setCityLabel(data?.city || '台灣');
      setLiveSourceLabel(
        data?.liveSourceLabel || (data?.tdxConfigured ? '即時空位連線中' : '無即時車位來源')
      );
    } catch (err) {
      lastSearchKeyRef.current = '';
      setApiError(err instanceof Error ? err.message : '無法連線至停車場搜尋服務。');
    } finally {
      setLoadingLots(false);
    }
  };

  const searchDestinationByText = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    setSearchInput(trimmed);
    setShowSuggestions(false);
    setLoadingLots(true);
    setApiError(null);
    try {
      const resp = await fetch('/api/places/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: trimmed }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || `目的地搜尋失敗 (${resp.status})`);
      }
      const first = data?.places?.[0];
      if (!first?.location) {
        setApiError(`找不到「${trimmed}」的座標位置，請嘗試輸入更完整的台灣地標或地址。`);
        setLoadingLots(false);
        return;
      }
      const dest: DestinationPlace = {
        placeId: first.id,
        name: first.displayName?.text || trimmed,
        address: first.formattedAddress || '',
        lat: first.location.latitude,
        lng: first.location.longitude,
      };
      setDestination(dest);
      lastSearchKeyRef.current = '';
      await fetchNearbyParking(dest);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : '無法搜尋目的地。');
      setLoadingLots(false);
    }
  };

  useEffect(() => {
    void searchDestinationByText('台北101');
  }, []);

  // Debounced Places Autocomplete (350ms, sessionToken reuse, halt on 4xx)
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!showSuggestions || trimmed.length < 2 || failedAutocompleteRef.current) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        sessionTokenRef.current ??= crypto.randomUUID();
        const resp = await fetch('/api/places/autocomplete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: trimmed,
            sessionToken: sessionTokenRef.current,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok) {
          if (resp.status === 400 || resp.status === 403 || resp.status === 429) {
            failedAutocompleteRef.current = true;
          }
          setApiError(data?.error || `地點自動完成失敗 (${resp.status})`);
          return;
        }
        const mapped: AutocompleteSuggestion[] = (data?.suggestions || [])
          .map((s: {
            placePrediction?: {
              placeId?: string;
              text?: { text?: string };
              structuredFormat?: {
                mainText?: { text?: string };
                secondaryText?: { text?: string };
              };
            };
          }) => {
            const pred = s.placePrediction;
            if (!pred?.placeId) return null;
            return {
              placeId: pred.placeId,
              mainText: pred.structuredFormat?.mainText?.text || pred.text?.text || '',
              secondaryText: pred.structuredFormat?.secondaryText?.text || '',
              fullText: pred.text?.text || '',
            };
          })
          .filter(Boolean);
        setSuggestions(mapped);
      } catch {
        // swallow transient abort
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchInput, showSuggestions]);

  const handleSelectSuggestion = async (item: AutocompleteSuggestion) => {
    setSearchInput(item.mainText);
    setShowSuggestions(false);
    setSuggestions([]);
    setLoadingLots(true);
    setApiError(null);
    try {
      const tokenParam = sessionTokenRef.current
        ? `?sessionToken=${encodeURIComponent(sessionTokenRef.current)}`
        : '';
      const resp = await fetch(`/api/places/${encodeURIComponent(item.placeId)}${tokenParam}`);
      const data = await resp.json().catch(() => null);
      sessionTokenRef.current = null;
      if (!resp.ok || !data?.location) {
        throw new Error(data?.error || '無法取得該地點詳細座標');
      }
      const dest: DestinationPlace = {
        placeId: data.id || item.placeId,
        name: data.displayName?.text || item.mainText,
        address: data.formattedAddress || item.secondaryText,
        lat: data.location.latitude,
        lng: data.location.longitude,
      };
      setDestination(dest);
      lastSearchKeyRef.current = '';
      await fetchNearbyParking(dest);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : '取得地點座標失敗');
      setLoadingLots(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setApiError('您的瀏覽器不支援 GPS 定位功能。');
      return;
    }
    setLoadingLots(true);
    setApiError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const dest: DestinationPlace = {
          placeId: 'current-gps',
          name: '目前 GPS 位置',
          address: `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setSearchInput('目前 GPS 位置');
        setDestination(dest);
        lastSearchKeyRef.current = '';
        await fetchNearbyParking(dest);
      },
      () => {
        setLoadingLots(false);
        setApiError('無法取得 GPS 定位權限，請改以搜尋框輸入台灣目的地。');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Merge Firestore community supplements onto live Places + Open Data parking lots
  const mergedLots = useMemo(() => {
    return lots.map((lot) => {
      const sup = supplementsByLotId[lot.id];
      if (!sup) return lot;
      return {
        ...lot,
        brand: sup.brand || lot.brand,
        parkingType: sup.parkingType || lot.parkingType,
        heightLimitCm: Number(sup.heightLimitCm || lot.heightLimitCm),
        weekdayRatePerHour: Number(sup.weekdayRatePerHour ?? lot.weekdayRatePerHour),
        holidayRatePerHour: Number(sup.holidayRatePerHour ?? lot.holidayRatePerHour),
        dailyMaxWeekday: Number(sup.dailyMaxWeekday ?? lot.dailyMaxWeekday),
        dailyMaxHoliday: Number(sup.dailyMaxHoliday ?? lot.dailyMaxHoliday),
        rateNote: sup.rateNote || lot.rateNote,
        rateSource: sup.source || 'community',
        hasEvCharging: Boolean(sup.hasEvCharging || lot.hasEvCharging),
        supportsOnlinePayment:
          typeof sup.supportsOnlinePayment === 'boolean'
            ? sup.supportsOnlinePayment
            : lot.supportsOnlinePayment,
        paymentUrl: sup.supportsOnlinePayment ? sup.paymentUrl || lot.paymentUrl : '',
      };
    });
  }, [lots, supplementsByLotId]);

  const brandCounts = useMemo(() => {
    const counts: Record<TopChainBrand, number> = {
      dodohome: 0,
      'taiwan-parking': 0,
      '24tps': 0,
    };
    for (const lot of mergedLots) {
      if (lot.brand === 'dodohome' || lot.brand === 'taiwan-parking' || lot.brand === '24tps') {
        counts[lot.brand] += 1;
      }
    }
    return counts;
  }, [mergedLots]);

  const filteredLots = useMemo(() => {
    const filtered = mergedLots.filter((lot) => {
      if (
        selectedBrands.length > 0 &&
        !(selectedBrands as ChainBrand[]).includes(lot.brand)
      ) {
        return false;
      }
      if (flatOnly && lot.parkingType !== 'flat') return false;
      if (availableOnly && lot.availableSpaces <= 0) return false;
      if (evOnly && !lot.hasEvCharging) return false;
      if (onlinePayOnly && !lot.supportsOnlinePayment) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'spaces') return b.availableSpaces - a.availableSpaces;
      if (sortBy === 'rate') {
        const rateA = isHoliday ? a.holidayRatePerHour : a.weekdayRatePerHour;
        const rateB = isHoliday ? b.holidayRatePerHour : b.weekdayRatePerHour;
        if (rateA !== rateB) return rateA - rateB;
      }
      return a.walkingMeters - b.walkingMeters;
    });
  }, [
    mergedLots,
    selectedBrands,
    flatOnly,
    availableOnly,
    evOnly,
    onlinePayOnly,
    sortBy,
    isHoliday,
  ]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === 'active') || null,
    [sessions]
  );
  const historySessions = useMemo(
    () => sessions.filter((s) => s.status === 'completed').slice(0, 15),
    [sessions]
  );
  const defaultVehicle = vehicles.find((v) => v.isDefault) || vehicles[0];

  // Firestore Write Actions
  const handleStartSession = async ({
    lot,
    vehiclePlate,
    freeHours,
  }: {
    lot: ParkingLot;
    vehiclePlate: string;
    freeHours: number;
  }) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;

    try {
      if (activeSession) {
        await updateDoc(doc(db, 'activeParkingSessions', activeSession.id), {
          status: 'completed',
          endedAt: new Date().toISOString(),
        });
      }

      await addDoc(collection(db, 'activeParkingSessions'), {
        ownerId: currentUser.uid,
        lotId: lot.id,
        lotName: lot.name.slice(0, 120),
        lotBrand: lot.brand,
        lotLat: lot.lat,
        lotLng: lot.lng,
        vehiclePlate: vehiclePlate.slice(0, 16),
        freeHours,
        reminderMinutesBefore: 15,
        startedAt: new Date().toISOString(),
        floor: '',
        spotNumber: '',
        memo: '',
        photoDataUrl: '',
        supportsOnlinePayment: lot.supportsOnlinePayment,
        paymentUrl: lot.supportsOnlinePayment ? lot.paymentUrl || '' : '',
        status: 'active',
      });
      setDetailLot(null);
      setActiveTab('active');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'activeParkingSessions');
    }
  };

  const handleQuickManualStart = async ({
    lotName,
    vehiclePlate,
    freeHours,
  }: {
    lotName: string;
    vehiclePlate: string;
    freeHours: number;
  }) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await addDoc(collection(db, 'activeParkingSessions'), {
        ownerId: currentUser.uid,
        lotId: `manual_${Date.now()}`,
        lotName: lotName.slice(0, 120),
        lotBrand: 'other',
        lotLat: destination?.lat || 0,
        lotLng: destination?.lng || 0,
        vehiclePlate: vehiclePlate.slice(0, 16),
        freeHours,
        reminderMinutesBefore: 15,
        startedAt: new Date().toISOString(),
        floor: '',
        spotNumber: '',
        memo: '',
        photoDataUrl: '',
        supportsOnlinePayment: false,
        paymentUrl: '',
        status: 'active',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'activeParkingSessions');
    }
  };

  const handleUpdateSession = async (
    sessionId: string,
    patch: Partial<ActiveParkingSession>
  ) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, 'activeParkingSessions', sessionId), patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `activeParkingSessions/${sessionId}`);
    }
  };

  const handleEndSession = async (sessionId: string) => {
    await handleUpdateSession(sessionId, {
      status: 'completed',
      endedAt: new Date().toISOString(),
    });
  };

  const handleDeleteSession = async (sessionId: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await deleteDoc(doc(db, 'activeParkingSessions', sessionId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `activeParkingSessions/${sessionId}`);
    }
  };

  const handleAddVehicle = async (v: {
    plateNumber: string;
    nickname: string;
    vehicleHeightCm: number;
    isEv: boolean;
  }) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await addDoc(collection(db, 'userVehicles'), {
        ownerId: currentUser.uid,
        plateNumber: v.plateNumber,
        nickname: v.nickname,
        vehicleHeightCm: v.vehicleHeightCm,
        isEv: v.isEv,
        isDefault: vehicles.length === 0,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'userVehicles');
    }
  };

  const handleSetDefaultVehicle = async (targetId: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      const batch = writeBatch(db);
      for (const v of vehicles) {
        batch.update(doc(db, 'userVehicles', v.id), { isDefault: v.id === targetId });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'userVehicles');
    }
  };

  const handleDeleteVehicle = async (id: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await deleteDoc(doc(db, 'userVehicles', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `userVehicles/${id}`);
    }
  };

  const handleAddPaymentMethod = async (m: {
    provider: PaymentProvider;
    label: string;
    maskedDigits: string;
    supportedBrands: ChainBrand[];
    freeHoursPerDay: number;
  }) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await addDoc(collection(db, 'paymentMethods'), {
        ownerId: currentUser.uid,
        provider: m.provider,
        label: m.label,
        maskedDigits: m.maskedDigits,
        supportedBrands: m.supportedBrands,
        freeHoursPerDay: m.freeHoursPerDay,
        isDefault: paymentMethods.length === 0,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'paymentMethods');
    }
  };

  const handleSetDefaultPayment = async (targetId: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      const batch = writeBatch(db);
      for (const m of paymentMethods) {
        batch.update(doc(db, 'paymentMethods', m.id), { isDefault: m.id === targetId });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'paymentMethods');
    }
  };

  const handleDeletePayment = async (id: string) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      await deleteDoc(doc(db, 'paymentMethods', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `paymentMethods/${id}`);
    }
  };

  const handleUpdateSupplement = async (
    lotId: string,
    payload: {
      brand: ChainBrand;
      parkingType: ParkingType;
      heightLimitCm: number;
      weekdayRatePerHour: number;
      holidayRatePerHour: number;
      dailyMaxWeekday: number;
      dailyMaxHoliday: number;
      hasEvCharging: boolean;
      supportsOnlinePayment: boolean;
      rateNote: string;
    }
  ) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;

    const cleanLotId = lotId.slice(0, 150);
    const brandPaymentUrls: Record<ChainBrand, string> = {
      dodohome: 'https://www.dodohome.com.tw/',
      'taiwan-parking': 'https://www.taiwan-parking.com.tw/#/payment',
      '24tps': 'https://www.24tps.com.tw/',
      other: '',
    };
    const paymentUrl = payload.supportsOnlinePayment
      ? brandPaymentUrls[payload.brand] || ''
      : '';

    const docId = `${cleanLotId}__${currentUser.uid}`;
    const record = {
      ownerId: currentUser.uid,
      lotId: cleanLotId,
      brand: payload.brand,
      parkingType: payload.parkingType,
      heightLimitCm: Math.min(Math.max(Math.round(payload.heightLimitCm), 120), 450),
      weekdayRatePerHour: Math.min(Math.max(Math.round(payload.weekdayRatePerHour), 0), 500),
      holidayRatePerHour: Math.min(Math.max(Math.round(payload.holidayRatePerHour), 0), 500),
      dailyMaxWeekday: Math.min(Math.max(Math.round(payload.dailyMaxWeekday), 0), 3000),
      dailyMaxHoliday: Math.min(Math.max(Math.round(payload.dailyMaxHoliday), 0), 3000),
      rateNote: payload.rateNote.trim().slice(0, 200),
      totalSpaces: -1,
      availableSpaces: -1,
      hasEvCharging: Boolean(payload.hasEvCharging),
      supportsOnlinePayment: Boolean(payload.supportsOnlinePayment),
      paymentUrl,
      source: 'community' as const,
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'parkingLotSupplements', docId), record);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `parkingLotSupplements/${docId}`);
    }

    setDetailLot((prev) =>
      prev && prev.id === lotId
        ? {
            ...prev,
            ...payload,
            rateSource: 'community',
            paymentUrl: payload.supportsOnlinePayment ? paymentUrl || prev.paymentUrl : '',
          }
        : prev
    );
  };

  const handleSaveFavorites = async (drafts: FavoriteSlotDraft[]) => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    try {
      const batch = writeBatch(db);
      for (const slot of drafts) {
        const docId = `${currentUser.uid}__slot_${slot.slotIndex}`;
        const ref = doc(db, 'favoriteLocations', docId);
        const cleanQuery = slot.query.trim().slice(0, 120);
        const cleanLabel = (slot.label.trim() || cleanQuery).slice(0, 24);
        if (cleanQuery && cleanLabel) {
          batch.set(ref, {
            ownerId: currentUser.uid,
            slotIndex: slot.slotIndex,
            label: cleanLabel,
            query: cleanQuery,
            updatedAt: serverTimestamp(),
          });
        } else if (favorites.some((f) => f.slotIndex === slot.slotIndex)) {
          batch.delete(ref);
        }
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'favoriteLocations');
    }
  };

  const handleRunSync = async (): Promise<SyncReport | null> => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return null;
    const idToken = await currentUser.getIdToken();
    const resp = await fetch('/api/sync/operators', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      setApiError(data?.error || '無法執行場站同步');
      return null;
    }
    return data as SyncReport;
  };

  const bgMain = isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900';
  const surfacePanel = isDark
    ? 'bg-slate-900/95 border-slate-800'
    : 'bg-white/95 border-slate-200';

  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${bgMain}`}>
      {/* EXPLORE TAB */}
      {activeTab === 'explore' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Top Search & Quick Filter Bar */}
          <header className={`z-30 border-b px-3.5 pt-3 pb-2.5 shadow-sm backdrop-blur ${surfacePanel}`}>
            <div className="relative mx-auto flex max-w-6xl items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void searchDestinationByText(searchInput);
                }}
                className="relative flex-1"
              >
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => {
                    failedAutocompleteRef.current = false;
                    setShowSuggestions(true);
                  }}
                  onChange={(e) => {
                    failedAutocompleteRef.current = false;
                    setSearchInput(e.target.value);
                    setShowSuggestions(true);
                  }}
                  placeholder="搜尋台灣目的地（例：台北101、板橋車站、逢甲夜市）"
                  className={`w-full rounded-2xl border py-2.5 pr-4 pl-10 text-sm font-medium focus:border-amber-400 focus:outline-none ${
                    isDark
                      ? 'border-slate-700 bg-slate-950/90 text-white placeholder-slate-500'
                      : 'border-slate-300 bg-slate-50 text-slate-900 placeholder-slate-400'
                  }`}
                />

                {showSuggestions && suggestions.length > 0 && (
                  <div
                    className={`absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-2xl border shadow-2xl ${
                      isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
                    }`}
                  >
                    {suggestions.map((item) => (
                      <button
                        key={item.placeId}
                        type="button"
                        onClick={() => void handleSelectSuggestion(item)}
                        className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left hover:bg-amber-500/10"
                      >
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold">{item.mainText}</p>
                          {item.secondaryText && (
                            <p className="truncate text-xs text-slate-400">{item.secondaryText}</p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </form>

              <button
                type="button"
                onClick={handleUseCurrentLocation}
                title="定位目前位置"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-700 bg-slate-800/80 text-sky-400 hover:bg-slate-700"
              >
                <Crosshair className="h-4.5 w-4.5" />
              </button>

              {/* Weekday / Holiday rate quick switch */}
              <button
                type="button"
                onClick={() => setIsHoliday((v) => !v)}
                className={`flex h-10 shrink-0 items-center rounded-2xl border px-3 text-xs font-extrabold transition ${
                  isHoliday
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                }`}
              >
                {isHoliday ? '假日費率' : '平日費率'}
              </button>
            </div>

            {/* Customizable 3 Favorite Locations + Popular Hotspots */}
            <div className="no-scrollbar mx-auto mt-2 flex max-w-6xl items-center gap-1.5 overflow-x-auto">
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-amber-400">
                <Star className="h-3 w-3" />
                常用：
              </span>
              {([1, 2, 3] as const).map((slotIndex) => {
                const fav = favorites.find((f) => f.slotIndex === slotIndex);
                if (fav) {
                  return (
                    <button
                      key={slotIndex}
                      type="button"
                      onClick={() => void searchDestinationByText(fav.query)}
                      title={fav.query}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
                    >
                      {fav.label}
                    </button>
                  );
                }
                return (
                  <button
                    key={slotIndex}
                    type="button"
                    onClick={() => setShowFavoriteModal(true)}
                    className="shrink-0 rounded-lg border border-dashed border-slate-700 px-2 py-0.5 text-[11px] font-medium text-slate-400 hover:border-amber-400/60 hover:text-amber-300"
                  >
                    + 常用{slotIndex}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowFavoriteModal(true)}
                title="編輯 3 個常用地點"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] font-bold text-slate-300 hover:border-amber-400/50 hover:text-amber-300"
              >
                <Pencil className="h-2.5 w-2.5" />
                編輯
              </button>

              <span className="mx-1 h-3.5 w-px shrink-0 bg-slate-700/70" />

              <span className="shrink-0 text-[11px] font-semibold text-slate-500">熱門：</span>
              {QUICK_DESTINATIONS.map((spot) => (
                <button
                  key={spot}
                  type="button"
                  onClick={() => void searchDestinationByText(spot)}
                  className="shrink-0 rounded-lg bg-slate-800/60 px-2 py-0.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-700 hover:text-white"
                >
                  {spot}
                </button>
              ))}
            </div>

            {/* Horizontal Scrollable Quick Filter Chips */}
            <div className="no-scrollbar mx-auto mt-2.5 flex max-w-6xl items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedBrands([])}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-extrabold transition ${
                  selectedBrands.length === 0
                    ? 'border-amber-400 bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/30'
                    : isDark
                      ? 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-slate-500'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                全部
              </button>

              {/* First-Layer Highlighted Top-3 Credit-Card Discount Chains (Multi-Select) */}
              <div
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-1.5 py-1 ${
                  isDark
                    ? 'border-amber-400/45 bg-amber-500/10'
                    : 'border-amber-400/70 bg-amber-50'
                }`}
                role="group"
                aria-label="信用卡優惠連鎖場站複選篩選"
              >
                <button
                  type="button"
                  onClick={() => {
                    const allThree: TopChainBrand[] = ['dodohome', 'taiwan-parking', '24tps'];
                    setSelectedBrands((prev) => (prev.length === 3 ? [] : allThree));
                  }}
                  title="一鍵全選／取消三間信用卡優惠連鎖停車場"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold transition ${
                    selectedBrands.length === 3
                      ? 'bg-amber-400 text-slate-950'
                      : isDark
                        ? 'text-amber-300 hover:bg-amber-500/20'
                        : 'text-amber-800 hover:bg-amber-200/70'
                  }`}
                >
                  <CreditCard className="h-3 w-3" />
                  信用卡優惠
                </button>

                {(
                  [
                    {
                      id: 'dodohome',
                      label: '嘟嘟房',
                      dot: 'bg-orange-400',
                      activeClass:
                        'border-orange-300 bg-orange-500 text-white shadow-sm shadow-orange-500/40',
                      idleDark:
                        'border-orange-500/50 bg-orange-500/15 text-orange-200 hover:border-orange-400 hover:bg-orange-500/25',
                      idleLight:
                        'border-orange-300 bg-orange-100/90 text-orange-800 hover:bg-orange-200/80',
                      countActive: 'bg-white/25 text-white',
                      countIdle: isDark
                        ? 'bg-orange-500/25 text-orange-200'
                        : 'bg-orange-200 text-orange-900',
                    },
                    {
                      id: 'taiwan-parking',
                      label: '台灣聯通',
                      dot: 'bg-sky-400',
                      activeClass:
                        'border-sky-300 bg-sky-500 text-white shadow-sm shadow-sky-500/40',
                      idleDark:
                        'border-sky-500/50 bg-sky-500/15 text-sky-200 hover:border-sky-400 hover:bg-sky-500/25',
                      idleLight:
                        'border-sky-300 bg-sky-100/90 text-sky-800 hover:bg-sky-200/80',
                      countActive: 'bg-white/25 text-white',
                      countIdle: isDark
                        ? 'bg-sky-500/25 text-sky-200'
                        : 'bg-sky-200 text-sky-900',
                    },
                    {
                      id: '24tps',
                      label: '24TPS',
                      dot: 'bg-emerald-400',
                      activeClass:
                        'border-emerald-300 bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/40',
                      idleDark:
                        'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/25',
                      idleLight:
                        'border-emerald-300 bg-emerald-100/90 text-emerald-800 hover:bg-emerald-200/80',
                      countActive: 'bg-slate-950/20 text-slate-950',
                      countIdle: isDark
                        ? 'bg-emerald-500/25 text-emerald-200'
                        : 'bg-emerald-200 text-emerald-900',
                    },
                  ] as const
                ).map((chip) => {
                  const active = selectedBrands.includes(chip.id);
                  const count = brandCounts[chip.id];

                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleBrand(chip.id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold transition ${
                        active ? chip.activeClass : isDark ? chip.idleDark : chip.idleLight
                      }`}
                    >
                      {active ? (
                        <Check className="h-3 w-3 stroke-[3]" />
                      ) : (
                        <span className={`h-2 w-2 rounded-full ${chip.dot}`} />
                      )}
                      <span>{chip.label}</span>
                      <span
                        className={`font-mono-num rounded-full px-1.5 py-0 text-[10px] font-extrabold ${
                          active ? chip.countActive : chip.countIdle
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setFlatOnly((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  flatOnly
                    ? 'border-indigo-400 bg-indigo-500 text-white'
                    : isDark
                      ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                <Ruler className="h-3 w-3" />
                只看平面
              </button>

              <button
                type="button"
                onClick={() => setAvailableOnly((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  availableOnly
                    ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                    : isDark
                      ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                有空位
              </button>

              <button
                type="button"
                onClick={() => setEvOnly((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  evOnly
                    ? 'border-teal-400 bg-teal-500 text-slate-950'
                    : isDark
                      ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                <Zap className="h-3 w-3" />
                EV 充電
              </button>

              <button
                type="button"
                onClick={() => setOnlinePayOnly((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  onlinePayOnly
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : isDark
                      ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                <Wallet className="h-3 w-3" />
                線上繳費
              </button>
            </div>
          </header>

          {/* Main Split View: Map (top/left) + Bottom Sheet List (bottom/right) */}
          <main className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
            <section
              className={`relative w-full transition-all duration-300 lg:h-full lg:flex-1 ${
                sheetExpanded ? 'h-[24vh] min-h-[160px]' : 'h-[43vh] min-h-[250px]'
              }`}
            >
              <ParkingMap
                destination={destination}
                lots={filteredLots}
                selectedLot={selectedLot}
                onSelectLot={setSelectedLot}
                onOpenDetail={setDetailLot}
                isDark={isDark}
                isHoliday={isHoliday}
                apiError={apiError}
              />
            </section>

            {/* Bottom Sheet / Right Sidebar Parking List */}
            <section
              className={`flex min-h-0 flex-1 flex-col border-t lg:w-[440px] lg:flex-none lg:border-t-0 lg:border-l ${surfacePanel}`}
            >
              {/* Sheet Handle, Source Badge & Sort Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold">
                    <span className="font-mono-num text-amber-400">{filteredLots.length}</span> 座場站
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    {cityLabel} · {liveSourceLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'distance', label: '最近' },
                      { id: 'rate', label: '便宜' },
                      { id: 'spaces', label: '空位多' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSortBy(s.id)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                        sortBy === s.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => setSheetExpanded((v) => !v)}
                    className="ml-1 inline-flex items-center rounded-lg p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
                    aria-label="切換列表高度"
                  >
                    {sheetExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Scrollable List */}
              <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 pt-3 pb-24">
                {loadingLots ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-slate-400">
                    <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
                    <p className="text-xs font-semibold">正在探測周邊停車場與即時剩餘車位...</p>
                  </div>
                ) : filteredLots.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-14 text-center text-slate-400">
                    <AlertTriangle className="h-7 w-7 text-amber-400" />
                    <p className="text-sm font-bold text-slate-200">目前篩選條件下無符合場站</p>
                    <p className="text-xs">請嘗試切換「全部」或取消部分篩選條件。</p>
                    {(selectedBrands.length > 0 ||
                      flatOnly ||
                      availableOnly ||
                      evOnly ||
                      onlinePayOnly) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBrands([]);
                          setFlatOnly(false);
                          setAvailableOnly(false);
                          setEvOnly(false);
                          setOnlinePayOnly(false);
                        }}
                        className="mt-1 rounded-full bg-amber-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
                      >
                        重設篩選，顯示全部場站
                      </button>
                    )}
                  </div>
                ) : (
                  filteredLots.map((lot) => {
                    const brand = BRAND_META[lot.brand];
                    const hourlyRate = isHoliday ? lot.holidayRatePerHour : lot.weekdayRatePerHour;
                    const isSelected = selectedLot?.id === lot.id;
                    const heightWarning =
                      defaultVehicle && defaultVehicle.vehicleHeightCm > lot.heightLimitCm;

                    const topChainCardStyle =
                      lot.brand === 'dodohome'
                        ? isDark
                          ? 'border-orange-500/40 border-l-4 border-l-orange-500 bg-orange-500/[0.06] hover:border-orange-400/70'
                          : 'border-orange-200 border-l-4 border-l-orange-500 bg-orange-50/60 hover:border-orange-300'
                        : lot.brand === 'taiwan-parking'
                          ? isDark
                            ? 'border-sky-500/40 border-l-4 border-l-sky-500 bg-sky-500/[0.06] hover:border-sky-400/70'
                            : 'border-sky-200 border-l-4 border-l-sky-500 bg-sky-50/60 hover:border-sky-300'
                          : lot.brand === '24tps'
                            ? isDark
                              ? 'border-emerald-500/40 border-l-4 border-l-emerald-500 bg-emerald-500/[0.06] hover:border-emerald-400/70'
                              : 'border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50/60 hover:border-emerald-300'
                            : isDark
                              ? 'border-slate-800 bg-slate-900/90 hover:border-slate-700'
                              : 'border-slate-200 bg-white hover:border-slate-300';

                    return (
                      <article
                        key={lot.id}
                        onClick={() => setSelectedLot(lot)}
                        className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                          isSelected
                            ? `${
                                lot.brand === 'dodohome'
                                  ? 'border-l-4 border-l-orange-500'
                                  : lot.brand === 'taiwan-parking'
                                    ? 'border-l-4 border-l-sky-500'
                                    : lot.brand === '24tps'
                                      ? 'border-l-4 border-l-emerald-500'
                                      : ''
                              } border-amber-400 bg-amber-500/10 shadow-md`
                            : topChainCardStyle
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${brand.bgClass} ${brand.textClass} ${brand.borderClass}`}
                              >
                                {brand.label}
                              </span>
                              {brand.isTopChain && (
                                <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                                  <CreditCard className="h-2.5 w-2.5" />
                                  信用卡優惠
                                </span>
                              )}
                              <span className="text-[11px] font-semibold text-slate-400">
                                步行 {lot.walkingMinutes} 分
                              </span>
                              {lot.isOpenNow === true && (
                                <span className="text-[10px] font-bold text-emerald-400">營業中</span>
                              )}
                              {lot.isOpenNow === false && (
                                <span className="text-[10px] font-bold text-rose-400">休息中</span>
                              )}
                            </div>

                            <h3 className="truncate text-sm font-extrabold">{lot.name}</h3>
                            <p className="mt-0.5 truncate text-[11px] text-slate-400">
                              {lot.address}
                            </p>
                          </div>

                          {/* Simple Hourly Rate Only */}
                          <div className="shrink-0 text-right">
                            <p className="font-mono-num text-lg font-extrabold text-amber-400">
                              ${hourlyRate}
                              <span className="text-[11px] font-semibold text-slate-400">/時</span>
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {isHoliday ? '假日' : '平日'}
                              {lot.rateSource !== 'reference' ? ' · 官方' : ''}
                            </p>
                          </div>
                        </div>

                        {/* Live Availability & Specs Chips */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          {lot.availableSpaces >= 0 ? (
                            <span
                              className={`font-mono-num rounded-lg px-2 py-0.5 font-extrabold ${
                                lot.availableSpaces > 5
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : lot.availableSpaces > 0
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              剩餘 {lot.availableSpaces}
                              {lot.totalSpaces > 0 ? ` / ${lot.totalSpaces}` : ''} 格
                            </span>
                          ) : (
                            <span className="rounded-lg bg-slate-800 px-2 py-0.5 font-medium text-slate-400">
                              無即時車位資訊
                            </span>
                          )}

                          <span
                            className={`rounded-lg px-2 py-0.5 font-semibold ${
                              lot.parkingType === 'flat'
                                ? 'bg-indigo-500/15 text-indigo-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {formatParkingTypeLabel(lot.parkingType)}
                          </span>

                          <span
                            className={`rounded-lg px-2 py-0.5 font-semibold ${
                              heightWarning
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            限高 {formatHeightMeters(lot.heightLimitCm)}
                          </span>

                          {lot.hasEvCharging && (
                            <span className="inline-flex items-center gap-0.5 rounded-lg bg-teal-500/15 px-2 py-0.5 font-bold text-teal-300">
                              <Zap className="h-3 w-3" />
                              EV{lot.evConnectorCount > 0 ? ` (${lot.evConnectorCount})` : ''}
                            </span>
                          )}

                          {lot.supportsOnlinePayment ? (
                            <span className="rounded-lg bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-300">
                              線上繳費
                            </span>
                          ) : (
                            <span className="rounded-lg bg-slate-800/80 px-2 py-0.5 text-slate-500">
                              現場繳費機
                            </span>
                          )}
                        </div>

                        {/* Card Footer Actions */}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5">
                          <span className="text-[11px] text-slate-400">
                            平日 ${lot.weekdayRatePerHour}/時 · 假日 ${lot.holidayRatePerHour}/時
                          </span>
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&destination=${lot.lat},${lot.lng}&travelmode=driving`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
                            >
                              <Navigation className="h-3 w-3" />
                              導航
                            </a>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailLot(lot);
                              }}
                              className="rounded-xl bg-amber-500 px-2.5 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
                            >
                              詳情 / 計時
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          </main>
        </div>
      )}

      {/* ACTIVE PARKING SESSION TAB */}
      {activeTab === 'active' && (
        <div className="flex-1 overflow-y-auto">
          <ActiveSessionTab
            isDark={isDark}
            activeSession={activeSession}
            historySessions={historySessions}
            vehicles={vehicles}
            onUpdateSession={handleUpdateSession}
            onEndSession={handleEndSession}
            onDeleteSession={handleDeleteSession}
            onQuickManualStart={handleQuickManualStart}
            onGoExplore={() => setActiveTab('explore')}
          />
        </div>
      )}

      {/* PROFILE & SETTINGS TAB */}
      {activeTab === 'profile' && (
        <div className="flex-1 overflow-y-auto">
          <ProfileSettingsTab
            user={user}
            isDark={isDark}
            onToggleDark={() => setIsDark((d) => !d)}
            onSignIn={async () => {
              await ensureSignedIn();
            }}
            onSignOut={signOutUser}
            authFallbackUrl={authFallbackUrl}
            authNotice={authNotice}
            vehicles={vehicles}
            paymentMethods={paymentMethods}
            onAddVehicle={handleAddVehicle}
            onSetDefaultVehicle={handleSetDefaultVehicle}
            onDeleteVehicle={handleDeleteVehicle}
            onAddPaymentMethod={handleAddPaymentMethod}
            onSetDefaultPayment={handleSetDefaultPayment}
            onDeletePayment={handleDeletePayment}
            onRunSync={handleRunSync}
          />
        </div>
      )}

      {/* Bottom Tab Navigation */}
      <nav
        className={`fixed right-0 bottom-0 left-0 z-40 border-t px-4 py-2 backdrop-blur-md ${surfacePanel}`}
      >
        <div className="mx-auto grid max-w-lg grid-cols-3 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('explore')}
            className={`flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-xs font-bold transition ${
              activeTab === 'explore' ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MapPin className="h-5 w-5" />
            <span>找車位</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`relative flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-xs font-bold transition ${
              activeTab === 'active' ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="relative">
              <Timer className="h-5 w-5" />
              {activeSession && (
                <span className="absolute -top-0.5 -right-1 h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400" />
              )}
              {activeSession && (
                <span className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-emerald-400" />
              )}
            </div>
            <span>{activeSession ? '停車中 ●' : '停車中'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-xs font-bold transition ${
              activeTab === 'profile' ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserIcon className="h-5 w-5" />
            <span>我的設定</span>
          </button>
        </div>
      </nav>

      {/* Parking Lot Detail Modal */}
      {detailLot && (
        <LotDetailModal
          lot={detailLot}
          isDark={isDark}
          isHoliday={isHoliday}
          vehicles={vehicles}
          onClose={() => setDetailLot(null)}
          onStartSession={handleStartSession}
          onUpdateSupplement={handleUpdateSupplement}
        />
      )}

      {/* Customizable 3 Favorite Locations Modal */}
      {showFavoriteModal && (
        <FavoriteLocationsModal
          isDark={isDark}
          favorites={favorites}
          currentDestinationName={destination?.name || searchInput}
          onClose={() => setShowFavoriteModal(false)}
          onSave={handleSaveFavorites}
        />
      )}
    </div>
  );
}
