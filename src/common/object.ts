/**
 * Plain-object helpers.
 *
 * @packageDocumentation
 */

/**
 * Merges user values over default values, returning a new object.
 *
 * @remarks
 * A one-level merge: nested objects are replaced, not merged field by field.
 * Callers that need a deeper merge must merge each nested section themselves.
 *
 * The user values being absent returns a copy of the defaults rather than the
 * defaults themselves, so the result can be mutated without reaching back into
 * whatever constant was passed in.
 *
 * @param defaultValues - The base values.
 * @param userValues - Values to apply on top, if any.
 * @returns A new object; neither input is mutated.
 *
 * @public
 */
export function mergeObjects<T>(defaultValues: T, userValues?: Partial<T>): T {
    if (!userValues) {
        return { ...defaultValues };
    }

    return {
        ...defaultValues,
        ...userValues
    } as T;
}

/**
 * Deep-copies plain data by reading every value through its property access.
 *
 * @remarks
 * `structuredClone` refuses a Proxy outright with a `DataCloneError`, and a
 * node's style is handed out wrapped so that sub-field writes stay observable.
 * A caller that needs a detached snapshot - describing a node, or applying a
 * patch to its style - therefore has to copy field by field.
 *
 * Only the shapes a style block can hold are copied: plain objects, arrays and
 * primitives. Anything else (a class instance, a function) is returned as-is,
 * because a copy would keep its type but lose its behaviour.
 *
 * @param value - The value to copy.
 * @returns A detached copy; the input is not mutated.
 *
 * @public
 */
export function copyPlain<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map((item) => copyPlain(item)) as T;
    }
    if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
        const copy: Record<string, unknown> = {};
        for (const key of Object.keys(value as object)) {
            copy[key] = copyPlain((value as Record<string, unknown>)[key]);
        }
        return copy as T;
    }
    return value;
}
