import type { MindMapDoc } from '@/legacy/types/mindmap';
import { buildPresetMap, createBlankMap } from '@/legacy/data/buildMindMaps';

export const SAMPLE_TITLE = 'Демо-проект';
export const SAMPLE_DESCRIPTION = 'Шаблонная дорожная карта проекта.';
export type TemplateId = 'empty' | 'game' | 'app' | 'sample';

export function makeDocument(id: string, title: string, template: TemplateId): MindMapDoc {
  const base =
    template === 'empty'
      ? createBlankMap(title)
      : template === 'app'
        ? buildPresetMap('app', title)
        : buildPresetMap('gamedev', title);
  return { ...base, id, title };
}
