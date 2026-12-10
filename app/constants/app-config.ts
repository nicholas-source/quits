import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import {
  createSolanaDevnet,
  createSolanaMainnet,
  createSolanaLocalnet,
  createSolanaTestnet,
  SolanaCluster,
} from '@wallet-ui/react-native-kit'

export class AppConfig {
  // Wallets show and scan this address. Solflare's scanner blocked quits-flax.vercel.app as a scam
  // site on 2026-12-10 (the domain then served an empty 404 at its root) while the same transaction
  // went through under the repo's address. Switch back once the domain is cleared.
  static identity: DappIdentity = { name: 'Quits', uri: 'https://github.com/nicholas-source/quits' }
  // Mainnet first: every Quits payment is a mainnet transaction (USDC, Jupiter routes and the
  // server all live there), so the wallet must be authorized for mainnet to pay. The keyless
  // public endpoint only serves the wallet screen's diagnostics; payments go through the server.
  static networks: SolanaCluster[] = [
    createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' }),
    createSolanaDevnet({ url: 'https://api.devnet.solana.com' }),
    createSolanaLocalnet({ url: 'http://localhost:8899' }),
    createSolanaTestnet({ url: 'https://api.testnet.solana.com' }),
  ]
}
