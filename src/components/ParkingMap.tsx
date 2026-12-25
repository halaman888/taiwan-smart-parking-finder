import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, CreditCard, Navigation, Zap } from 'lucide-react';
import type { DestinationPlace, ParkingLot } from '../types';
import { BRAND_META, formatHeightMeters } from '../lib/pricing';

interface ParkingMapProps {
  destination: DestinationPlace | null;
  lots: ParkingLot[];
  selectedLot: ParkingLot | null;
  onSelectLot: (lot: ParkingLot | null) => void;
  onOpenDetail: (lot: ParkingLot) => void;
  isDark: boolean;
  isHoliday: boolean;
  apiError: string | null;
}

function MapViewportSync({
  destination,
  selectedLot,
}: {
  destination: DestinationPlace | null;
  selectedLot: ParkingLot | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !destination) return;
    map.panTo({ lat: destination.lat, lng: destination.lng });
    map.setZoom(15);
  }, [map, destination?.lat, destination?.lng]);

  useEffect(() => {
    if (!map || !selectedLot) return;
    map.panTo({ lat: selectedLot.lat, lng: selectedLot.lng });
  }, [map, selectedLot?.id]);

  return null;
}

export function ParkingMap({
  destination,
  lots,
  selectedLot,
  onSelectLot,
  onOpenDetail,
  isDark,
  isHoliday,
  apiError,
}: ParkingMapProps) {
  const buildApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const buildMapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
  const [apiKey, setApiKey] = useState<string>(buildApiKey);
  const [mapId, setMapId] = useState<string>(buildMapId);
  const [loadingConfig, setLoadingConfig] = useState<boolean>(!buildApiKey);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (buildApiKey) return;
    let active = true;
    fetch('/api/maps-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.apiKey) setApiKey(String(data.apiKey));
        if (data?.mapId) setMapId(String(data.mapId));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, [buildApiKey]);

  useEffect(() => {
    const win = window as unknown as { gm_authFailure?: () => void };
    win.gm_authFailure = () => {
      setAuthError('地圖驗證失敗（gm_authFailure），請檢查網域限制或稍後重新整理。');
    };
    return () => {
      win.gm_authFailure = undefined;
    };
  }, []);

  if (loadingConfig) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-900 text-xs font-semibold text-slate-400">
        正在載入地圖設定...
      </div>
    );
  }

  if (!apiKey || authError) {
    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center gap-3 bg-slate-900 p-6 text-center text-amber-200"
      >
        <AlertTriangle className="h-8 w-8 text-amber-400" />
        <p className="text-sm font-semibold">
          {authError || '缺少地圖設定（VITE_GOOGLE_MAPS_API_KEY），無法載入互動地圖。'}
        </p>
        {apiError && <p className="text-xs text-rose-300">{apiError}</p>}
      </div>
    );
  }

  const defaultCenter = destination
    ? { lat: destination.lat, lng: destination.lng }
    : { lat: 25.033964, lng: 121.564468 };

  const getHourlyRate = (lot: ParkingLot) =>
    isHoliday ? lot.holidayRatePerHour : lot.weekdayRatePerHour;

  return (
    <div className="relative h-full w-full">
      {apiError && (
        <div
          role="alert"
          className="absolute top-3 right-3 left-3 z-20 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/90 px-3.5 py-2.5 text-xs font-medium text-rose-100 shadow-lg backdrop-blur"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{apiError}</span>
        </div>
      )}

      <APIProvider apiKey={apiKey} language="zh-TW" region="TW">
        <GoogleMap
          defaultCenter={defaultCenter}
          defaultZoom={15}
          mapId={mapId}
          colorScheme={isDark ? 'DARK' : 'LIGHT'}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          style={{ width: '100%', height: '100%' }}
        >
          <MapViewportSync destination={destination} selectedLot={selectedLot} />

          {destination && (
            <AdvancedMarker
              position={{ lat: destination.lat, lng: destination.lng }}
              title={destination.name}
              zIndex={40}
            >
              <div className="flex flex-col items-center">
                <div className="rounded-full border-2 border-white bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-lg">
                  {destination.name.slice(0, 12)}
                </div>
                <div className="h-3 w-3 -translate-y-1 rotate-45 border-r-2 border-b-2 border-white bg-indigo-600" />
              </div>
            </AdvancedMarker>
          )}

          {lots.map((lot) => {
            const brand = BRAND_META[lot.brand];
            const isSelected = selectedLot?.id === lot.id;
            const hourlyRate = getHourlyRate(lot);
            const hasLiveSpaces = lot.availableSpaces >= 0;

            return (
              <AdvancedMarker
                key={lot.id}
                position={{ lat: lot.lat, lng: lot.lng }}
                title={`${brand.isTopChain ? `[信用卡優惠・${brand.label}] ` : ''}${lot.name}`}
                zIndex={isSelected ? 120 : brand.isTopChain ? 70 : 10}
                onClick={() => onSelectLot(lot)}
              >
                {brand.isTopChain ? (
                  <div
                    className={`flex flex-col items-center transition-transform ${
                      isSelected ? 'scale-115' : 'hover:scale-108'
                    }`}
                  >
                    <div
                      className={`flex items-center gap-1.5 rounded-full border-2 border-white px-2.5 py-1 text-xs font-extrabold text-white ${
                        isSelected ? 'ring-3 ring-amber-300' : ''
                      }`}
                      style={{
                        backgroundColor: brand.pinBg,
                        boxShadow: `0 4px 14px ${brand.color}AA, 0 0 0 1px ${brand.pinBorder}`,
                      }}
                    >
                      <CreditCard className="h-3.5 w-3.5 shrink-0 text-amber-100" />
                      <span className="whitespace-nowrap">{brand.label}</span>
                      <span className="font-mono-num rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] whitespace-nowrap">
                        {hasLiveSpaces
                          ? lot.availableSpaces > 0
                            ? `餘${lot.availableSpaces} · $${hourlyRate}`
                            : `滿位 · $${hourlyRate}`
                          : `$${hourlyRate}/h`}
                      </span>
                    </div>
                    <div
                      className="h-2.5 w-2.5 -translate-y-1 rotate-45 border-r-2 border-b-2 border-white"
                      style={{ backgroundColor: brand.pinBg }}
                    />
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-sm transition-all ${
                      isSelected
                        ? 'scale-115 border-amber-400 bg-yellow-200/90 text-slate-900 ring-2 ring-amber-300'
                        : isDark
                          ? 'border-yellow-200/45 bg-yellow-200/25 text-yellow-100 hover:bg-yellow-200/45'
                          : 'border-amber-500/45 bg-yellow-200/25 text-amber-950 hover:bg-yellow-200/50'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-black ${
                        isSelected
                          ? 'bg-amber-400/80 text-slate-950'
                          : isDark
                            ? 'bg-yellow-200/30 text-yellow-100'
                            : 'bg-yellow-400/40 text-amber-950'
                      }`}
                    >
                      P
                    </span>
                    <span className="font-mono-num whitespace-nowrap">
                      {hasLiveSpaces
                        ? lot.availableSpaces > 0
                          ? `餘${lot.availableSpaces} · $${hourlyRate}`
                          : `滿位`
                        : `$${hourlyRate}/h`}
                    </span>
                  </div>
                )}
              </AdvancedMarker>
            );
          })}

          {selectedLot && (
            <InfoWindow
              position={{ lat: selectedLot.lat, lng: selectedLot.lng }}
              onCloseClick={() => onSelectLot(null)}
              pixelOffset={[0, -34]}
            >
              <div className="min-w-[220px] max-w-[265px] p-1 text-slate-900">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                    style={{ backgroundColor: BRAND_META[selectedLot.brand].pinBg }}
                  >
                    {BRAND_META[selectedLot.brand].label}
                  </span>
                  {BRAND_META[selectedLot.brand].isTopChain && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                      <CreditCard className="h-2.5 w-2.5" />
                      信用卡優惠
                    </span>
                  )}
                  <span className="text-[11px] font-semibold text-slate-600">
                    步行 {selectedLot.walkingMinutes} 分
                  </span>
                  {selectedLot.hasEvCharging && (
                    <Zap className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                </div>
                <h3 className="text-sm font-bold leading-snug text-slate-900">
                  {selectedLot.name}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {selectedLot.availableSpaces >= 0
                    ? `即時剩餘 ${selectedLot.availableSpaces}${selectedLot.totalSpaces > 0 ? ` / ${selectedLot.totalSpaces}` : ''} 格`
                    : '無即時車位資訊'}
                  {' · '}限高 {formatHeightMeters(selectedLot.heightLimitCm)}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="font-mono-num text-sm font-extrabold text-amber-600">
                    ${getHourlyRate(selectedLot)} / 小時
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(selectedLot)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Navigation className="h-3 w-3" />
                    詳情與導航
                  </button>
                </div>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </APIProvider>
    </div>
  );
}
