/**
 * The one place a failure is shown on a page (R10): the text arrives
 * already formatted by `errorText` in `lib/client/api.ts` — "HTTP 422 —
 * <detail>" for a backend error, "backend unreachable" for the BFF's 502.
 * An optional Dismiss button lets a page clear a failure that no longer
 * applies (nothing retries on its own).
 */

interface ErrorBannerProps {
  /** The inline text, from `errorText`. */
  text: string;
  /** When given, a Dismiss button is rendered and calls this. */
  onDismiss?: () => void;
}

export default function ErrorBanner({ text, onDismiss }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 border-l-4 border-red-800 bg-red-50 p-3 text-sm text-red-950"
    >
      <p className="min-w-0 flex-1 break-words">{text}</p>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 rounded border border-red-800 px-2 py-1 font-medium hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
}
