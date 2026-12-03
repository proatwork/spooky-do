/**
 * Feature 016 FR-007 (research R8): the product's version, from the root package.json, fixed into
 * the build. A named JSON import ships only this string.
 */
import { version } from "../../../../package.json";

export const APP_VERSION: string = version;
