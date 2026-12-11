import { useSyncExternalStore } from 'react'

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

interface PwaInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null
  isInstalled: boolean
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  )
}

let state: PwaInstallState = {
  deferredPrompt: null,
  isInstalled: checkIsStandalone(),
}

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault()
    state = {
      ...state,
      deferredPrompt: e as BeforeInstallPromptEvent,
    }
    emit()
  })

  window.addEventListener('appinstalled', () => {
    state = {
      deferredPrompt: null,
      isInstalled: true,
    }
    emit()
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): PwaInstallState {
  return state
}

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)

  const triggerInstall = async (): Promise<
    'accepted' | 'dismissed' | 'unavailable'
  > => {
    if (!snapshot.deferredPrompt) {
      return 'unavailable'
    }
    await snapshot.deferredPrompt.prompt()
    const choice = await snapshot.deferredPrompt.userChoice
    if (choice.outcome === 'accepted') {
      state = { deferredPrompt: null, isInstalled: true }
      emit()
    }
    return choice.outcome
  }

  return {
    isInstalled: snapshot.isInstalled,
    canNativeInstall: snapshot.deferredPrompt !== null,
    triggerInstall,
  }
}
