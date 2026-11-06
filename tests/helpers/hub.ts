/** Set E2E_HUB_PORT when port 3000 is taken by something else. */
export const HUB = `http://localhost:${process.env.E2E_HUB_PORT ?? '3000'}`
