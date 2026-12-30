import { FileWarning } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pdfRenderEngine } from "../engines/pdfRenderEngine.ts";
import type { PageRef, SourceDoc } from "../types/workspace.ts";

type Props = {
  source: SourceDoc;
  page: PageRef;
  width: number;
  height: number;
};

export function PageCanvas({ source, page, width, height }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const { pageIndex, rotation } = page;

  useEffect(() => {
    const canvas = ref.current!;
    const controller = new AbortController();
    pdfRenderEngine
      .render(source, { pageIndex, rotation }, canvas, { width, height }, controller.signal)
      .then(
        () => {
          if (controller.signal.aborted) return;
          const fit = Math.min(width / canvas.width, height / canvas.height);
          canvas.style.width = `${canvas.width * fit}px`;
          canvas.style.height = `${canvas.height * fit}px`;
          setState("ready");
        },
        () => !controller.signal.aborted && setState("error"),
      );
    return () => controller.abort();
  }, [source, pageIndex, rotation, width, height]);

  useEffect(() => {
    const canvas = ref.current!;
    return () => {
      canvas.width = canvas.height = 0;
    };
  }, []);

  return (
    <div className="relative flex items-center justify-center" style={{ width, height }}>
      {state === "loading" && (
        <div className="absolute h-4/5 w-3/5 animate-pulse rounded bg-canvas" aria-hidden />
      )}
      {state === "error" && <FileWarning className="text-muted" aria-label="Preview unavailable" />}
      <canvas
        ref={ref}
        aria-hidden
        className={`max-h-full max-w-full bg-white shadow-[0_0_0_1px_#e3e4ea,0_2px_6px_rgb(0_0_0/0.08)] ${state === "ready" ? "" : "hidden"}`}
      />
    </div>
  );
}
