export type Theme = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'photohouse-theme'

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark' : 'light'
}

export function getStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'system'
  return (localStorage.getItem(THEME_STORAGE_KEY) as Theme) ?? 'system'
}

export function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme === 'system') return getSystemTheme()
  return theme
}

export function applyTheme(resolved: ResolvedTheme, animate: boolean = true) {
  const root = document.documentElement

  // Colours cross-fade only while the user toggles the theme; at every other
  // moment elements keep their own (named) transitions.
  if (animate) root.classList.add('theme-transition')

  root.setAttribute('data-theme', resolved)
  // Also set class for any libraries that use .dark class
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)

  if (animate) {
    window.setTimeout(() => root.classList.remove('theme-transition'), 240)
  }
}

export function saveTheme(theme: Theme) {
  localStorage.setItem(THEME_STORAGE_KEY, theme)
}
