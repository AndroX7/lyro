/** Where access requests go. Accounts are created by hand (see README → Logins). */
export const DISCORD_USERNAME = 'artheil_vein'

/**
 * Optional: the account's numeric Discord user ID (Settings → Advanced → Developer Mode, then
 * right-click your name → Copy User ID). With it, "Open Discord" jumps straight to the profile;
 * without it, Discord opens on the DM list and the visitor adds the username as a friend.
 */
export const DISCORD_USER_ID = ''

export const discordUrl = () => (DISCORD_USER_ID ? `https://discord.com/users/${DISCORD_USER_ID}` : 'https://discord.com/channels/@me')
