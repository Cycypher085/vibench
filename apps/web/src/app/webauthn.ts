import { browserSupportsWebAuthn, sendSignal, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { creationOptions, requestOptions, responseJSON, type WebAuthn } from '@/lib/passkey.ts';

/**
 * The system's passkey sheet (Face ID on an iPhone): the one place the browser library is used. The
 * app's pages reach it through app/runtime.ts's `webauthn`, the hosted page's pairing through
 * hosted/pairing-browser.ts; the stories have the pretend server's.
 */
export const browserWebAuthn: WebAuthn = {
  supported: browserSupportsWebAuthn,
  authenticate: async (options) => responseJSON(await startAuthentication({ optionsJSON: requestOptions(options) })),
  register: async (options) => responseJSON(await startRegistration({ optionsJSON: creationOptions(options) })),
  forget: (rpId, credentialId) => sendSignal({ signalName: 'unknownCredential', rpID: rpId, credentialID: credentialId }),
};
