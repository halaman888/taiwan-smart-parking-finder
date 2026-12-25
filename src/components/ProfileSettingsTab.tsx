import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Car,
  CreditCard,
  ExternalLink,
  LogIn,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Star,
  Sun,
  Trash2,
  Wallet,
  Zap,
} from 'lucide-react';
import type { ChainBrand, PaymentMethod, PaymentProvider, SyncReport, UserVehicle } from '../types';
import { BRAND_META, formatHeightMeters } from '../lib/pricing';

interface ProfileSettingsTabProps {
  user: User | null;
  isDark: boolean;
  onToggleDark: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  authFallbackUrl: string | null;
  authNotice: string | null;
  vehicles: UserVehicle[];
  paymentMethods: PaymentMethod[];
  onAddVehicle: (v: {
    plateNumber: string;
    nickname: string;
    vehicleHeightCm: number;
    isEv: boolean;
  }) => Promise<void>;
  onSetDefaultVehicle: (id: string) => Promise<void>;
  onDeleteVehicle: (id: string) => Promise<void>;
  onAddPaymentMethod: (m: {
    provider: PaymentProvider;
    label: string;
    maskedDigits: string;
    supportedBrands: ChainBrand[];
    freeHoursPerDay: number;
  }) => Promise<void>;
  onSetDefaultPayment: (id: string) => Promise<void>;
  onDeletePayment: (id: string) => Promise<void>;
  onRunSync: () => Promise<SyncReport | null>;
}

const PROVIDER_LABELS: Record<PaymentProvider, string> = {
  credit_card: '信用卡停車優惠',
  line_pay: 'LINE Pay',
  jkopay: '街口支付',
  apple_pay: 'Apple Pay',
  google_pay: 'Google Pay',
};

const TOP_CHAINS: ChainBrand[] = ['dodohome', 'taiwan-parking', '24tps'];

