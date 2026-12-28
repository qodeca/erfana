// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The app tooltip (#530, plan slice 2 step 5; design § Tooltips and button
 * text; proposed Tooltip card): the browser toolbar's proven tooltip logic
 * (its in-row tooltip, removed in #530 slice 10), generalised so every toolbar shows the
 * same bubble, drawn once in `#portal-root` at fixed coordinates instead of
 * inside a clipping row.
 *
 * A control opts in with `tooltipProps(text)`
 * (`./tooltipProps.ts`): `data-tip` carries the text. Triggers are found by
 * delegation inside `scope`, so a row's buttons need no per-button wiring.
 *
 * - **Shown** on keyboard focus (`:focus-visible`) at once, and on hover after
 *   {@link APP_TOOLTIP_HOVER_DELAY_MS}. Focus wins over hover.
 * - **Esc, shown by keyboard focus**: by default the first Esc only hides it
 *   and is consumed – focus stays; the next Esc does whatever the surface does
 *   with Esc. With `escRoutes` (Select mode) one Esc hides it **and** routes.
 *   Either way it stays hidden until the control loses and regains focus.
 * - **Esc, shown by hover only**: the Esc routes and hides it in the same
 *   press; it stays hidden until the pointer leaves and re-enters. An Esc that
 *   lands elsewhere (a native page took it) is reported with `dismissHover`.
 * - **Text change**: a focus tooltip follows its control's new text; a hover
 *   one was pressed, so it goes.
 * - **Control gone**: a press can take the control's whole tab away, and then
 *   no pointer or focus event says so. The tooltip goes with it.
 * - **Hoverable** (WCAG 1.4.13): the pointer may move from the trigger onto
 *   the bubble without it vanishing.
 * - **Where** (`tooltipPlacement.ts`): above, else below, never over a live
 *   native view, else not shown. A tooltip with no room takes no Esc.
 *
 * MEASURE, THEN SHOW. A new trigger is first laid out hidden (no `data-open`)
 * so the bubble's size is known; the placement is computed in a layout effect,
 * before paint. A window resize or a native view moving sends it back to that
 * measuring pass.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLatestRef } from '../../hooks/useLatestRef'
import { nativeViewGeometry, type NativeViewGeometry } from '../../services/nativeViews/nativeViewGeometry'
import { placeAppTooltip, type TooltipPlacement } from './tooltipPlacement'

/** Hover time before a tooltip shows (Tooltip card: a short delay on hover, none on focus). */
export const APP_TOOLTIP_HOVER_DELAY_MS = 400

/** Options for {@link useAppTooltip}. */
export interface UseAppTooltipOptions {
  /** The element whose `[data-tip]` descendants take the tooltip; it also hears the Esc. */
  readonly scope: React.RefObject<HTMLElement>
  /** `false` hides any tooltip. Default `true`. */
  readonly enabled?: boolean
  /** Select mode is on: one Esc hides a focus tooltip and routes too (QG-4b M12). */
  readonly escRoutes?: boolean
  /** Where the native views are; the production geometry by default (tests inject one). */
  readonly geometry?: NativeViewGeometry
}

/** The bubble to draw: its lines, and where – `null` while it is being measured. */
export interface AppTooltipView {
  readonly lines: readonly string[]
  readonly placement: TooltipPlacement | null
}

/** What {@link useAppTooltip} returns, for `AppTooltipBubble`. */
export interface AppTooltipState {
  /** The bubble to draw, or `null` for none. */
  readonly view: AppTooltipView | null
  /** Attach to the bubble, so it can be measured. */
  readonly bubbleRef: React.RefObject<HTMLSpanElement>
  /** The pointer left the bubble: hide unless it went back onto the trigger. */
  readonly onBubblePointerLeave: (event: React.PointerEvent) => void
  /** A hover-only tooltip's Esc landed elsewhere (a native page took it): hide until the pointer re-enters. */
  readonly dismissHover: () => void
}

interface Shown {
  readonly trigger: HTMLElement
  readonly text: string
  readonly by: 'focus' | 'hover'
}

interface Placed {
  readonly shown: Shown
  readonly placement: TooltipPlacement | null
}

function isFocusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible')
  } catch {
    // An engine without the selector: focus is the only cue there is.
    return true
  }
}

/**
 * Runs the app tooltip for every `[data-tip]` control inside `scope`.
 *
 * @param options - {@link UseAppTooltipOptions}
 * @returns {@link AppTooltipState}
 */
