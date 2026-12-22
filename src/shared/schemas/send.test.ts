import { describe, expect, it } from 'vitest'
import {
  SEND_TEXT_MAX,
  SendTextSchema,
  SessionsSendBodySchema,
  SessionsSendOutputSchema,
  SessionsSendParamsSchema
} from './send'

const codes = (text: string): string[] =>
  SendTextSchema.safeParse(text).error?.issues.map((i) => i.message) ?? []

describe('SendTextSchema', () => {
  it('caps at 500 characters', () => {
    expect(SEND_TEXT_MAX).toBe(500)
  })

  it.each([
    { label: 'empty', text: '', code: 'text_empty' },
    { label: 'blank', text: '   ', code: 'text_empty' },
    { label: 'NUL', text: 'claim\u00003', code: 'text_control' },
    { label: 'LF', text: 'claim\n3', code: 'text_control' },
    { label: 'CR', text: 'claim\r3', code: 'text_control' },
    { label: 'TAB', text: 'claim\t3', code: 'text_control' },
    { label: 'ESC', text: 'claim\u001b3', code: 'text_control' },
    { label: 'DEL', text: 'claim\u007f3', code: 'text_control' },
    { label: 'C1', text: 'claim\u00853', code: 'text_control' },
    { label: 'line separator', text: 'claim\u20283', code: 'text_control' },
    { label: 'paragraph separator', text: 'claim\u20293', code: 'text_control' },
    { label: 'shell mode', text: '!ls', code: 'text_shell' },
    { label: 'bare slash command', text: '/cost', code: 'text_bare_command' },
    { label: 'bare command, trailing space', text: '/cost ', code: 'text_bare_command' },
    { label: 'bare command, leading space', text: ' /cost', code: 'text_bare_command' },
    { label: '501 characters', text: 'x'.repeat(501), code: 'text_too_long' },
    { label: '501 astral characters', text: '😀'.repeat(501), code: 'text_too_long' }
  ])('refuses $label with $code', ({ text, code }) => {
    expect(codes(text)).toContain(code)
  })

  it.each([
    { label: 'only newlines', text: '\n\n', code: 'text_control' },
    { label: '501 spaces', text: ' '.repeat(501), code: 'text_too_long' }
  ])('reports $code first for $label', ({ text, code }) => {
    expect(codes(text)[0]).toBe(code)
  })

  it.each([
    { label: 'slash command with an argument', text: '/pm claim 3' },
    { label: '500 characters', text: 'x'.repeat(500) },
    { label: '500 astral characters', text: '😀'.repeat(500) },
    { label: 'accents and Spanish punctuation', text: 'hola, ¿qué tal?' }
  ])('accepts $label', ({ text }) => {
    expect(SendTextSchema.safeParse(text).data).toBe(text)
  })

  it('never echoes the refused text in an issue', () => {
    const issues = SendTextSchema.safeParse('!secret-text').error?.issues
    expect(JSON.stringify(issues)).not.toContain('secret-text')
  })
})

describe('sessions.send shapes are strict', () => {
  it('body: the text only', () => {
    expect(SessionsSendBodySchema.safeParse({ text: 'go' }).success).toBe(true)
    expect(SessionsSendBodySchema.safeParse({ text: 'go', enter: true }).success).toBe(false)
  })

  it('output: sent true only', () => {
    expect(SessionsSendOutputSchema.safeParse({ sent: true }).success).toBe(true)
    expect(SessionsSendOutputSchema.safeParse({ sent: false }).success).toBe(false)
    expect(SessionsSendOutputSchema.safeParse({ sent: true, text: 'go' }).success).toBe(false)
  })

  it('params: a non-empty id only', () => {
    expect(SessionsSendParamsSchema.safeParse({ id: 'a' }).success).toBe(true)
    expect(SessionsSendParamsSchema.safeParse({ id: '' }).success).toBe(false)
    expect(SessionsSendParamsSchema.safeParse({ id: 'a', x: 1 }).success).toBe(false)
  })
})
