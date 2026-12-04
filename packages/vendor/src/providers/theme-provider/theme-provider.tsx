import { PropsWithChildren, useCallback, useEffect, useMemo, useState } from "react"
import { z } from "zod"
import { ThemeContext, ThemeOption, ThemeValue } from "./theme-context"

const THEME_KEY = "medusa_admin_theme"

// The persisted choice comes from localStorage, so anything else falls back.
const ThemeOptionSchema = z.enum(["light", "dark", "system"])

function getDefaultValue(): ThemeOption {
  const persisted = ThemeOptionSchema.safeParse(localStorage?.getItem(THEME_KEY))

  if (persisted.success) {
    return persisted.data
  }

  // Kayı panels open dark until the user picks another theme; the same
  // default is applied before the first paint by the app's index.html.
  return "dark"
}

function getThemeValue(selected: ThemeOption): ThemeValue {
  if (selected === "system") {
    if (window !== undefined) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
    }

    // Default to light theme if we can't detect the system preference
    return "light"
  }

  return selected
}

export const ThemeProvider = ({ children }: PropsWithChildren) => {
  const [state, setState] = useState<ThemeOption>(getDefaultValue())
  const [value, setValue] = useState<ThemeValue>(getThemeValue(state))

  const setTheme = useCallback((theme: ThemeOption) => {
    localStorage.setItem(THEME_KEY, theme)

    const themeValue = getThemeValue(theme)

    setState(theme)
    setValue(themeValue)
  }, [])

  useEffect(() => {
    const html = document.querySelector("html")
    if (html) {
      /**
       * Temporarily disable transitions to prevent
       * the theme change from flashing.
       */
      const css = document.createElement("style")
      css.appendChild(
        document.createTextNode(
          `* {
            -webkit-transition: none !important;
            -moz-transition: none !important;
            -o-transition: none !important;
            -ms-transition: none !important;
            transition: none !important;
          }`
        )
      )
      document.head.appendChild(css)

      html.classList.remove(value === "light" ? "dark" : "light")
      html.classList.add(value)
      // Ensures that native elements respect the theme, e.g. the scrollbar.
      html.style.colorScheme = value

      /**
       * Re-enable transitions after the theme has been set,
       * and force the browser to repaint.
       */
      void window.getComputedStyle(css).opacity
      document.head.removeChild(css)
    }
  }, [value])

  const contextValue = useMemo(
    () => ({ theme: state, setTheme }),
    [state, setTheme],
  )

  return (
    <ThemeContext.Provider value={contextValue}>
      {children}
    </ThemeContext.Provider>
  )
}
