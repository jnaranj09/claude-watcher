// The entry: `zodConfig` first, before any module that builds a shared schema (see zodConfig.ts).
import './src/connection/zodConfig'
import { registerRootComponent } from 'expo'
import { App } from './App'

registerRootComponent(App)
