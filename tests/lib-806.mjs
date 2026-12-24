// lib-805 подключает разбор TypeScript, поэтому исходники загружаются уже после него.
export * from './lib-805.mjs';
export const { addDays, dueItems, longDate, monthGrid, monthTitle, shiftMonth } = await import('../src/collab/calendar.ts');
export const { today } = await import('../src/collab/deadlines.ts');
