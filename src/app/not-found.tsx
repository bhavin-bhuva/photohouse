export const dynamic = "force-dynamic";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-neutral-50 dark:bg-neutral-950">
      <div className="text-center">
        <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-50">404</h1>
        <p className="mt-2 text-neutral-500 dark:text-neutral-400">Page not found.</p>
      </div>
    </div>
  );
}
