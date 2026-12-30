const { env } = process
const onRailway = Boolean(env.RAILWAY_ENVIRONMENT_NAME ?? env.RAILWAY_ENVIRONMENT)
export const production = env.NODE_ENV === 'production'

if (onRailway && !env.DATABASE_PATH && !env.RAILWAY_VOLUME_MOUNT_PATH) {
  // Without a volume, every update of the app would erase the budget.
  console.error('Stopped: attach a volume to this service first, so your budget is kept when the app updates.')
  process.exit(1)
}

export const databasePath = env.DATABASE_PATH ?? `${env.RAILWAY_VOLUME_MOUNT_PATH ?? 'data'}/budget.db`
export const port = Number(env.PORT ?? 3000)
export const timeZone = env.APP_TIME_ZONE ?? 'Europe/Stockholm'
export const inviteCode = env.INVITE_CODE || undefined
/** Railway sets this header itself and drops any copy that a visitor sends. */
export const clientIpHeader = env.CLIENT_IP_HEADER ?? (onRailway ? 'x-real-ip' : undefined)
/** Turn off only to try a production build over plain http on your own network. */
export const secureCookies = production && env.INSECURE_COOKIES !== '1'

/** The app's own address, needed so the bank can send people back to it. */
const appUrl = env.APP_URL?.replace(/\/+$/, '') ?? (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${port}`)
/** The bank connection stays off until both values from Enable Banking are set. */
export const bankOptions = env.ENABLE_BANKING_APP_ID && env.ENABLE_BANKING_KEY
  ? { appId: env.ENABLE_BANKING_APP_ID.trim(), key: env.ENABLE_BANKING_KEY, redirectUrl: `${appUrl}/bank`, api: env.ENABLE_BANKING_URL }
  : undefined
