import { useEffect, useState } from 'react';

export interface VisualViewportState {
  height: number | null;
  offsetTop: number;
}

/**
 * Tracks window.visualViewport height and offsetTop so mobile web apps stay
 * locked between the top of the visible viewport and the top of the virtual keyboard.
 */
export function useVisualViewport(): VisualViewportState {
  const [viewport, setViewport] = useState<VisualViewportState>(() => {
    if (typeof window !== 'undefined' && window.visualViewport) {
      return {
        height: Math.round(window.visualViewport.height),
        offsetTop: Math.max(0, Math.round(window.visualViewport.offsetTop)),
      };
    }
    return { height: null, offsetTop: 0 };
  });

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const sync = () => {
      // Keep layout document scroll pinned at 0,0 when virtual keyboard opens
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      setViewport({
        height: Math.round(vv.height),
        offsetTop: Math.max(0, Math.round(vv.offsetTop)),
      });
    };

    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);

    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  return viewport;
}
