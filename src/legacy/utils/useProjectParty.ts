import { useCallback, useEffect, useRef, useState } from 'react';

/** Салют на переход карты в 100%. Открыть уже готовую карту или перерисовать её — не переход. */
export function useProjectParty(mapId: string, percent: number, visible: boolean) {
  const last = useRef({ mapId: '', percent: 0 });
  const [on, setOn] = useState(0);
  useEffect(() => {
    const before = last.current;
    last.current = { mapId: visible ? mapId : '', percent };
    if (!visible || before.mapId !== mapId) setOn(0);
    else if (percent === 100 && before.percent < 100) setOn((n) => n + 1);
  }, [mapId, percent, visible]);
  return { on, end: useCallback(() => setOn(0), []) };
}
