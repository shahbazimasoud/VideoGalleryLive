import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { PRESET_LIVE_REACTIONS } from '../../services/liveApi';

export interface FloatingReactionItem {
  id: string;
  emoji: string;
  rightPct: number;
  swayPx: number;
}

export const FloatingReactionsOverlay: React.FC<{ items: FloatingReactionItem[] }> = ({ items }) => {
  if (items.length === 0) return null;
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-[5]" aria-hidden="true">
      {items.map((item) => (
        <span
          key={item.id}
          style={{
            right: `${item.rightPct}%`,
            bottom: '46px',
            ['--rx-sway' as string]: `${item.swayPx}px`,
          }}
          className="live-reaction-bubble absolute text-2xl sm:text-3xl select-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
        >
          {item.emoji}
        </span>
      ))}
    </div>
  );
};

interface ReactionPickerProps {
  selected: string[];
  onChange: (next: string[]) => void;
  isLightMode: boolean;
  isEn: boolean;
}

export const ReactionPicker: React.FC<ReactionPickerProps> = ({
  selected,
  onChange,
  isLightMode,
  isEn,
}) => {
  const [customEmoji, setCustomEmoji] = useState('');

  const toggleEmoji = (emoji: string) => {
    if (selected.includes(emoji)) {
      if (selected.length <= 1) return; // keep at least one reaction active
      onChange(selected.filter((e) => e !== emoji));
    } else if (selected.length < 12) {
      onChange([...selected, emoji]);
    }
  };

  const handleAddCustom = () => {
    const cleaned = customEmoji
      .replace(/[\u0000-\u001F\u007F<>\"'`\\]/g, '')
      .trim()
      .slice(0, 8);
    if (!cleaned || /^[A-Za-z0-9\s]+$/.test(cleaned)) {
      setCustomEmoji('');
      return;
    }
    if (!selected.includes(cleaned) && selected.length < 12) {
      onChange([...selected, cleaned]);
    }
    setCustomEmoji('');
  };

  const extraSelected = selected.filter((e) => !PRESET_LIVE_REACTIONS.includes(e));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {PRESET_LIVE_REACTIONS.map((emoji) => {
          const active = selected.includes(emoji);
          return (
            <button
              key={emoji}
              type="button"
              onClick={() => toggleEmoji(emoji)}
              className={`w-8 h-8 rounded-lg border text-base flex items-center justify-center transition cursor-pointer ${
                active
                  ? 'bg-rose-600/20 border-rose-500 scale-105 shadow-sm'
                  : isLightMode
                  ? 'bg-white border-slate-200 hover:bg-slate-100 opacity-65 hover:opacity-100'
                  : 'bg-white/[0.04] border-white/10 hover:bg-white/10 opacity-60 hover:opacity-100'
              }`}
              title={active ? (isEn ? 'Remove' : 'حذف') : isEn ? 'Add' : 'افزودن'}
            >
              {emoji}
            </button>
          );
        })}
        {extraSelected.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => toggleEmoji(emoji)}
            className="w-8 h-8 rounded-lg border bg-rose-600/20 border-rose-500 text-base flex items-center justify-center cursor-pointer"
            title={isEn ? 'Remove' : 'حذف'}
          >
            {emoji}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={customEmoji}
          onChange={(e) => setCustomEmoji(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddCustom();
            }
          }}
          placeholder={isEn ? 'Custom emoji (e.g. ⭐)' : 'اموجی دلخواه (مثلاً ⭐)'}
          className={`flex-1 h-8 px-2.5 rounded-lg border text-xs focus:outline-none ${
            isLightMode
              ? 'bg-white border-slate-300 text-slate-900'
              : 'bg-slate-950/70 border-white/15 text-white'
          }`}
        />
        <button
          type="button"
          onClick={handleAddCustom}
          disabled={!customEmoji.trim() || selected.length >= 12}
          className="h-8 px-2.5 rounded-lg bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isEn ? 'Add' : 'افزودن'}</span>
        </button>
      </div>
    </div>
  );
};
