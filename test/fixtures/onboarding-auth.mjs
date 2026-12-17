// Preload only in the throwaway onboarding server. Pi still selects its real
// login methods. No device code or token request leaves the test process.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname !== 'auth.openai.com') return originalFetch(input, options);
  if (url.pathname === '/api/accounts/deviceauth/usercode') {
    return Response.json({device_auth_id: 'local-fixture', user_code: 'TEST-ONLY', interval: '5'});
  }
  if (url.pathname === '/api/accounts/deviceauth/token') return Response.json({}, {status: 403});
  throw Error('Unexpected OpenAI authentication request in offline test');
};
