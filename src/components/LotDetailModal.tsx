import React, { useState } from 'react';
import {
  AlertTriangle,
  Car,
  Check,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  Navigation,
  Ruler,
  Timer,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type { ChainBrand, ParkingLot, ParkingType, UserVehicle } from '../types';
import {
  BRAND_META,
  buildNavigationUrls,
  formatHeightMeters,
  formatParkingTypeLabel,
} from '../lib/pricing';

interface LotDetailModalProps {
  lot: ParkingLot;
  isDark: boolean;
  isHoliday: boolean;
  vehicles: UserVehicle[];
  onClose: () => void;
  onStartSession: (params: {
    lot: ParkingLot;
    vehiclePlate: string;
    freeHours: number;
  }) => Promise<void>;
  onUpdateSupplement: (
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
  ) => Promise<void>;
}

export function LotDetailModal({
  lot,
  isDark,
  isHoliday,
  vehicles,
  onClose,
  onStartSession,
  onUpdateSupplement,
}: LotDetailModalProps) {
  const brand = BRAND_META[lot.brand];
  const defaultVehicle = vehicles.find((v) => v.isDefault) || vehicles[0];
  const [selectedPlate, setSelectedPlate] = useState(defaultVehicle?.plateNumber || '');
  const [sessionFreeHours, setSessionFreeHours] = useState<number>(
    brand.isTopChain ? 2 : 0
  );
  const [starting, setStarting] = useState(false);
  const [copiedPlate, setCopiedPlate] = useState(false);
  const [showEditSpecs, setShowEditSpecs] = useState(false);
  const [savingSpecs, setSavingSpecs] = useState(false);
  const [specSavedMsg, setSpecSavedMsg] = useState<string | null>(null);

  const [editBrand, setEditBrand] = useState<ChainBrand>(lot.brand);
  const [editType, setEditType] = useState<ParkingType>(lot.parkingType);
  const [editHeightCm, setEditHeightCm] = useState<number>(lot.heightLimitCm);
  const [editWeekdayRate, setEditWeekdayRate] = useState<number>(lot.weekdayRatePerHour);
  const [editHolidayRate, setEditHolidayRate] = useState<number>(lot.holidayRatePerHour);
  const [editMaxWeekday, setEditMaxWeekday] = useState<number>(lot.dailyMaxWeekday);
  const [editMaxHoliday, setEditMaxHoliday] = useState<number>(lot.dailyMaxHoliday);
  const [editEv, setEditEv] = useState<boolean>(lot.hasEvCharging);
  const [editOnlinePay, setEditOnlinePay] = useState<boolean>(lot.supportsOnlinePayment);
  const [editRateNote, setEditRateNote] = useState<string>(lot.rateNote || '');

  const currentHourlyRate = isHoliday ? lot.holidayRatePerHour : lot.weekdayRatePerHour;
  const navUrls = buildNavigationUrls(lot.lat, lot.lng, lot.name);
  const heightTooLow =
    defaultVehicle && defaultVehicle.vehicleHeightCm > lot.heightLimitCm;

  const handlePayOnline = async () => {
    const plateToCopy = selectedPlate.trim().toUpperCase();
    if (plateToCopy && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(plateToCopy);
        setCopiedPlate(true);
        setTimeout(() => setCopiedPlate(false), 3000);
      } catch {
        // ignore clipboard permission errors
      }
    }
    if (lot.paymentUrl) {
      window.open(lot.paymentUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      await onStartSession({
        lot,
        vehiclePlate: (selectedPlate.trim().toUpperCase() || '未設定車牌').slice(0, 16),
        freeHours: sessionFreeHours,
      });
    } finally {
      setStarting(false);
    }
  };

  const handleSaveSpecs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSpecs(true);
    setSpecSavedMsg(null);
    try {
      await onUpdateSupplement(lot.id, {
        brand: editBrand,
        parkingType: editType,
        heightLimitCm: editHeightCm,
        weekdayRatePerHour: editWeekdayRate,
        holidayRatePerHour: editHolidayRate,
        dailyMaxWeekday: editMaxWeekday,
        dailyMaxHoliday: editMaxHoliday,
        hasEvCharging: editEv,
        supportsOnlinePayment: editOnlinePay,
        rateNote: editRateNote,
      });
      setSpecSavedMsg('場站規格已更新並同步！');
      setShowEditSpecs(false);
    } finally {
      setSavingSpecs(false);
    }
  };

  const surfaceClass = isDark
    ? 'bg-slate-900 text-slate-100 border-slate-700/80'
    : 'bg-white text-slate-900 border-slate-200';
  const cardClass = isDark
    ? 'bg-slate-800/70 border-slate-700/70'
    : 'bg-slate-50 border-slate-200';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        className={`flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-3xl ${surfaceClass}`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-700/40 px-5 py-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${brand.bgClass} ${brand.textClass} ${brand.borderClass}`}
              >
                {brand.label}
              </span>
              {brand.isTopChain && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 text-xs font-extrabold text-amber-300">
                  <CreditCard className="h-3 w-3" />
                  信用卡優惠
                </span>
              )}
              {lot.isOpenNow === true && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-400">
                  營業中
                </span>
              )}
              {lot.isOpenNow === false && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-400">
                  目前休息
                </span>
              )}
            </div>
            <h2 className="text-lg font-extrabold leading-tight">{lot.name}</h2>
            <p className="mt-1 text-xs text-slate-400">{lot.address}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉詳情"
            className="rounded-full p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {heightTooLow && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-2xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-300"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                注意！您的預設車輛車高 {formatHeightMeters(defaultVehicle.vehicleHeightCm)}，超過此場站限高{' '}
                {formatHeightMeters(lot.heightLimitCm)}，請確認現場標示。
              </span>
            </div>
          )}

          {/* Live Availability + Key Specs */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className={`rounded-2xl border p-3 ${cardClass}`}>
              <p className="text-[11px] text-slate-400">即時剩餘車位</p>
              {lot.availableSpaces >= 0 ? (
                <p className="font-mono-num mt-1 text-xl font-extrabold text-emerald-400">
                  {lot.availableSpaces}
                  {lot.totalSpaces > 0 && (
                    <span className="text-xs font-medium text-slate-400">
                      {' '}
                      / {lot.totalSpaces} 格
                    </span>
                  )}
                </p>
              ) : (
                <p className="mt-1 text-sm font-bold text-slate-400">無即時車位資訊</p>
              )}
            </div>

            <div className={`rounded-2xl border p-3 ${cardClass}`}>
              <p className="text-[11px] text-slate-400">步行距離與時間</p>
              <p className="font-mono-num mt-1 text-xl font-extrabold text-sky-400">
                {lot.walkingMinutes}
                <span className="text-xs font-medium text-slate-400">
                  {' '}
                  分 ({lot.walkingMeters}m)
                </span>
              </p>
            </div>

            <div className={`rounded-2xl border p-3 ${cardClass}`}>
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <Ruler className="h-3.5 w-3.5" />
                車位類型與限高
              </div>
              <p className="mt-1 text-sm font-bold">
                {formatParkingTypeLabel(lot.parkingType)} · 限高 {formatHeightMeters(lot.heightLimitCm)}
              </p>
            </div>

            <div className={`rounded-2xl border p-3 ${cardClass}`}>
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <Zap className="h-3.5 w-3.5" />
                電動車充電樁
              </div>
              <p className={`mt-1 text-sm font-bold ${lot.hasEvCharging ? 'text-emerald-400' : 'text-slate-400'}`}>
                {lot.hasEvCharging
                  ? lot.evConnectorCount > 0
                    ? `提供充電 (${lot.evConnectorCount} 槍)`
                    : '提供充電樁'
                  : '無充電樁資訊'}
              </p>
            </div>
          </div>

          {/* Hourly Rate Card */}
          <div className={`rounded-2xl border p-4 ${cardClass}`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">
                收費標準（目前為{isHoliday ? '假日' : '平日'}）
              </span>
              <span className="rounded-full bg-slate-700/60 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                {lot.rateSource === 'reference' ? '參考費率' : '官方 / 已驗證費率'}
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="font-mono-num text-2xl font-extrabold text-amber-400">
                  NT$ {currentHourlyRate}
                  <span className="text-sm font-bold text-amber-300/80"> / 小時</span>
                </span>
                {brand.isTopChain && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                    <CreditCard className="h-3 w-3" />
                    支援信用卡折抵
                  </span>
                )}
              </div>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              平日 ${lot.weekdayRatePerHour}/小時（上限 {lot.dailyMaxWeekday > 0 ? `$${lot.dailyMaxWeekday}` : '無'}）
              {' · '}假日 ${lot.holidayRatePerHour}/小時（上限 {lot.dailyMaxHoliday > 0 ? `$${lot.dailyMaxHoliday}` : '無'}）
            </p>
            {lot.rateNote && (
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{lot.rateNote}</p>
            )}
          </div>

          {/* One-tap Navigation */}
          <div className="grid grid-cols-2 gap-2.5">
            <a
              href={navUrls.googleMaps}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-md hover:bg-indigo-500"
            >
              <Navigation className="h-4 w-4" />
              Google Maps 導航
            </a>
            <a
              href={navUrls.appleMaps}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-2xl border border-slate-600 bg-slate-800 px-4 py-3 text-sm font-bold text-slate-100 hover:bg-slate-700"
            >
              <ExternalLink className="h-4 w-4" />
              Apple Maps 導航
            </a>
          </div>

          {/* Start Active Parking Timer */}
          <div className={`space-y-3 rounded-2xl border p-4 ${cardClass}`}>
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-extrabold">停好車了？開啟免費時數倒數計時</h3>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                  選擇或輸入車牌
                </label>
                {vehicles.length > 0 ? (
                  <select
                    value={selectedPlate}
                    onChange={(e) => setSelectedPlate(e.target.value)}
                    className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-bold text-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.plateNumber}>
                        {v.plateNumber} ({v.nickname})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={selectedPlate}
                    onChange={(e) => setSelectedPlate(e.target.value.toUpperCase())}
                    placeholder="例：ABC-1234"
                    maxLength={12}
                    className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-bold text-white placeholder-slate-500"
                  />
                )}
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                  本次信用卡免費時數
                </label>
                <select
                  value={sessionFreeHours}
                  onChange={(e) => setSessionFreeHours(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-bold text-white"
                >
                  <option value={0}>不使用免費折抵 (0 小時)</option>
                  <option value={1}>免費 1 小時（前 15 分提醒）</option>
                  <option value={2}>免費 2 小時（前 15 分提醒）</option>
                  <option value={3}>免費 3 小時（前 15 分提醒）</option>
                  <option value={4}>免費 4 小時（前 15 分提醒）</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={starting}
              onClick={handleStart}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-lg hover:bg-amber-400 disabled:opacity-60"
            >
              <Clock className="h-4 w-4" />
              {starting ? '正在建立停車紀錄...' : '開始計時並記錄車格位置'}
            </button>
          </div>

          {/* Dynamic Online Payment Section */}
          {lot.supportsOnlinePayment ? (
            <button
              type="button"
              onClick={handlePayOnline}
              className="flex w-full items-center justify-between rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3.5 text-left text-emerald-300 hover:bg-emerald-500/25"
            >
              <div className="flex items-center gap-2.5">
                <Wallet className="h-5 w-5 text-emerald-400" />
                <div>
                  <p className="text-sm font-extrabold">一鍵前往線上繳費</p>
                  <p className="text-[11px] text-emerald-200/80">
                    {copiedPlate
                      ? `已自動複製車牌 ${selectedPlate}，請於繳費頁直接貼上！`
                      : selectedPlate
                        ? `自動帶入並複製車牌：${selectedPlate}`
                        : '開啟業者官方線上繳費入口'}
                  </p>
                </div>
              </div>
              {copiedPlate ? (
                <Check className="h-5 w-5 text-emerald-300" />
              ) : (
                <ExternalLink className="h-4 w-4" />
              )}
            </button>
          ) : (
            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-700 bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-400">
              <Wallet className="h-4 w-4 shrink-0 text-slate-500" />
              <span>此場站無支援線上繳費，請至現場繳費機操作</span>
            </div>
          )}

          {/* Opening hours */}
          {lot.openingHours.length > 0 && (
            <div className={`rounded-2xl border p-3.5 ${cardClass}`}>
              <p className="mb-1.5 text-xs font-bold text-slate-400">營業時間</p>
              <ul className="space-y-0.5 text-xs text-slate-300">
                {lot.openingHours.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Community / Driver Spec Correction */}
          <div>
            <button
              type="button"
              onClick={() => setShowEditSpecs((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              <Edit3 className="h-3.5 w-3.5" />
              {showEditSpecs ? '收合場站規格回報' : '回報或更新此場站費率、限高與平面/機械規格'}
            </button>
            {specSavedMsg && (
              <p className="mt-1.5 text-xs font-semibold text-emerald-400">{specSavedMsg}</p>
            )}

            {showEditSpecs && (
              <form
                onSubmit={handleSaveSpecs}
                className={`mt-3 space-y-3 rounded-2xl border p-4 ${cardClass}`}
              >
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-400">連鎖品牌</span>
                    <select
                      value={editBrand}
                      onChange={(e) => setEditBrand(e.target.value as ChainBrand)}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    >
                      <option value="dodohome">嘟嘟房</option>
                      <option value="taiwan-parking">台灣聯通</option>
                      <option value="24tps">24TPS 永固</option>
                      <option value="other">一般場站</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">車位類型</span>
                    <select
                      value={editType}
                      onChange={(e) => setEditType(e.target.value as ParkingType)}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    >
                      <option value="flat">平面車位</option>
                      <option value="mechanical">機械車位</option>
                      <option value="mixed">平面 / 機械混合</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">限高 (公分)</span>
                    <input
                      type="number"
                      min={120}
                      max={450}
                      value={editHeightCm}
                      onChange={(e) => setEditHeightCm(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">平日每小時 ($)</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={editWeekdayRate}
                      onChange={(e) => setEditWeekdayRate(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">假日每小時 ($)</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={editHolidayRate}
                      onChange={(e) => setEditHolidayRate(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">平日上限 ($ / 0無)</span>
                    <input
                      type="number"
                      min={0}
                      max={3000}
                      value={editMaxWeekday}
                      onChange={(e) => setEditMaxWeekday(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">假日上限 ($ / 0無)</span>
                    <input
                      type="number"
                      min={0}
                      max={3000}
                      value={editMaxHoliday}
                      onChange={(e) => setEditMaxHoliday(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">費率備註</span>
                    <input
                      type="text"
                      maxLength={120}
                      value={editRateNote}
                      onChange={(e) => setEditRateNote(e.target.value)}
                      placeholder="例：前30分免費"
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-2 text-white"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editEv}
                      onChange={(e) => setEditEv(e.target.checked)}
                      className="rounded border-slate-500"
                    />
                    <span>有 EV 充電樁</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editOnlinePay}
                      onChange={(e) => setEditOnlinePay(e.target.checked)}
                      className="rounded border-slate-500"
                    />
                    <span>支援線上繳費</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={savingSpecs}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                >
                  <Car className="h-4 w-4" />
                  {savingSpecs ? '儲存中...' : '儲存場站規格（需登入 Google）'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
