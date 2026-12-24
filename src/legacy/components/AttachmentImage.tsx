import { useAttachmentUrl } from '@/collab/client/files';
import type { NodeAttachment } from '../types/mindmap';

/** Картинка вложения. Файл с сервера расшифровывается на устройстве. */
export function AttachmentImage({ item, className }: { item: NodeAttachment; className?: string }) {
  const url = useAttachmentUrl(item);
  return url ? <img src={url} alt={item.name} className={className} /> : <span role="img" aria-label={`${item.name}: загружается`} className={className} />;
}
export function SvgAttachmentImage({ item, ...box }: { item: NodeAttachment; x: number; y: number; width: number; height: number; clipPath?: string; preserveAspectRatio?: string }) {
  const url = useAttachmentUrl(item);
  return url ? <image href={url} {...box} /> : null;
}
