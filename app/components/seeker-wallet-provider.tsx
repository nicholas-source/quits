import {
  DappIdentity,
  SeekerConnect,
  SeekerConnectError,
  SeekerSignInPayload,
  SeekerSignInResult,
  StoredAuthorization,
} from '@solana-mobile/seeker-connect-react-native'
import {
  Address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Client, createDefaultClient, SolanaCluster } from '@wallet-ui/react-native-kit'
import { createContext, PropsWithChildren, useContext, useMemo } from 'react'

import { whileWalletOpen } from '@/modules/wallet-wait'

export interface SeekerWalletAccount {
  address: Address
  label: string
}

export interface SeekerWalletContextValue {
  account?: SeekerWalletAccount
  chain: string
  client: Client
  connect: () => Promise<SeekerWalletAccount>
  disconnect: () => Promise<void>
  identity: DappIdentity
  sendTransactions: (instructions: Instruction[]) => Promise<string>
  /** Signs and sends one transaction the server built (wire format, no signatures); returns its base58 signature. */
  signAndSendBuilt: (transaction: Uint8Array) => Promise<string>
  signIn: (payload?: SeekerSignInPayload) => Promise<SeekerSignInResult>
  signMessages: (message: Uint8Array) => Promise<Uint8Array>
}

const SeekerWalletContext = createContext<SeekerWalletContextValue>({} as SeekerWalletContextValue)

/**
 * The wallet that answered holds a different account from the one the transaction was built for,
 * so it could not sign it (a shop on Solflare while Quits was connected to a Phantom account).
 */
export class WrongAccountError extends Error {
  constructor(
    readonly expected: string,
    readonly answered: string,
  ) {
    super(`The wallet answered with ${answered}, not ${expected}`)
  }
}

export function useSeekerWallet() {
  return useContext(SeekerWalletContext)
}

/**
 * How long a wallet may take to answer. The 30 s default lapsed on a Redmi Note 11, where HyperOS
 * kills Phantom in the background and its cold start took longer than that.
 */
const ASSOCIATION_MS = 60_000
const AFTER_AUTHORIZE_MS = 1_200

export function SeekerWalletProvider({
  children,
  cluster,
  identity,
}: PropsWithChildren<{ cluster: SolanaCluster; identity: DappIdentity }>) {
  const chain = cluster.id
  const queryClient = useQueryClient()
  const queryKey = useMemo(() => ['seeker-authorization', chain], [chain])
  const { data: authorization } = useQuery({
    queryKey,
    queryFn: async () => {
      await SeekerConnect.configure({ chain, identity, associationTimeoutMs: ASSOCIATION_MS })
      const restored = await SeekerConnect.restore()
      return restored?.chain === chain ? restored : null
    },
  })
  const client = useMemo(() => createDefaultClient(cluster), [cluster])

  const value = useMemo<SeekerWalletContextValue>(() => {
    const account = toAccount(authorization)

    async function seeker() {
      await SeekerConnect.configure({ chain, identity, associationTimeoutMs: ASSOCIATION_MS })
      return SeekerConnect
    }

    async function setAuthorization(next: StoredAuthorization | null) {
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, next)
    }

    function connected() {
      if (!account) throw new Error('Connect a wallet first')
      return account
    }

    return {
      account,
      chain,
      client,
      async connect() {
        const next = await whileWalletOpen(async () => (await seeker()).connect())
        await setAuthorization(next)
        return toAccount(next)!
      },
      async disconnect() {
        await (await seeker()).disconnect()
        await setAuthorization(null)
      },
      identity,
      async sendTransactions(instructions) {
        const { address } = connected()
        const { value: latestBlockhash } = await client.rpc.getLatestBlockhash().send()
        const transaction = pipe(
          createTransactionMessage({ version: 0 }),
          (message) => setTransactionMessageFeePayer(address, message),
          (message) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, message),
          (message) => appendTransactionMessageInstructions(instructions, message),
          compileTransaction,
        )
        const payload = new Uint8Array(getTransactionEncoder().encode(transaction))
        const [signature] = await whileWalletOpen(async () => (await seeker()).signAndSendTransactions([payload]))
        return getBase58Decoder().decode(signature)
      },
      async signAndSendBuilt(transaction) {
        const expected = connected().address
        const sc = await seeker()
        // Every payment authorizes afresh in the same wallet launch. Seeker Connect hands a held
        // token to wallets it treats as pre-2.0 (Phantom among them) through `reauthorize`, which
        // Phantom refuses for an app it hasn't verified ("dApp identity is not verified"), while a
        // fresh `authorize` is accepted. Forgetting the token first costs one approval tap.
        await sc.disconnect()
        // The sign request waits AFTER_AUTHORIZE_MS inside the session: Phantom silently drops one
        // that arrives about 50 ms after it authorizes (2026-12-10, Redmi Note 11), while a message
        // signed later in the same flow went through.
        const pay = async () => {
          const [, signed] = await sc.transact([
            { method: 'pause', ms: AFTER_AUTHORIZE_MS, payloads: [] },
            { method: 'signAndSendTransactions', payloads: [transaction] },
          ])
          return signed ?? []
        }
        let signatures: Uint8Array[]
        try {
          signatures = await whileWalletOpen(async () => {
            try {
              return await pay()
            } catch (e) {
              // A wallet that starts cold can open its side of the channel after the adapter's ~4 s of
              // connection attempts (Phantom on a Redmi Note 11 under memory pressure: 11 s). By the
              // second launch it is warm, so one more try is worth it. Nothing was signed either time.
              if (!(e instanceof SeekerConnectError && e.code === 'association-failed')) throw e
              return await pay()
            }
          })
        } catch (e) {
          // Every payment authorizes afresh, so the chooser can land on a wallet or account other
          // than the one this transaction pays from. Say that, rather than a bare wallet error.
          const now = await sc.restore()
          if (now) await setAuthorization(now)
          const answered = now?.accounts[0]?.address
          if (answered && answered !== expected) throw new WrongAccountError(expected, answered)
          throw e
        }
        const [signature] = signatures
        await setAuthorization(await sc.restore())
        if (!signature) throw new Error('The wallet returned no signature')
        return getBase58Decoder().decode(signature)
      },
      async signIn(payload) {
        const client = await seeker()
        const result = await whileWalletOpen(() => client.signIn(payload))
        await setAuthorization(await client.restore())
        return result
      },
      async signMessages(message) {
        const { address } = connected()
        const [signed] = await whileWalletOpen(async () => (await seeker()).signMessages([address], [message]))
        return signed
      },
    }
  }, [authorization, chain, client, identity, queryClient, queryKey])

  return <SeekerWalletContext.Provider value={value}>{children}</SeekerWalletContext.Provider>
}

function toAccount(authorization: StoredAuthorization | null | undefined): SeekerWalletAccount | undefined {
  const account = authorization?.accounts[0]
  return account ? { address: account.address as Address, label: account.label ?? account.address } : undefined
}