export function ProfileSettingsTab({
  user,
  isDark,
  onToggleDark,
  onSignIn,
  onSignOut,
  authFallbackUrl,
  authNotice,
  vehicles,
  paymentMethods,
  onAddVehicle,
  onSetDefaultVehicle,
  onDeleteVehicle,
  onAddPaymentMethod,
  onSetDefaultPayment,
  onDeletePayment,
  onRunSync,
}: ProfileSettingsTabProps) {
  // Vehicle form
  const [plate, setPlate] = useState('');
  const [nickname, setNickname] = useState('');
  const [heightCm, setHeightCm] = useState(165);
  const [isEv, setIsEv] = useState(false);
  const [savingVehicle, setSavingVehicle] = useState(false);

  // Payment / credit card form
  const [provider, setProvider] = useState<PaymentProvider>('credit_card');
  const [payLabel, setPayLabel] = useState('');
  const [maskedDigits, setMaskedDigits] = useState('');
  const [freeHoursPerDay, setFreeHoursPerDay] = useState(2);
  const [selectedBrands, setSelectedBrands] = useState<ChainBrand[]>([
    'dodohome',
    'taiwan-parking',
    '24tps',
  ]);
  const [savingPay, setSavingPay] = useState(false);

  // Sync panel
  const [syncing, setSyncing] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);

  const cardClass = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const handleVehicleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPlate = plate.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,12}$/.test(cleanedPlate)) {
      alert('請輸入正確格式的車牌號碼（4–12 碼英數或連字號，例如 ABC-1234）');
      return;
    }
    setSavingVehicle(true);
    try {
      await onAddVehicle({
        plateNumber: cleanedPlate,
        nickname: nickname.trim() || '我的愛車',
        vehicleHeightCm: Math.min(Math.max(Number(heightCm) || 165, 110), 350),
        isEv,
      });
      setPlate('');
      setNickname('');
    } finally {
      setSavingVehicle(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = payLabel.trim() || PROVIDER_LABELS[provider];
    setSavingPay(true);
    try {
      await onAddPaymentMethod({
        provider,
        label: cleanLabel.slice(0, 60),
        maskedDigits: maskedDigits.trim().slice(0, 20),
        supportedBrands: provider === 'credit_card' ? selectedBrands : [],
        freeHoursPerDay: provider === 'credit_card' ? freeHoursPerDay : 0,
      });
      setPayLabel('');
      setMaskedDigits('');
    } finally {
      setSavingPay(false);
    }
  };

  const toggleBrand = (brand: ChainBrand) => {
    setSelectedBrands((prev) =>
      prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]
    );
  };

  const triggerSync = async () => {
    setSyncing(true);
    try {
      const report = await onRunSync();
      if (report) setSyncReport(report);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 pt-4 pb-28">
      {/* Account Card */}
      <div className={`rounded-3xl border p-5 shadow-lg ${cardClass}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || '使用者頭像'}
                className="h-12 w-12 rounded-full border-2 border-amber-400"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-400">
                <Car className="h-6 w-6" />
              </div>
            )}
            <div>
              <h2 className="text-base font-extrabold">
                {user ? user.displayName || '已登入駕駛' : '訪客模式'}
              </h2>
              <p className="text-xs text-slate-400">
                {user ? user.email : '登入 Google 帳號以跨裝置同步車牌、信用卡優惠與停車計時'}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              登出
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in with Google
            </button>
          )}
        </div>

        {authNotice && (
          <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <p>{authNotice}</p>
            {authFallbackUrl && (
              <a
                href={authFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 font-bold text-amber-400 underline"
              >
                Open in Browser to Sign In
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </div>

      {/* Vehicle Management */}
      <div className={`space-y-4 rounded-3xl border p-5 shadow-lg ${cardClass}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Car className="h-5 w-5 text-amber-400" />
            <h3 className="text-base font-extrabold">我的車牌管理（支援多台切換）</h3>
          </div>
          <span className="text-xs text-slate-400">{vehicles.length} 台車</span>
        </div>

        {vehicles.length > 0 && (
          <div className="space-y-2">
            {vehicles.map((v) => (
              <div
                key={v.id}
                className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 ${
                  v.isDefault
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : 'border-slate-700/60 bg-slate-800/40'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-sm font-extrabold tracking-wider">
                      {v.plateNumber}
                    </span>
                    {v.isDefault && (
                      <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                        預設使用
                      </span>
                    )}
                    {v.isEv && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                        <Zap className="h-2.5 w-2.5" />
                        EV
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {v.nickname} · 車高 {formatHeightMeters(v.vehicleHeightCm)}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {!v.isDefault && (
                    <button
                      type="button"
                      onClick={() => onSetDefaultVehicle(v.id)}
                      className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-amber-400"
                      title="設為預設車輛"
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteVehicle(v.id)}
                    className="rounded-xl p-2 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    title="移除車輛"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleVehicleSubmit} className="space-y-3 border-t border-slate-800 pt-3">
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              placeholder="車牌號碼 (例: ABC-1234)"
              maxLength={12}
              className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm font-bold text-white"
            />
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="暱稱 (例: 白色 RAV4)"
              maxLength={40}
              className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm text-white"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <span>車高 (公分)：</span>
              <input
                type="number"
                min={110}
                max={350}
                value={heightCm}
                onChange={(e) => setHeightCm(Number(e.target.value))}
                className="w-20 rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-sm font-bold text-white"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={isEv}
                onChange={(e) => setIsEv(e.target.checked)}
              />
              <span>純電 / 電動車</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={savingVehicle}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-sky-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {savingVehicle ? '新增中...' : '新增車輛'}
          </button>
        </form>
      </div>

      {/* Payment & Credit Card Perks */}
      <div className={`space-y-4 rounded-3xl border p-5 shadow-lg ${cardClass}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-400" />
            <h3 className="text-base font-extrabold">線上支付與信用卡停車優惠</h3>
          </div>
          <span className="text-xs text-slate-400">{paymentMethods.length} 項</span>
        </div>

        {paymentMethods.length > 0 && (
          <div className="space-y-2">
            {paymentMethods.map((m) => (
              <div
                key={m.id}
                className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 ${
                  m.isDefault
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-slate-700/60 bg-slate-800/40'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-extrabold">{m.label}</span>
                    <span className="rounded bg-slate-700/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                      {PROVIDER_LABELS[m.provider]}
                    </span>
                    {m.maskedDigits && (
                      <span className="font-mono-num text-xs text-slate-400">
                        •••• {m.maskedDigits}
                      </span>
                    )}
                  </div>
                  {m.provider === 'credit_card' && m.freeHoursPerDay > 0 && (
                    <p className="mt-1 text-xs text-amber-400">
                      每日免費 {m.freeHoursPerDay} 小時 · 適用：
                      {(m.supportedBrands || []).map((b) => BRAND_META[b].label).join(' / ') || '全部連鎖'}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {!m.isDefault && (
                    <button
                      type="button"
                      onClick={() => onSetDefaultPayment(m.id)}
                      className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-emerald-400"
                      title="設為預設支付"
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeletePayment(m.id)}
                    className="rounded-xl p-2 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    title="移除"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handlePaymentSubmit} className="space-y-3 border-t border-slate-800 pt-3">
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as PaymentProvider)}
              className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm font-bold text-white"
            >
              <option value="credit_card">信用卡停車優惠</option>
              <option value="line_pay">LINE Pay</option>
              <option value="jkopay">街口支付</option>
              <option value="apple_pay">Apple Pay</option>
              <option value="google_pay">Google Pay</option>
            </select>
            <input
              type="text"
              value={payLabel}
              onChange={(e) => setPayLabel(e.target.value)}
              placeholder={provider === 'credit_card' ? '例：國泰世界卡 / 台新玫瑰卡' : '支付名稱'}
              maxLength={60}
              className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2.5 text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              value={maskedDigits}
              onChange={(e) => setMaskedDigits(e.target.value)}
              placeholder="卡號末四碼或帳號備註（選填）"
              maxLength={20}
              className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs text-white"
            />
            {provider === 'credit_card' && (
              <select
                value={freeHoursPerDay}
                onChange={(e) => setFreeHoursPerDay(Number(e.target.value))}
                className="rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs font-bold text-white"
              >
                <option value={1}>每日免費 1 小時</option>
                <option value={2}>每日免費 2 小時</option>
                <option value={3}>每日免費 3 小時</option>
                <option value={4}>每日免費 4 小時</option>
              </select>
            )}
          </div>

          {provider === 'credit_card' && (
            <div className="space-y-1.5">
              <p className="text-xs text-slate-400">適用連鎖停車優惠品牌：</p>
              <div className="flex flex-wrap gap-2">
                {TOP_CHAINS.map((b) => {
                  const active = selectedBrands.includes(b);
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => toggleBrand(b)}
                      className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                        active
                          ? `${BRAND_META[b].bgClass} ${BRAND_META[b].textClass} ${BRAND_META[b].borderClass}`
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      {BRAND_META[b].label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={savingPay}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            <CreditCard className="h-4 w-4" />
            {savingPay ? '綁定中...' : '新增支付 / 信用卡優惠'}
          </button>
          <p className="text-[11px] text-slate-500">
            僅儲存卡片名稱與末四碼提示，絕不記錄完整卡號或安全碼。
          </p>
        </form>
      </div>

      {/* Appearance & Operator Sync */}
      <div className={`space-y-4 rounded-3xl border p-5 shadow-lg ${cardClass}`}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold">深色 / 淺色夜間模式</h3>
            <p className="text-xs text-slate-400">高對比深色介面適合地下室與夜間單手操作</p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            {isDark ? <Moon className="h-4 w-4 text-amber-400" /> : <Sun className="h-4 w-4 text-amber-500" />}
            {isDark ? '深色模式' : '淺色模式'}
          </button>
        </div>

        <div className="border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold">三大連鎖場站與 TDX 即時空位同步</h3>
              <p className="text-xs text-slate-400">
                來源涵蓋嘟嘟房、台灣聯通、24TPS 官網與政府 TDX Open Data
              </p>
            </div>
            <button
              type="button"
              disabled={syncing}
              onClick={triggerSync}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? '同步中...' : '檢查來源'}
            </button>
          </div>

          {syncReport && (
            <div className="mt-3 space-y-2 rounded-2xl bg-slate-950/60 p-3 text-xs">
              {syncReport.operators.map((op) => (
                <div key={op.brand} className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-200">{op.name}</span>
                  <span className={op.reachable ? 'text-emerald-400' : 'text-amber-400'}>
                    {op.note}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                <span className="font-bold text-slate-200">TDX 政府即時車位</span>
                <span className={syncReport.tdx.configured ? 'text-emerald-400' : 'text-slate-400'}>
                  {syncReport.tdx.note}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
