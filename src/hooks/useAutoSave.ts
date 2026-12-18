import { useEffect, useRef, useState } from "react";

// Serialize saves and leave a rejected value alone until the user edits it.
export function useAutoSave(values: unknown, isDirty: boolean, save: () => Promise<boolean>, delay = 800) {
  const key = JSON.stringify(values);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });

  const failedKey = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (key !== failedKey.current) failedKey.current = null;
    if (!isDirty || saving || key === failedKey.current) return;
    const timer = setTimeout(async () => {
      setSaving(true);
      setSaved(false);
      setFailed(false);
      try {
        const ok = await saveRef.current();
        failedKey.current = ok ? null : key;
        setSaved(ok);
      } catch {
        failedKey.current = key;
        setFailed(true);
      } finally {
        setSaving(false);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [key, isDirty, saving, delay]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  return { saving, showSaved: saved && !isDirty, failed: failed && isDirty };
}

export function useFormAutoSave<T>(
  values: T,
  action: (previous: null, data: FormData) => Promise<{ error: string } | { success: true }>,
) {
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, setSaved] = useState(values);
  const [error, setError] = useState<string | null>(null);
  const isDirty = JSON.stringify(values) !== JSON.stringify(saved);

  const status = useAutoSave(values, isDirty, async () => {
    setError(null);
    const result = await action(null, new FormData(formRef.current!));
    if ("error" in result) {
      setError(result.error);
      return false;
    }
    setSaved(values);
    return true;
  });

  return { formRef, error: isDirty ? error : null, ...status };
}
