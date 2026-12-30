import { Eye, EyeOff, Loader2, LockKeyhole, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pdfCoreEngine } from "../engines/pdfCoreEngine.ts";
import { errorMessage } from "../utils/format.ts";

export type UnlockRequest = {
  name: string;
  bytes: Uint8Array;
  kind: "password" | "restricted";
  /** Called with the decrypted file, or null to skip it. */
  resolve: (bytes: Uint8Array | null) => void;
};

export function UnlockPrompt({ request }: { request: UnlockRequest }) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const needsPassword = request.kind === "password";

  useEffect(() => {
    if (!busy) input.current?.focus();
  }, [busy]);

  // Hand focus back to the workspace when the prompt goes away.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        document.querySelector<HTMLElement>('[role="option"][tabindex="0"], [data-home]')?.focus();
      });
    },
    [],
  );

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const bytes = await pdfCoreEngine.unlock(request.bytes, needsPassword ? password : "");
      if (bytes) return request.resolve(bytes);
      setError("That password isn't right. Please try again.");
      setPassword("");
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  const Icon = needsPassword ? LockKeyhole : ShieldAlert;

  return (
    <section
      aria-labelledby="unlock-title"
      aria-describedby="unlock-help"
      className="flex shrink-0 justify-center border-b border-amber-200 bg-amber-50 p-4"
    >
      <form
        className="flex w-full max-w-2xl gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void submit();
        }}
      >
        <Icon className="mt-0.5 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1 space-y-3 text-sm">
          <div>
            <h2 id="unlock-title" className="text-base font-semibold break-words">
              {needsPassword
                ? `${request.name} is password protected`
                : `${request.name} has restrictions`}
            </h2>
            <p id="unlock-help" className="text-muted">
              {needsPassword
                ? "Enter the password to open it. The PDF you export won't have a password."
                : "Its owner limited actions such as editing, copying or printing. To work with it here, those restrictions will be removed."}
            </p>
          </div>

          {needsPassword ? (
            <div className="flex items-center rounded-lg border border-line bg-white focus-within:border-ink">
              <input
                ref={input}
                type={visible ? "text" : "password"}
                aria-label="Password"
                placeholder="Password"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={error !== ""}
                aria-describedby={error ? "unlock-error" : undefined}
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
                className="min-w-0 flex-1 bg-transparent px-3 py-2 outline-none"
              />
              <button
                type="button"
                className="btn-tool"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          ) : (
            <label className="flex cursor-pointer items-start gap-2 font-medium">
              <input
                ref={input}
                type="checkbox"
                className="mt-0.5 size-4 accent-brand"
                checked={authorized}
                disabled={busy}
                onChange={(e) => setAuthorized(e.target.checked)}
              />
              I confirm that I'm authorized to remove these restrictions.
            </label>
          )}

          {error && (
            <p id="unlock-error" role="alert" className="text-red-700">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              className="btn-primary h-9 px-4"
              disabled={busy || (needsPassword ? !password : !authorized)}
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {needsPassword ? "Unlock" : "Remove restrictions"}
            </button>
            <button
              type="button"
              className="btn-tool"
              disabled={busy}
              onClick={() => request.resolve(null)}
            >
              Skip this file
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
