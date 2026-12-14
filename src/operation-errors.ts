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
    "模型列表或筛选策略已变化，请重新预览后再确认应用。",
  [MODEL_FETCH_ERROR_CODES.removalsMismatch]:
    "待删除模型与确认列表不一致，已取消写入。请重新预览。",
  [MODEL_FETCH_ERROR_CODES.providerChanged]:
    "Provider 配置在确认后发生变化，已取消写入。请重新预览。",
  [MODEL_FETCH_ERROR_CODES.strategyChanged]:
    "Provider 筛选策略在确认后发生变化，已取消写入。请重新预览。",
  [MODEL_FETCH_ERROR_CODES.referencesChanged]:
    "模型引用在确认后发生变化，已取消写入。请重新预览。",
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