export function useAppTooltip(options: UseAppTooltipOptions): AppTooltipState {
  const { scope, enabled = true, geometry = nativeViewGeometry } = options
  const escRoutesRef = useLatestRef(options.escRoutes === true)
  const [shown, setShown] = useState<Shown | null>(null)
  const [placed, setPlaced] = useState<Placed | null>(null)
  const bubbleRef = useRef<HTMLSpanElement>(null)
  const shownRef = useLatestRef(shown)
  const dismissedFocus = useRef(new WeakSet<HTMLElement>())
  const dismissedHover = useRef(new WeakSet<HTMLElement>())

  const measured = shown !== null && placed?.shown === shown
  const placement = measured && placed !== null ? placed.placement : null
  // No text, or measured with no room: nothing is drawn, and nothing takes an Esc (OD-16).
  const view = shown === null || shown.text === '' || (measured && placement === null) ? null : { lines: shown.text.split('\n'), placement }
  const drawnRef = useLatestRef(view !== null && placement !== null)

  useEffect(() => {
    const root = scope.current
    if (!enabled || root === null) return
    let hoverTimer: ReturnType<typeof setTimeout> | undefined
    const triggerOf = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null
      const trigger = target.closest<HTMLElement>('[data-tip]')
      return trigger !== null && root.contains(trigger) ? trigger : null
    }
    const show = (trigger: HTMLElement, by: Shown['by']): void => setShown({ trigger, text: trigger.dataset.tip ?? '', by })
    const onBubble = (node: EventTarget | null): boolean => node instanceof Node && bubbleRef.current?.contains(node) === true

    const onFocusIn = (event: FocusEvent): void => {
      const trigger = triggerOf(event.target)
      if (trigger === null || dismissedFocus.current.has(trigger) || !isFocusVisible(trigger)) return
      clearTimeout(hoverTimer)
      show(trigger, 'focus')
    }
    const onFocusOut = (event: FocusEvent): void => {
      const trigger = triggerOf(event.target)
      if (trigger === null) return
      dismissedFocus.current.delete(trigger)
      if (shownRef.current?.trigger === trigger && shownRef.current.by === 'focus') setShown(null)
    }
    const onPointerOver = (event: PointerEvent): void => {
      const trigger = triggerOf(event.target)
      const current = shownRef.current
      if (trigger === null || dismissedHover.current.has(trigger) || current?.trigger === trigger || current?.by === 'focus') return
      clearTimeout(hoverTimer)
      hoverTimer = setTimeout(() => show(trigger, 'hover'), APP_TOOLTIP_HOVER_DELAY_MS)
    }
    const onPointerOut = (event: PointerEvent): void => {
      const trigger = triggerOf(event.target)
      if (trigger === null || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return
      clearTimeout(hoverTimer)
      // Onto the bubble: it stays (hoverable); leaving the bubble decides.
      if (onBubble(event.relatedTarget)) return
      dismissedHover.current.delete(trigger)
      if (shownRef.current?.trigger === trigger && shownRef.current.by === 'hover') setShown(null)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const current = shownRef.current
      if (event.key !== 'Escape' || event.isComposing || current === null || !drawnRef.current) return
      if (current.by === 'focus' && document.activeElement === current.trigger) {
        // The first Esc is the tooltip's alone; the next one routes. With escRoutes this one routes as well.
        if (!escRoutesRef.current) {
          event.preventDefault()
          event.stopPropagation()
        }
        dismissedFocus.current.add(current.trigger)
      } else {
        // Hover only: this Esc routes as well, and the tooltip waits for the pointer to come back.
        dismissedHover.current.add(current.trigger)
      }
      setShown(null)
    }

    root.addEventListener('focusin', onFocusIn)
    root.addEventListener('focusout', onFocusOut)
    root.addEventListener('pointerover', onPointerOver)
    root.addEventListener('pointerout', onPointerOut)
    root.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(hoverTimer)
      root.removeEventListener('focusin', onFocusIn)
      root.removeEventListener('focusout', onFocusOut)
      root.removeEventListener('pointerover', onPointerOver)
      root.removeEventListener('pointerout', onPointerOut)
      root.removeEventListener('keydown', onKeyDown)
      setShown(null)
    }
  }, [enabled, scope, shownRef, drawnRef, escRoutesRef])

  // The control's text changed while shown: a focus tooltip follows it; a hover one was pressed, so it goes.
  const trigger = shown?.trigger ?? null
  const by = shown?.by ?? null
  useEffect(() => {
    if (trigger === null) return
    const observer = new MutationObserver(() => {
      if (by === 'hover') {
        dismissedHover.current.add(trigger)
        setShown(null)
      } else {
        setShown({ trigger, text: trigger.dataset.tip ?? '', by: 'focus' })
      }
    })
    observer.observe(trigger, { attributes: true, attributeFilter: ['data-tip'] })
    return () => observer.disconnect()
  }, [trigger, by])

  // The control left the screen, by its own press too: no pointerout or focusout comes from it any more.
  useEffect(() => {
    if (trigger === null) return
    const observer = new ResizeObserver(() => {
      if (trigger.getClientRects().length === 0) setShown((current) => (current?.trigger === trigger ? null : current))
    })
    observer.observe(trigger)
    return () => observer.disconnect()
  }, [trigger])

  // The measuring pass: the bubble is laid out hidden, so its size is known before it shows.
  useLayoutEffect(() => {
    if (shown === null || measured) return
    const bubble = bubbleRef.current
    let next: TooltipPlacement | null = null
    if (bubble !== null && shown.trigger.isConnected) {
      const size = bubble.getBoundingClientRect()
      next = placeAppTooltip({
        trigger: shown.trigger.getBoundingClientRect(),
        bubble: { width: size.width, height: size.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        avoid: geometry.visibleNativeRects().map((nativeView) => nativeView.rect)
      })
    }
     
    setPlaced({ shown, placement: next })
  }, [shown, measured, geometry])

  // While one shows, a resized window or a native view that moves sends it back to measuring.
  useEffect(() => {
    if (shown === null) return
    const remeasure = (): void => setPlaced(null)
    window.addEventListener('resize', remeasure)
    const unsubscribe = geometry.subscribe(remeasure)
    return () => {
      window.removeEventListener('resize', remeasure)
      unsubscribe()
    }
  }, [shown, geometry])

  const onBubblePointerLeave = useCallback(
    (event: React.PointerEvent) => {
      const current = shownRef.current
      if (current?.by !== 'hover') return
      if (event.relatedTarget instanceof Node && current.trigger.contains(event.relatedTarget)) return
      setShown(null)
    },
    [shownRef]
  )

  const dismissHover = useCallback(() => {
    const current = shownRef.current
    if (current?.by !== 'hover') return
    dismissedHover.current.add(current.trigger)
    setShown(null)
  }, [shownRef])

  return { view, bubbleRef, onBubblePointerLeave, dismissHover }
}
