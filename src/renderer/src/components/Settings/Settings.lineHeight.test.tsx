// Settings → Terminal: the line height row (a labeled range + readout, next to the font size).
import { describe, it, expect, afterEach } from 'vitest'
import { act } from 'react'
import { SettingsPanel } from './Settings'
import { settingsStore } from '../../stores/settingsStore'
import { q, renderComponent } from '../../test/renderComponent'
import { stubSettings } from '../../test/settingsBridge'
import { openCategory, resetSettingsPanel, stubThemes } from '../../test/settingsPanelHarness'

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  resetSettingsPanel()
})

function setReactRange(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  setter?.call(el, value)
  act(() => {
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('SettingsPanel — terminal line height', () => {
  it('is a labeled range from 1.0 to 2.0 in steps of 0.1, right after the font size', () => {
    stubSettings()
    stubThemes()
    const r = renderComponent(<SettingsPanel />)
    cleanup = r.unmount
    openCategory(r, 'terminal')

    expect(q(r, 'label[for="settings-terminal-line-height"]')).toHaveTextContent(
      'Terminal line height'
    )
    const range = q<HTMLInputElement>(r, '[data-testid="settings-line-height"]')
    expect(range.id).toBe('settings-terminal-line-height')
    expect(range.type).toBe('range')
    expect([range.min, range.max, range.step]).toEqual(['1', '2', '0.1'])
    expect(q(r, '[data-testid="settings-line-height-value"]')).toHaveTextContent('1.0×')
    const fontSize = q(r, '[data-testid="settings-font-size"]')
    // Its row is the one right after the font size row (input → control group → row).
    const rowOf = (el: Element): Element | null | undefined => el.parentElement?.parentElement
    expect(rowOf(range)?.previousElementSibling).toBe(rowOf(fontSize))
  })

  it('moving it saves terminalLineHeight and the readout follows', () => {
    const stub = stubSettings()
    stubThemes()
    const r = renderComponent(<SettingsPanel />)
    cleanup = r.unmount
    openCategory(r, 'terminal')

    setReactRange(q<HTMLInputElement>(r, '[data-testid="settings-line-height"]'), '1.3')
    expect(stub.setCalls).toContainEqual({ terminalLineHeight: 1.3 })
    act(() => settingsStore.getState().applyPatch({ terminalLineHeight: 1.3 }))
    expect(q(r, '[data-testid="settings-line-height-value"]')).toHaveTextContent('1.3×')
  })
})
