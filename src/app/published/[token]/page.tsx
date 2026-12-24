import { notFound, redirect } from 'next/navigation';
import { isSealed } from '@/collab/crypto/envelope';
import { ensureSchema } from '@/db/ensure-schema';
import { readPublished } from '@/collab/server/sharing';
import type { MindMapDoc } from '@/legacy/types/mindmap';

export const dynamic = 'force-dynamic';

type Node = MindMapDoc['nodes'][string];

function Branch({ doc, id, depth }: { doc: MindMapDoc; id: string; depth: number }) {
  const node: Node | undefined = doc.nodes[id];
  if (!node || depth > 55) return null;
  return <li className="my-1">
    <div className="flex items-start gap-2">
      <span className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-violet-400" />
      <span className="text-sm leading-relaxed">{node.text || 'Без названия'}</span>
    </div>
    {node.children.length > 0 && <ul className="ml-4 border-l border-white/10 pl-3">
      {node.children.map((child) => <Branch key={child} doc={doc} id={child} depth={depth + 1} />)}
    </ul>}
  </li>;
}

export default async function PublishedMapPage({ params }: { params: Promise<{ token: string }> }) {
  await ensureSchema();
  const { token } = await params;
  const published = await readPublished(token);
  if (!published) notFound();
  // Зашифрованный снимок сервер прочитать не может: его открывает страница /view в браузере.
  if (isSealed(published.document.title)) redirect(`/view/${encodeURIComponent(token)}`);
  const { title, description, document, publishedAt, revision } = published;
  return <main className="min-h-screen bg-[#0b1420] px-4 py-8 text-slate-100">
    <div className="mx-auto max-w-3xl">
      <div className="mb-1 text-[11px] uppercase tracking-wider text-violet-300">ТЕНТАКЛИ · опубликованная карта · только чтение</div>
      <h1 className="text-2xl font-bold">{title}</h1>
      {description && <p className="mt-1 text-sm text-slate-300">{description}</p>}
      <p className="mt-1 text-xs text-slate-400">Снимок от {new Date(publishedAt).toLocaleString('ru-RU')} · версия №{revision}</p>
      <ul className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <Branch doc={document} id={document.rootId} depth={0} />
      </ul>
    </div>
  </main>;
}
