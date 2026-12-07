/**
 * Firebase Phone Auth Client Module
 * Sends real SMS OTP directly to the user's SIM card via Google Firebase Auth.
 */

let firebaseApp = null;
let firebaseAuth = null;
let recaptchaVerifier = null;
let confirmationResult = null;
let authMod = null;

export async function initFirebasePhoneAuth(config) {
  if (!config || !config.apiKey || !config.authDomain || !config.projectId) {
    return false;
  }
  const appMod = await import('https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js');
  authMod = await import('https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js');

  firebaseApp = appMod.initializeApp(config);
  firebaseAuth = authMod.getAuth(firebaseApp);
  firebaseAuth.useDeviceLanguage();
  return true;
}

export function isFirebasePhoneReady() {
  return Boolean(firebaseAuth && authMod);
}

export async function sendFirebaseSmsOtp(phoneE164, containerId = 'recaptcha-container') {
  if (!isFirebasePhoneReady()) {
    throw new Error('Firebase Phone Auth is not initialized.');
  }

  if (recaptchaVerifier) {
    try {
      recaptchaVerifier.clear();
    } catch {}
    recaptchaVerifier = null;
  }

  recaptchaVerifier = new authMod.RecaptchaVerifier(firebaseAuth, containerId, {
    size: 'invisible'
  });

  confirmationResult = await authMod.signInWithPhoneNumber(firebaseAuth, phoneE164, recaptchaVerifier);
  return true;
}

export async function confirmFirebaseSmsOtp(sixDigitCode) {
  if (!confirmationResult) {
    throw new Error('Please request an SMS OTP first.');
  }
  const credential = await confirmationResult.confirm(String(sixDigitCode).trim());
  const idToken = await credential.user.getIdToken();
  return idToken;
}
