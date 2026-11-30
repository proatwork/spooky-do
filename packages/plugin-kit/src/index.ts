/** The plugin kit (feature 011 research R12). The fake harness is `@ppm/plugin-kit/harness`. */
export { checkOutboundUrl, type UnsafeUrlReason } from "@ppm/shared";
export {
  API_PREFIX,
  ApiCallError,
  type ApiClient,
  apiClient,
  type FetchLike,
  type PluginStorage,
  STORAGE_PATH,
  type StorageItem,
  type StoragePage,
  UNKNOWN_ERROR_CODE,
} from "./api";
export {
  definePlugin,
  type EventSubscription,
  manifestSchema,
  PLUGIN_ID_PATTERN,
  type PluginManifest,
  type PluginManifestInput,
  SETTING_TYPES,
  type SettingField,
  type SettingType,
} from "./manifest";
export {
  API_FETCH,
  createPlugin,
  type EventContext,
  type HandlerResult,
  type PluginEnv,
  type PluginHandlers,
  type PluginWorker,
  type ScheduledContext,
} from "./plugin";
export {
  type ApiAccess,
  apiAccessSchema,
  type EventsRequest,
  eventsRequestSchema,
  type Installation,
  installationSchema,
  PLUGIN_PATHS,
  type PluginSettings,
  type ScheduledRequest,
  scheduledRequestSchema,
  settingsSchema,
} from "./protocol";
