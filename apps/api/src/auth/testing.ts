import type { GoogleProfile } from '../db/users';
import type { GoogleIdentity } from './googleIdentity';

/** Test double: pretends every authorization code belongs to `profile`. */
export function createFakeGoogleIdentity(profile: GoogleProfile): GoogleIdentity {
  return {
    authorizationUrl: ({ state }) => `https://accounts.example.test/auth?state=${state}`,
    exchange: async () => profile,
  };
}
