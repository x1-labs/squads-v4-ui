// Outside useSettings.tsx so that modules without React, and their tests, can
// read it. Namespaced per network like the settings there.
const NETWORK_SUFFIX = process.env.APP_NETWORK ? `:${process.env.APP_NETWORK}` : '';
const LOAD_REMOTE_IMAGES_KEY = `x-load-remote-images${NETWORK_SUFFIX}`;

/**
 * Whether the browser may contact the hosts that token creators and validators
 * chose for their images. On until the user turns it off in Settings.
 */
export const getLoadRemoteImages = (): boolean =>
  typeof window !== 'undefined' && localStorage.getItem(LOAD_REMOTE_IMAGES_KEY) !== 'false';

export const saveLoadRemoteImages = (load: boolean) =>
  localStorage.setItem(LOAD_REMOTE_IMAGES_KEY, String(load));
