// Bundled for Node so the Windows launcher needs no npm install or external RPC.
import { createVM, buildBlock } from '@ethereumjs/vm'
import { createBlock } from '@ethereumjs/block'
import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common'
import { createLegacyTx, createTxFromRLP } from '@ethereumjs/tx'
import {
  bytesToHex,
  hexToBytes,
  createAddressFromPrivateKey,
  createAccount,
} from '@ethereumjs/util'
import { Interface } from 'ethers'
import artifact from '../.artifacts/proofs.json'
export { verifyProof } from '../src/proof.js'

const abi = new Interface(artifact.abi)
export const chainId = 883301
export async function createEngine(seed) {
  const common = createCustomCommon({ chainId }, Mainnet, { hardfork: Hardfork.Paris })
  const vm = await createVM({ common })
  const key = Uint8Array.from(seed)
  const operator = createAddressFromPrivateKey(key)
  await vm.stateManager.putAccount(operator, createAccount({ balance: 10n ** 28n }))
  let head = createBlock(
    {
      header: {
        gasLimit: 30_000_000n,
        baseFeePerGas: 1_000_000_000n,
        timestamp: 0n,
        stateRoot: await vm.stateManager.getStateRoot(),
      },
    },
    { common },
  )
  let contract
  const genesis = bytesToHex(head.hash())

  // Exactly one signed transaction per block. During recovery replay the
  // original bytes and timestamps, then compare the resulting block hashes.
  async function append(action, digest, commitment, time, encoded) {
    if ((action === 'deploy') !== !contract) throw Error('Invalid deployment sequence')
    const data =
      action === 'deploy' ? artifact.bytecode : abi.encodeFunctionData(action, [digest, commitment])
    const tx = encoded
      ? createTxFromRLP(hexToBytes(encoded), { common })
      : createLegacyTx(
          {
            nonce: head.header.number,
            gasPrice: 2_000_000_000n,
            gasLimit: 2_000_000n,
            to: contract,
            data,
          },
          { common },
        ).sign(key)
    if (
      !tx.getSenderAddress().equals(operator) ||
      tx.to?.toString() !== contract?.toString() ||
      bytesToHex(tx.data) !== data ||
      tx.nonce !== head.header.number
    )
      throw Error('Unexpected signed transaction')
    const timestamp =
      BigInt(time) > head.header.timestamp ? BigInt(time) : head.header.timestamp + 1n
    const builder = await buildBlock(vm, {
      parentBlock: head,
      headerData: { timestamp },
      blockOpts: { putBlockIntoBlockchain: false },
    })
    const result = await builder.addTransaction(tx)
    if (result.execResult.exceptionError || result.receipt.status !== 1) {
      await builder.revert()
      throw Error('Local contract rejected ' + action)
    }
    const { block } = await builder.build()
    head = block
    if (action === 'deploy') {
      contract = result.createdAddress
      if (!contract || bytesToHex(await vm.stateManager.getCode(contract)) !== artifact.runtime)
        throw Error('Unexpected local contract runtime')
    }
    return {
      height: Number(block.header.number),
      timestamp: Number(timestamp),
      txHash: bytesToHex(tx.hash()),
      blockHash: bytesToHex(block.hash()),
      parentHash: bytesToHex(block.header.parentHash),
      stateRoot: bytesToHex(block.header.stateRoot),
      raw: bytesToHex(tx.serialize()),
    }
  }

  async function read(digest) {
    await vm.evm.journal.checkpoint()
    try {
      const call = await vm.evm.runCall({
        block: head,
        to: contract,
        isStatic: true,
        caller: operator,
        gasLimit: 200000n,
        data: hexToBytes(abi.encodeFunctionData('proofs', [digest])),
      })
      if (call.execResult.exceptionError) throw Error('Contract read failed')
      const [issued, revoked, issueBlock, revokeBlock] = abi.decodeFunctionResult(
        'proofs',
        call.execResult.returnValue,
      )
      return { issued, revoked, issueBlock: Number(issueBlock), revokeBlock: Number(revokeBlock) }
    } finally {
      await vm.evm.journal.revert()
    }
  }
  return {
    append,
    read,
    info: () => ({
      chainId,
      genesis,
      contract: contract.toString(),
      operator: operator.toString(),
      height: Number(head.header.number),
      head: bytesToHex(head.hash()),
    }),
  }
}
