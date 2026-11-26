// Hook for drag-resizing the left sidebar width.
import { useState, useCallback } from "react";

export function usePanelResize(initial = 430, min = 360, max = 620) {
  const [panelWidth, setPanelWidth] = useState(initial);

  const startResize = useCallback(
    (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = panelWidth;

      function move(pointerEvent) {
        setPanelWidth(Math.min(max, Math.max(min, startWidth + pointerEvent.clientX - startX)));
      }
      function stop() {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
        document.body.classList.remove("resizing-panel");
      }
      document.body.classList.add("resizing-panel");
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
    },
    [panelWidth, min, max]
  );

  return { panelWidth, startResize };
}
