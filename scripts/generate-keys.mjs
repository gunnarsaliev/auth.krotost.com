// Prints a new signing key as an env line. Generate one per environment and never commit it.
import { generateKeyPairSync } from 'node:crypto'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const encoded = Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')

console.log(`CENTRAL_AUTH_PRIVATE_KEY=${encoded}`)
