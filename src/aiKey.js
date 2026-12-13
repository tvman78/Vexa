// The user's own Anthropic API key for Lens photo search, stored only on this device.
const KEY_STORE = 'vexa.anthropicKey';
export const readAiKey = () => { try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; } };
export const writeAiKey = (key) => { try { key ? localStorage.setItem(KEY_STORE, key) : localStorage.removeItem(KEY_STORE); } catch {} };
