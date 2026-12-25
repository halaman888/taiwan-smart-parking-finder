import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Save,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { ActiveParkingSession, UserVehicle } from '../types';
import { BRAND_META, buildNavigationUrls } from '../lib/pricing';

interface ActiveSessionTabProps {
  isDark: boolean;
  activeSession: ActiveParkingSession | null;
  historySessions: ActiveParkingSession[];
  vehicles: UserVehicle[];
  onUpdateSession: (
    sessionId: string,
    patch: Partial<ActiveParkingSession>
  ) => Promise<void>;
  onEndSession: (sessionId: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onQuickManualStart: (params: {
    lotName: string;
    vehiclePlate: string;
    freeHours: number;
  }) => Promise<void>;
  onGoExplore: () => void;
}

const FLOOR_PRESETS = ['B1', 'B2', 'B3', 'B4', '1F', '2F', 'RF'];

function formatDuration(ms: number): string {
  const absSec = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(absSec / 3600);
  const m = Math.floor((absSec % 3600) / 60);
  const s = absSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('無法處理圖片'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('圖片讀取失敗'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('檔案讀取失敗'));
    reader.readAsDataURL(file);
  });
}

export function ActiveSessionTab({
  isDark,
  activeSession,
  historySessions,
  vehicles,
  onUpdateSession,
  onEndSession,
  onDeleteSession,
  onQuickManualStart,
  onGoExplore,
}: ActiveSessionTabProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [floor, setFloor] = useState(activeSession?.floor || '');
  const [spotNumber, setSpotNumber] = useState(activeSession?.spotNumber || '');
  const [memo, setMemo] = useState(activeSession?.memo || '');
  const [photoDataUrl, setPhotoDataUrl] = useState(activeSession?.photoDataUrl || '');
  const [savingNote, setSavingNote] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [copiedPlate, setCopiedPlate] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const notifiedSessionRef = useRef<string | null>(null);

  // Quick manual start form when idle
  const defaultVehicle = vehicles.find((v) => v.isDefault) || vehicles[0];
  const [manualLotName, setManualLotName] = useState('');
  const [manualPlate, setManualPlate] = useState(defaultVehicle?.plateNumber || '');
  const [manualFreeHours, setManualFreeHours] = useState(2);

  useEffect(() => {
    setFloor(activeSession?.floor || '');
    setSpotNumber(activeSession?.spotNumber || '');
    setMemo(activeSession?.memo || '');
    setPhotoDataUrl(activeSession?.photoDataUrl || '');
  }, [activeSession?.id]);

  useEffect(() => {
    if (!activeSession) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeSession?.id]);

  // 15-minute expiry alert trigger
  const startMs = activeSession ? new Date(activeSession.startedAt).getTime() : 0;
  const freeTotalMs = (activeSession?.freeHours || 0) * 3600 * 1000;
  const elapsedMs = activeSession ? Math.max(0, nowMs - startMs) : 0;
  const remainingMs = activeSession ? freeTotalMs - elapsedMs : 0;
  const reminderMs = (activeSession?.reminderMinutesBefore || 15) * 60 * 1000;
  const isWarningWindow =
    Boolean(activeSession && activeSession.freeHours > 0) &&
    remainingMs > 0 &&
    remainingMs <= reminderMs;
  const isOvertime = Boolean(activeSession && activeSession.freeHours > 0) && remainingMs <= 0;

  useEffect(() => {
    if (!activeSession || !isWarningWindow) return;
    if (notifiedSessionRef.current === activeSession.id) return;
    notifiedSessionRef.current = activeSession.id;
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('信用卡免費停車即將到期！', {
        body: `${activeSession.lotName}（車牌 ${activeSession.vehiclePlate}）剩餘不到 ${activeSession.reminderMinutesBefore} 分鐘，請準備離場避免超時扣費。`,
      });
    }
  }, [activeSession, isWarningWindow]);

  const requestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission();
    setNotifStatus(result);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      if (compressed.length > 240_000) {
        alert('照片壓縮後仍過大，請重新拍攝或選擇較小照片。');
        return;
      }
      setPhotoDataUrl(compressed);
      await onUpdateSession(activeSession.id, { photoDataUrl: compressed });
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
    } catch (err) {
      alert(err instanceof Error ? err.message : '照片處理失敗');
    }
  };

  const handleSaveFindMyCar = async () => {
    if (!activeSession) return;
    setSavingNote(true);
    try {
      await onUpdateSession(activeSession.id, {
        floor: floor.trim().slice(0, 20),
        spotNumber: spotNumber.trim().toUpperCase().slice(0, 30),
        memo: memo.trim().slice(0, 120),
        photoDataUrl,
      });
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
    } finally {
      setSavingNote(false);
    }
  };

  const handlePayOnline = async () => {
    if (!activeSession) return;
    if (activeSession.vehiclePlate && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(activeSession.vehiclePlate);
        setCopiedPlate(true);
        setTimeout(() => setCopiedPlate(false), 3000);
      } catch {
        // ignore
      }
    }
    if (activeSession.paymentUrl) {
      window.open(activeSession.paymentUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const cardClass = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const progressPct =
    activeSession && freeTotalMs > 0
      ? Math.min(100, Math.max(0, (elapsedMs / freeTotalMs) * 100))
      : 0;

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 pt-4 pb-28">
      {activeSession ? (
        <>
          {/* Expiry Alert Banner */}
          {(isWarningWindow || isOvertime) && (
            <div
              role="alert"
              className={`flex items-center gap-3 rounded-2xl border p-4 shadow-lg ${
                isOvertime
                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-100'
                  : 'animate-pulse border-amber-400/70 bg-amber-500/20 text-amber-100'
              }`}
            >
              <BellRing className="h-6 w-6 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-extrabold">
                  {isOvertime
                    ? '免費停車時數已超時！'
                    : `到期提醒：免費停車剩餘不到 ${activeSession.reminderMinutesBefore} 分鐘`}
                </p>
                <p className="text-xs opacity-90">
                  {activeSession.lotName} · 車牌 {activeSession.vehiclePlate}，請準備結帳離場避免額外扣費。
                </p>
              </div>
            </div>
          )}

          {/* Main Countdown Card */}
          <div className={`rounded-3xl border p-5 shadow-xl ${cardClass}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    BRAND_META[activeSession.lotBrand].bgClass
                  } ${BRAND_META[activeSession.lotBrand].textClass} ${
                    BRAND_META[activeSession.lotBrand].borderClass
                  }`}
                >
                  {BRAND_META[activeSession.lotBrand].label}
                </span>
                <h2 className="mt-2 text-lg font-extrabold">{activeSession.lotName}</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  停放車牌：<span className="font-mono-num font-bold text-amber-400">{activeSession.vehiclePlate}</span>
                  {' · '}入場 {new Date(activeSession.startedAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              {notifStatus !== 'granted' && notifStatus !== 'unsupported' && (
                <button
                  type="button"
                  onClick={requestNotificationPermission}
                  className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-400 hover:bg-amber-500/20"
                >
                  <Bell className="h-3.5 w-3.5" />
                  開啟到期推播
                </button>
              )}
            </div>

            <div className="mt-5 rounded-2xl bg-slate-950/70 p-5 text-center">
              <p className="text-xs font-semibold text-slate-400">
                {activeSession.freeHours > 0
                  ? isOvertime
                    ? '已超過免費折抵時數'
                    : `信用卡免費 ${activeSession.freeHours} 小時剩餘時間`
                  : '已停放時間'}
              </p>
              <p
                className={`font-mono-num mt-1 text-4xl font-extrabold tracking-tight ${
                  isOvertime
                    ? 'text-rose-400'
                    : isWarningWindow
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                {activeSession.freeHours > 0
                  ? `${isOvertime ? '+' : ''}${formatDuration(remainingMs)}`
                  : formatDuration(elapsedMs)}
              </p>

              {activeSession.freeHours > 0 && (
                <>
                  <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-500 ${
                        isOvertime
                          ? 'bg-rose-500'
                          : isWarningWindow
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[11px] text-slate-400">
                    免費截止：{new Date(startMs + freeTotalMs).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}
                    {' · '}將於前 {activeSession.reminderMinutesBefore} 分鐘自動提醒
                  </p>
                </>
              )}
            </div>

            {/* Quick Navigation & Online Payment Bar */}
            <div className="mt-4 space-y-2.5">
              {activeSession.lotLat !== 0 && activeSession.lotLng !== 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={buildNavigationUrls(activeSession.lotLat, activeSession.lotLng, activeSession.lotName).googleMaps}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 rounded-2xl bg-indigo-600 px-3 py-2.5 text-xs font-bold text-white hover:bg-indigo-500"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    導航回停車場
                  </a>
                  <button
                    type="button"
                    onClick={() => onEndSession(activeSession.id)}
                    className="flex items-center justify-center gap-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-3 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    結束本次停車
                  </button>
                </div>
              )}

              {activeSession.supportsOnlinePayment ? (
                <button
                  type="button"
                  onClick={handlePayOnline}
                  className="flex w-full items-center justify-between rounded-2xl bg-emerald-500 px-4 py-3.5 text-left text-slate-950 shadow-lg hover:bg-emerald-400"
                >
                  <div className="flex items-center gap-2.5">
                    <Wallet className="h-5 w-5" />
                    <div>
                      <p className="text-sm font-extrabold">一鍵前往線上繳費</p>
                      <p className="text-xs font-semibold opacity-85">
                        {copiedPlate
                          ? `已複製車牌 ${activeSession.vehiclePlate}，請於網頁直接貼上！`
                          : `自動帶入並複製車牌：${activeSession.vehiclePlate}`}
                      </p>
                    </div>
                  </div>
                  {copiedPlate ? <Check className="h-5 w-5" /> : <ExternalLink className="h-4 w-4" />}
                </button>
              ) : (
                <div className="flex items-center gap-2.5 rounded-2xl border border-slate-700 bg-slate-800/60 px-4 py-3 text-xs font-semibold text-slate-400">
                  <Wallet className="h-4 w-4 shrink-0 text-slate-500" />
                  <span>此場站無支援線上繳費，請至現場繳費機操作</span>
                </div>
              )}
            </div>
          </div>

          {/* Find My Car Card */}
          <div className={`space-y-4 rounded-3xl border p-5 shadow-lg ${cardClass}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-sky-400" />
                <h3 className="text-base font-extrabold">停車位置紀錄（Find My Car）</h3>
              </div>
              {savedFeedback && (
                <span className="text-xs font-bold text-emerald-400">已同步儲存</span>
              )}
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-400">快速選擇樓層</p>
              <div className="flex flex-wrap gap-2">
                {FLOOR_PRESETS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFloor(f)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      floor === f
                        ? 'bg-sky-500 text-slate-950'
                        : 'border border-slate-700 bg-slate-800/60 text-slate-300 hover:border-sky-500/50'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-400">
                  樓層
                </label>
                <input
                  type="text"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  placeholder="例：B2"
                  maxLength={20}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm font-bold text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-400">
                  車格 / 柱號
                </label>
                <input
                  type="text"
                  value={spotNumber}
                  onChange={(e) => setSpotNumber(e.target.value.toUpperCase())}
                  placeholder="例：A18"
                  maxLength={30}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm font-bold text-white"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-400">
                現場備註（例：靠近 B 棟電梯、綠色柱子）
              </label>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="輸入好找的參考點..."
                maxLength={120}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm text-white"
              />
            </div>

            {/* Pillar Photo Capture */}
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-600 bg-slate-800/40 px-4 py-3 text-xs font-bold text-slate-300 hover:border-sky-400 hover:text-sky-300">
                <Camera className="h-4 w-4" />
                <span>{photoDataUrl ? '重新拍攝 / 更換柱子照片' : '拍一張現場柱子或車格照片暫存'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>

              {photoDataUrl && (
                <div className="relative overflow-hidden rounded-2xl border border-slate-700">
                  <img
                    src={photoDataUrl}
                    alt="現場停車柱子照片"
                    className="max-h-56 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setPhotoDataUrl('');
                      await onUpdateSession(activeSession.id, { photoDataUrl: '' });
                    }}
                    className="absolute top-2 right-2 rounded-full bg-black/70 p-1.5 text-white hover:bg-rose-600"
                    aria-label="移除照片"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={savingNote}
              onClick={handleSaveFindMyCar}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sky-500 px-4 py-3 text-sm font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {savingNote ? '儲存中...' : '儲存樓層與車格位置'}
            </button>
          </div>
        </>
      ) : (
        <div className={`space-y-4 rounded-3xl border p-6 text-center ${cardClass}`}>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
            <Clock className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold">目前沒有進行中的停車計時</h2>
            <p className="mt-1 text-xs text-slate-400">
              可從地圖點選停車場開始計時，或在下方快速建立倒數提醒與車格紀錄。
            </p>
          </div>

          <button
            type="button"
            onClick={onGoExplore}
            className="w-full rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-indigo-500"
          >
            前往地圖尋找優惠停車場
          </button>

          <div className="border-t border-slate-800 pt-4 text-left">
            <p className="mb-3 text-xs font-bold text-slate-400">或快速手動開始免費時數計時</p>
            <div className="space-y-2.5">
              <input
                type="text"
                value={manualLotName}
                onChange={(e) => setManualLotName(e.target.value)}
                placeholder="輸入停車場名稱（例：嘟嘟房信義站）"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={manualPlate}
                  onChange={(e) => setManualPlate(e.target.value.toUpperCase())}
                  placeholder="車牌（例：ABC-1234）"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm font-bold text-white"
                />
                <select
                  value={manualFreeHours}
                  onChange={(e) => setManualFreeHours(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm font-bold text-white"
                >
                  <option value={1}>免費 1 小時</option>
                  <option value={2}>免費 2 小時</option>
                  <option value={3}>免費 3 小時</option>
                  <option value={4}>免費 4 小時</option>
                  <option value={0}>純計時 (0h)</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!manualLotName.trim()) return;
                  onQuickManualStart({
                    lotName: manualLotName.trim(),
                    vehiclePlate: manualPlate.trim().toUpperCase() || '未設定車牌',
                    freeHours: manualFreeHours,
                  });
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-amber-400"
              >
                <Car className="h-4 w-4" />
                立即開始計時
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History */}
      {historySessions.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="px-1 text-xs font-bold tracking-wide text-slate-400 uppercase">
            歷史停車紀錄
          </h3>
          {historySessions.map((s) => (
            <div
              key={s.id}
              className={`flex items-center justify-between rounded-2xl border px-4 py-3 ${cardClass}`}
            >
              <div>
                <p className="text-sm font-bold">{s.lotName}</p>
                <p className="text-xs text-slate-400">
                  {s.vehiclePlate}
                  {s.floor || s.spotNumber ? ` · ${s.floor || ''} ${s.spotNumber || ''}` : ''} ·{' '}
                  {new Date(s.startedAt).toLocaleDateString('zh-TW')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDeleteSession(s.id)}
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                aria-label="刪除紀錄"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
