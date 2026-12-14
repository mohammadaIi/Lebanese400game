/**
 * Where a pointer is on the screen, in pixels. Browsers give client
 * coordinates; touches in the phone apps give page coordinates (React Three
 * Fiber passes React Native's touch). Only movements are used, so both work.
 */
export function pointerXY(e: { clientX?: number; clientY?: number; pageX?: number; pageY?: number }): { x: number; y: number } {
  return { x: e.clientX ?? e.pageX ?? 0, y: e.clientY ?? e.pageY ?? 0 };
}
