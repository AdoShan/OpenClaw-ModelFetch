export const MODEL_FETCH_ERROR_CODES = {
  invalidInput: "INVALID_INPUT",
  operationFailed: "OPERATION_FAILED",
  staleConfirmation: "CONFIRMATION_STALE",
  removalsMismatch: "CONFIRMATION_REMOVALS_MISMATCH",
  providerChanged: "PROVIDER_CONFIG_CHANGED",
  strategyChanged: "PROVIDER_STRATEGY_CHANGED",
  referencesChanged: "MODEL_REFERENCES_CHANGED",
} as const;

export type ModelFetchErrorCode =
  (typeof MODEL_FETCH_ERROR_CODES)[keyof typeof MODEL_FETCH_ERROR_CODES];

export const MODEL_FETCH_OPERATION_ERROR_MESSAGES = {
  [MODEL_FETCH_ERROR_CODES.staleConfirmation]:
    "模型列表或筛选策略已变化，本次写入已取消。请重试应用。",
  [MODEL_FETCH_ERROR_CODES.removalsMismatch]:
    "待移除模型列表已变化，本次写入已取消。请重试应用。",
  [MODEL_FETCH_ERROR_CODES.providerChanged]:
    "Provider 配置已变化，本次写入已取消。请重试应用。",
  [MODEL_FETCH_ERROR_CODES.strategyChanged]:
    "Provider 筛选策略已变化，本次写入已取消。请重试应用。",
  [MODEL_FETCH_ERROR_CODES.referencesChanged]:
    "模型引用已变化，本次写入已取消。请重试应用。",
} as const satisfies Partial<Record<ModelFetchErrorCode, string>>;

export type LocalizedModelFetchErrorCode =
  keyof typeof MODEL_FETCH_OPERATION_ERROR_MESSAGES;

export class ModelFetchOperationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ModelFetchOperationError";
  }
}
