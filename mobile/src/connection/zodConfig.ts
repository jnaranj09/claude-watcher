// Hermes has no `new Function`, so zod must not compile its schemas (spec §9: "`jitless` for
// Hermes"). zod reads `jitless` when a schema is BUILT, so this has to run before
// `@shared/remote/protocol` is evaluated: every entry that can load the shared schemas
// (`index.ts`, `client.ts`, `frames.ts`) imports this file first, and ES modules evaluate their
// imports in order.
import { z } from 'zod'

z.config({ jitless: true })
