import { TriangleAlert } from "lucide-react";
import { Modal } from "./Modal.tsx";

export type ConfirmRequest = { message: string; resolve: (ok: boolean) => void };

export function ConfirmDialog({ request }: { request: ConfirmRequest }) {
  return (
    <Modal
      label="Large job"
      onClose={() => request.resolve(false)}
      className="w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-white shadow-2xl"
    >
      <div className="space-y-4 p-6">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <TriangleAlert className="text-amber-600" aria-hidden /> This is a large job
        </h2>
        <p className="text-sm text-muted">
          {request.message} It may take a while, and your browser could run out of memory.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            data-autofocus
            className="btn-tool border border-line px-4"
            onClick={() => request.resolve(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary h-9 px-4 text-sm"
            onClick={() => request.resolve(true)}
          >
            Continue anyway
          </button>
        </div>
      </div>
    </Modal>
  );
}
