'use client';
import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CHANGELOG_8_2_7, CHANGELOG_RELEASE } from '@/collab/changelog';

/** Окно «Что нового»: закрывается по Esc, по оверлею и кнопке; прокручивается на телефоне. */
export function ChangelogModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, onClose]);

  if (!open) return null;
  const section = (title: string, items: readonly string[]) => (
    <section>
      <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wider text-sky-300">{title}</h3>
      <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-200">{items.map((t) => <li key={t}>{t}</li>)}</ul>
    </section>
  );

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-3 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" onClick={onClose} data-testid="changelog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="changelog-title" data-testid="changelog-modal" onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100dvh-24px)] w-full max-w-[520px] flex-col rounded-2xl border border-white/15 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <h2 id="changelog-title" className="text-[16px] font-bold">Что нового в {CHANGELOG_RELEASE}</h2>
          <button type="button" aria-label="Закрыть" onClick={onClose} className="rounded-full p-2 hover:bg-white/10"><X size={16} /></button>
        </div>
        <div className="space-y-5 overflow-y-auto px-5 py-4">
          {section('Добавлено', CHANGELOG_8_2_7.added)}
          {section('Изменено', CHANGELOG_8_2_7.changed)}
          {section('Исправлено', CHANGELOG_8_2_7.fixed)}
        </div>
      </div>
    </div>
  );
}
