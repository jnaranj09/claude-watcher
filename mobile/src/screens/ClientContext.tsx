// The one connection client, for every screen (created in `App.tsx`).
import { createContext, useContext } from 'react'
import type { Client } from '../connection/client'

const ClientContext = createContext<Client | null>(null)

export const ClientProvider = ClientContext.Provider

export function useClient(): Client {
  const client = useContext(ClientContext)
  if (client === null) throw new Error('useClient outside ClientProvider')
  return client
}
