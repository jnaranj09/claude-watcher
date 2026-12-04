// The phone remote's state and the payloads of its IPC channels (spec 2026-11-25 §5, §6). Main owns
// the state and pushes it over `CH.remoteState`, validated AT SOURCE; the renderer's Settings →
// Phone draws it. Separate from `ServerHealthSchema` (which stays as it is).
//
// `health`: off / starting / listening / no_tailscale / port_in_use / failed. `device` is the one
// paired phone: its name and times only — the id and the token hash never leave main.

import { z } from 'zod'

export const REMOTE_HEALTH_STATES = [
  'off',
  'starting',
  'listening',
  'no_tailscale',
  'port_in_use',
  'failed'
] as const

export const RemoteDeviceViewSchema = z
  .object({
    name: z.string(),
    pairedAt: z.number().int().nonnegative(),
    lastSeenAt: z.number().int().nonnegative()
  })
  .strict()

export const RemoteStateSchema = z
  .object({
    health: z.enum(REMOTE_HEALTH_STATES),
    device: RemoteDeviceViewSchema.nullable()
  })
  .strict()

/** `CH.remoteSetEnabled` arg (renderer → main, untrusted: parse-and-throw). */
export const RemoteSetEnabledSchema = z.object({ enabled: z.boolean() }).strict()

/** The refusal of `CH.remotePairStart` when nothing is bound (no code is minted). */
export const REMOTE_PAIR_REFUSALS = ['remote_not_listening'] as const

/** `CH.remotePairStart` answer: what the QR code carries, or the refusal. */
export const RemotePairStartResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      host: z.string().min(1),
      port: z.number().int().min(1).max(65535),
      code: z.string().min(1),
      expiresAt: z.number().int().nonnegative()
    })
    .strict(),
  z.object({ ok: z.literal(false), code: z.enum(REMOTE_PAIR_REFUSALS) }).strict()
])

export type RemoteHealth = (typeof REMOTE_HEALTH_STATES)[number]
export type RemoteState = z.infer<typeof RemoteStateSchema>
export type RemoteDeviceView = z.infer<typeof RemoteDeviceViewSchema>
export type RemotePairStartResult = z.infer<typeof RemotePairStartResultSchema>
