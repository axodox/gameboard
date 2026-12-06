/** A new random id (a GUID), for request ids and the ids the phones choose (entries, members, the device). */
export function newId(): string {
  return crypto.randomUUID();
}

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` has the form of an id (the server only knows events by GUID). */
export function isId(value: string | undefined): boolean {
  return value !== undefined && guid.test(value);
}
