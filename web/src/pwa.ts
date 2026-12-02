import { useEffect, useState } from 'react'
import type { LatLon } from './types'

// ---------------------------------------------------------------- install prompt

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent)

/**
 * What the install button should do: 'prompt' = Chrome/Android native install, 'ios' = show
 * "Share → Add to Home Screen" instructions, null = nothing to offer (installed or unsupported).
 */
export function useInstall() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(isStandalone)

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault() // we show our own button instead of the mini-infobar
      setDeferred(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setDeferred(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const mode: 'prompt' | 'ios' | null = installed ? null : deferred ? 'prompt' : isIos() ? 'ios' : null
  const install = async () => {
    if (!deferred) return
    await deferred.prompt()
    await deferred.userChoice
    setDeferred(null) // the event can be used only once
  }
  return { mode, install }
}

// ---------------------------------------------------------------- location

const ORIGIN_KEY = 'kdenabit.origin.v1'
const ASKED_KEY = 'kdenabit.geoAsked.v1'

export function loadOrigin(fallback: LatLon): LatLon {
  try {
    const o = JSON.parse(localStorage.getItem(ORIGIN_KEY) ?? 'null')
    if (Number.isFinite(o?.lat) && Number.isFinite(o?.lon)) return { lat: o.lat, lon: o.lon }
  } catch {
    /* ignore */
  }
  return fallback
}

export function saveOrigin(o: LatLon) {
  try {
    localStorage.setItem(ORIGIN_KEY, JSON.stringify(o))
  } catch {
    /* ignore */
  }
}

/**
 * Locate the user on startup if they already allowed it, or ask once on the very first run.
 * After a refusal we never ask again on our own; the "Moje poloha" button still works.
 */
export async function shouldAutoLocate(): Promise<boolean> {
  if (!navigator.geolocation) return false
  let state: PermissionState | 'unknown' = 'unknown'
  try {
    state = (await navigator.permissions.query({ name: 'geolocation' })).state
  } catch {
    /* Permissions API missing (older Safari) – fall back to "ask once" */
  }
  if (state === 'granted') return true
  if (state === 'denied') return false
  try {
    if (localStorage.getItem(ASKED_KEY)) return false
    localStorage.setItem(ASKED_KEY, '1')
  } catch {
    return false
  }
  return true
}
