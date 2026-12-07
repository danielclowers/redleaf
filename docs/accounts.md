# Invite-code accounts

Players do not need GitHub accounts. The administrator opens **Fellowship → Manage invitations and membership → Generate invite code**, copies the code shown once, and shares it privately with the game URL. The recipient selects **Use an invite code**, chooses an unused name and a password, and enters the game.

Invites expire after seven days and can be revoked before use. Each creates exactly one player, credential record, save, and fellowship membership in a single D1 transaction. Only a hash of the 128-bit random code is stored. Competing claims and duplicate names cannot leave orphan players or consume a rejected registration's code. If a registration response is lost, the player can sign in using the name and password they just chose; they should not create a second account.

Names are unique after Unicode NFKC normalization, trimming/collapsing spaces, and lowercasing. Names allow 1–32 visible characters, including Unicode letters, punctuation, spaces, and basic emoji; control and invisible formatting characters are rejected. They are independent of the immutable player ID and confer no administrator privileges. Passwords allow 12–128 characters, including spaces; a passphrase is encouraged.

## Existing players

Open **Account** while signed in. Choose a name and password to add direct sign-in to the same settlement. Existing player IDs, administrator status, buildings, resources, workers, milestones, project contributions, and game-session fences are preserved. Later name/password changes require the current password and revoke other authentication sessions. The current session remains usable. The account dialog never stores passwords in browser storage.

Existing sessions still resume automatically where cross-site cookies are permitted. A Redleaf popup on the Worker origin handles sign-in and registration, so it sets a first-party HttpOnly session cookie even when GitHub Pages cannot use third-party cookies. The popup posts the opaque token only to the exact configured game origin. The frontend verifies both sender origin and window identity and keeps the token only in memory. Request bodies and credentials never go into URLs.

The popup's **Existing GitHub settlement?** section retains optional legacy GitHub sign-in so an existing player can prove ownership and add a password if their old session expired. It is unnecessary for new players and after setting a password. GitHub remains the code host and Pages provider, independent of player authentication.

## Forgotten passwords

The administrator can generate a **Recovery code** beside a player's membership entry. The recipient uses **Use an invite code** with that code, a name, and a new password. A recovery code expires after 24 hours, is single-use, and targets one existing player. It replaces credentials and signs out prior authentication sessions without resetting or advancing the settlement. It does not restore removed fellowship membership or suspended access. Successful recovery or a password change revokes other outstanding recovery codes for that player.

The UI has no email dependency. If the administrator loses access, an operator with the existing Cloudflare CLI permissions can generate a recovery code in their own terminal:

```sh
npm run invite -- --recover-admin
```

The same script supports `npm run invite` for a normal code, `--recover-player PLAYER_UUID` for a specific account, and `--local` for the separate development database. It prints the new code only in that terminal. Do not paste recovery codes into chat or commit them.

## Password storage and limits

`AUTH_PEPPER` is a random server-only Cloudflare secret, separate from D1. Run `npm run configure:accounts` once for a deployment. The script generates it in memory, sends it through stdin with Wrangler disk logging disabled, and refuses to replace an existing value. Local development uses an explicitly nonproduction fixture pepper.

Passwords use Web Crypto PBKDF2-HMAC-SHA256 with a unique 128-bit salt and 100,000 iterations, followed by HMAC-SHA256 with `AUTH_PEPPER`. Verification uses Web Crypto's HMAC verification. No plaintext password or unsalted fast password digest is persisted. Missing pepper configuration fails closed.

The work factor reflects the deployed Workers PBKDF2 cap described in [Cloudflare's workerd discussion](https://github.com/cloudflare/workerd/pull/7550). It is below [OWASP's recommended 600,000 iterations for PBKDF2-SHA256](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html); the separate pepper, passphrase minimum, and rate limits are deliberate mitigations. A database-only compromise does not expose an offline password verifier without the pepper. If the deployment later supports a stronger work factor or memory-hard KDF within its runtime budget, version and migrate hashes on successful sign-in rather than silently changing the algorithm.

**Do not rotate or lose the pepper casually.** Existing password hashes depend on it. Recovery codes can establish new credentials after a deliberate rotation, preserving saves, but every affected password must be reset. Cloudflare account access and backups must be protected independently of the database.

Sign-in, registration, and password changes use per-IP and per-name limits over ten-minute windows. Rate-limit keys are server-keyed hashes; raw IP addresses are not stored. Invalid and absent accounts receive the same login error and incur the password verifier cost. Every auth mutation requires JSON and an allowed Origin. Only login/registration additionally permit the Worker's own origin for its popup form. Recovery rechecks suspension inside its transaction; session creation rechecks both account status and the verified credential salt to fence concurrent password changes.

## Migration and checks

`0003_invite_accounts.sql` reserves existing player names, adds credentials, hashed access codes, and rate-limit counters. It does not rewrite save JSON, existing session tokens, or role identifiers. Check for duplicate case-insensitive existing names before applying the unique name index; resolve any collision explicitly while preserving player IDs.

Worker tests cover custom-name signup, direct login, code expiry/revocation, racing claims and names, credential privacy, existing-admin conversion, password changes and session revocation, concurrent recovery, membership/suspension boundaries, and throttling. The browser scenario uses the real popup and admin controls to register, refresh, sign out/in without GitHub, convert an existing admin, and recover a renamed settlement while retaining its supplies.
