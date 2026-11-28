/**
 * The server-side id of THIS device's registration row (devices.id), kept in
 * memory after registerCurrentDevice() succeeds. Security events fall back to it
 * so every event is tied to a device and the Risky Devices list can score it.
 */
let current: string | undefined;
export function setCurrentDeviceId(id: string | undefined | null): void {
  current = id ? String(id) : undefined;
}
export function getCurrentDeviceId(): string | undefined {
  return current;
}
