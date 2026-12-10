import { requireOptionalNativeModule } from 'expo-modules-core'

interface WalletWaitModule {
  begin(): boolean
  end(): void
}

// Optional so a build without the module (an older dev client, tests) still runs the wallet flow.
const native = requireOptionalNativeModule<WalletWaitModule>('WalletWait')

/** Keeps the app running in the background while `work` waits on a wallet. */
export async function whileWalletOpen<T>(work: () => Promise<T>): Promise<T> {
  let held = false
  try {
    held = native?.begin() ?? false
  } catch {
    held = false
  }
  try {
    return await work()
  } finally {
    if (held) native?.end()
  }
}
