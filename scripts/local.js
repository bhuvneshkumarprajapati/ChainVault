import { JsonRpcProvider, ContractFactory } from 'ethers'
import artifact from '../.artifacts/registry.json' with { type: 'json' }

// Loopback dev chain only. Public testnet deployment is handled by the wallet UI.
const provider = new JsonRpcProvider('http://127.0.0.1:8545')
if ((await provider.getNetwork()).chainId !== 31337n) throw Error('Expected local chain 31337.')
const signer = await provider.getSigner(0)
const registry = await new ContractFactory(artifact.abi, artifact.bytecode, signer).deploy()
await registry.waitForDeployment()
console.log('Registry', await registry.getAddress(), 'Owner', await signer.getAddress())
provider.destroy()
