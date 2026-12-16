import { getSetting, SETTING_KEYS } from "@/lib/platform-settings";

export default async function MaintenancePage() {
  const appName = await getSetting(SETTING_KEYS.APP_NAME);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4 text-center">
      <div className="max-w-md">
        {/* Icon */}
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100">
          <svg className="h-8 w-8 text-amber-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z" />
          </svg>
        </div>

        <h1 className="text-2xl font-medium text-neutral-900">{appName} is under maintenance</h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-500">
          Galleries and uploads are paused while the service is updated. They will be back shortly.
        </p>

        <p className="mt-8 inline-flex items-center gap-2 text-sm text-neutral-500">
          <span className="h-2 w-2 rounded-full bg-brand" />
          Maintenance in progress
        </p>
      </div>
    </div>
  );
}
