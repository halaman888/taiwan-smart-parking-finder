import React, { useEffect, useState } from 'react';
import { MapPin, Save, Star, Trash2, X } from 'lucide-react';
import type { FavoriteLocation } from '../types';

export interface FavoriteSlotDraft {
  slotIndex: 1 | 2 | 3;
  label: string;
  query: string;
}

interface FavoriteLocationsModalProps {
  isDark: boolean;
  favorites: FavoriteLocation[];
  currentDestinationName: string;
  onClose: () => void;
  onSave: (drafts: FavoriteSlotDraft[]) => Promise<void>;
}

const SLOTS: Array<1 | 2 | 3> = [1, 2, 3];

export function FavoriteLocationsModal({
  isDark,
  favorites,
  currentDestinationName,
  onClose,
  onSave,
}: FavoriteLocationsModalProps) {
  const [drafts, setDrafts] = useState<FavoriteSlotDraft[]>(() =>
    SLOTS.map((slotIndex) => {
      const existing = favorites.find((f) => f.slotIndex === slotIndex);
      return {
        slotIndex,
        label: existing?.label || '',
        query: existing?.query || '',
      };
    })
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDrafts(
      SLOTS.map((slotIndex) => {
        const existing = favorites.find((f) => f.slotIndex === slotIndex);
        return {
          slotIndex,
          label: existing?.label || '',
          query: existing?.query || '',
        };
      })
    );
  }, [favorites]);

  const updateSlot = (slotIndex: 1 | 2 | 3, patch: Partial<FavoriteSlotDraft>) => {
    setDrafts((prev) =>
      prev.map((d) => (d.slotIndex === slotIndex ? { ...d, ...patch } : d))
    );
  };

  const handleFillCurrent = (slotIndex: 1 | 2 | 3) => {
    const name = currentDestinationName.trim();
    if (!name || name === '目前 GPS 位置') return;
    setDrafts((prev) =>
      prev.map((d) =>
        d.slotIndex === slotIndex
          ? {
              ...d,
              label: d.label.trim() || name.slice(0, 12),
              query: name.slice(0, 120),
            }
          : d
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(drafts);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const surfaceClass = isDark
    ? 'bg-slate-900 text-slate-100 border-slate-700/80'
    : 'bg-white text-slate-900 border-slate-200';
  const cardClass = isDark
    ? 'bg-slate-800/60 border-slate-700/70'
    : 'bg-slate-50 border-slate-200';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        className={`flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-3xl ${surfaceClass}`}
      >
        <div className="flex items-center justify-between border-b border-slate-700/40 px-5 py-4">
          <div className="flex items-center gap-2">
            <Star className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-extrabold">編輯 3 個常用地點</h2>
              <p className="text-[11px] text-slate-400">
                儲存後將同步至您的帳號，點選標籤即可一鍵查詢周邊停車位
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉常用地點編輯"
            className="rounded-full p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 overflow-y-auto px-5 py-4">
          {drafts.map((slot) => (
            <div key={slot.slotIndex} className={`space-y-2.5 rounded-2xl border p-3.5 ${cardClass}`}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-400">
                  <Star className="h-3.5 w-3.5" />
                  常用地點 {slot.slotIndex}
                </span>
                <div className="flex items-center gap-1.5">
                  {currentDestinationName && currentDestinationName !== '目前 GPS 位置' && (
                    <button
                      type="button"
                      onClick={() => handleFillCurrent(slot.slotIndex)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-bold text-sky-300 hover:bg-sky-500/20"
                    >
                      <MapPin className="h-3 w-3" />
                      帶入目前地點
                    </button>
                  )}
                  {(slot.label || slot.query) && (
                    <button
                      type="button"
                      onClick={() => updateSlot(slot.slotIndex, { label: '', query: '' })}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-700 hover:text-rose-400"
                      title="清除此常用地點"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-5 gap-2">
                <input
                  type="text"
                  maxLength={24}
                  value={slot.label}
                  onChange={(e) => updateSlot(slot.slotIndex, { label: e.target.value })}
                  placeholder="簡稱 (例: 家)"
                  className="col-span-2 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs font-bold text-white placeholder-slate-500"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={slot.query}
                  onChange={(e) => updateSlot(slot.slotIndex, { query: e.target.value })}
                  placeholder="地點名稱或地址 (例: 築禾交響院)"
                  className="col-span-3 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500"
                />
              </div>
            </div>
          ))}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-2xl border border-slate-700 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex flex-[2] items-center justify-center gap-1.5 rounded-2xl bg-amber-500 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? '儲存中...' : '儲存常用地點（同步帳號）'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
