import { getServerT } from "@/lib/i18n/server";
import { requireSuperAdmin } from "@/lib/admin";
import { getAllSettings, SETTING_KEYS } from "@/lib/platform-settings";
import {
  PlatformSettingsSection,
  PlanLimitsSection,
  BillingSettings,
  EmailSettingsSection,
  FaceSettingsSection,
} from "./SettingsClient";

export default async function SettingsPage() {
  const session  = await requireSuperAdmin();
  // getAllSettings covers the new SES keys too since SETTING_KEYS now includes them
  const settings = await getAllSettings();
  const { rate, currency, grace, save, invalid, saved } = (await getServerT()).billing;

  // Parse storage GB from bytes string
  function bytesToGb(key: string): number {
    const bytes = parseFloat(settings[key as keyof typeof settings] ?? "0");
    return parseFloat((bytes / 1024 ** 3).toFixed(4));
  }

  return (
    <div className="space-y-6">

      <PlatformSettingsSection
        initial={{
          appName:         settings[SETTING_KEYS.APP_NAME],
          supportEmail:    settings[SETTING_KEYS.SUPPORT_EMAIL],
          maintenanceMode: settings[SETTING_KEYS.MAINTENANCE_MODE] === "true",
          signupsEnabled:  settings[SETTING_KEYS.SIGNUPS_ENABLED]  !== "false",
        }}
      />

      <BillingSettings price={settings.payg_price_per_gb_minor} grace={settings.payg_grace_days}
        labels={{ rate, currency, grace, save, invalid, saved }} />
      <PlanLimitsSection
        initial={{
          storageFreeGb:   bytesToGb(SETTING_KEYS.PLAN_STORAGE_FREE),
          storagePaygGb:    bytesToGb(SETTING_KEYS.PLAN_STORAGE_PAYG),
          maxEventsFree:   parseInt(settings[SETTING_KEYS.MAX_EVENTS_FREE],  10),
          maxEventsPayg:    parseInt(settings[SETTING_KEYS.MAX_EVENTS_PAYG],   10),
        }}
      />

      <EmailSettingsSection
        adminEmail={session.user.email}
        initialSes={{
          fromEmail: settings[SETTING_KEYS.SES_FROM_EMAIL],
          awsRegion: settings[SETTING_KEYS.SES_AWS_REGION],
          awsKeyId:  settings[SETTING_KEYS.SES_AWS_KEY_ID],
          // Never send the secret to the client — just tell it whether one is stored
          hasSecret: settings[SETTING_KEYS.SES_AWS_SECRET].length > 0,
        }}
      />

      <FaceSettingsSection
        initial={{
          featureEnabled:      settings[SETTING_KEYS.FACE_FEATURE_ENABLED]      !== "false",
          defaultIndexing:     settings[SETTING_KEYS.FACE_DEFAULT_INDEXING]      === "true",
          similarityThreshold: parseFloat(settings[SETTING_KEYS.FACE_SIMILARITY_THRESHOLD]),
          maxPerEvent:         parseInt(settings[SETTING_KEYS.FACE_MAX_PER_EVENT], 10),
        }}
      />

    </div>
  );
}
