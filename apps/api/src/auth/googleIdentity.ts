import type { GoogleProfile } from '../db/users';

export interface GoogleIdentity {
  authorizationUrl(input: { state: string; codeVerifier: string; redirectUri: string }): string;
  exchange(input: { code: string; codeVerifier: string; redirectUri: string }): Promise<GoogleProfile>;
}
