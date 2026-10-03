// Any setup scripts you might need go here

// Load .env.test (never the production database or Redis)
import { loadTestEnv } from './tests/helpers/testEnv'

loadTestEnv()
