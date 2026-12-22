import { t } from './prefs'

const KNOWN: [RegExp, string][] = [
  [/failed to fetch|networkerror|load failed|network request failed/i, 'No internet connection. Check it, then try again.'],
  [/jwt expired|invalid jwt|refresh token/i, 'Your login has expired. Log out, then log in again.'],
  [/row-level security|permission denied/i, 'Your account is not allowed to do this. Ask the master admin.'],
  [/duplicate key/i, 'Something with the same name or number is already saved. Use a different one.'],
  [/foreign key/i, 'This is still used by other records, so it cannot be deleted.'],
]

/** Plain words for technical messages; anything not recognised is shown as it is. */
export function friendlyError(message: string): string {
  const hit = KNOWN.find(([re]) => re.test(message))
  return hit ? t(hit[1]) : message
}
