"use client";
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="max-w-xl rounded-lg border border-border bg-card p-5 text-sm">
      <p className="font-medium">Something went wrong</p>
      <p className="mt-2 break-words text-muted-foreground">{error.message}</p>
      <button className="mt-3 underline" onClick={reset}>Try again</button>
    </div>
  );
}
