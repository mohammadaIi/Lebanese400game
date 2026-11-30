/** URL flags that survive in-app navigation (kept for the browser session). */
function flag(name: string): boolean {
  const present = new URLSearchParams(location.search).has(name);
  try {
    if (present) sessionStorage.setItem(`l400.${name}`, '1');
    return sessionStorage.getItem(`l400.${name}`) === '1';
  } catch {
    return present;
  }
}

/** Test hooks (projection of 3D objects for end-to-end tests). */
export const E2E: boolean = import.meta.env.DEV || flag('e2e');
/** Faster animations (end-to-end runs). */
export const FAST: boolean = flag('fast');
