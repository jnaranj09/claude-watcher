// The phone's copies of the remote server's wire constants (spec Constants). `contract.test.ts`
// compares them with `src/main/remote/remoteContract.ts`, so they cannot drift.

/** Phone RPC timeout: an `rpc` with no `rpc.result` after this long fails with `rpc_timeout`. */
export const RPC_TIMEOUT_MS = 15_000
/** The WebSocket upgrade path and the pairing path on the desktop's remote port. */
export const REMOTE_WS_PATH = '/v1/remote'
export const REMOTE_PAIR_PATH = '/v1/remote/pair'
/** Close code for a revoked or replaced device. */
export const CLOSE_REVOKED = 4401
/** Close code main sends after `welcome {ok:false, code:'version_mismatch'}`. */
export const CLOSE_VERSION_MISMATCH = 1008
