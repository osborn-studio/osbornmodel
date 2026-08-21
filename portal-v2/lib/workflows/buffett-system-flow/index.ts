/**
 * WP-2B：investment.buffett-system-flow 纯确定性内核（公开出口）。
 *
 * Buffett Flow 是 workflow，不是 ModelDefinition：永不注册进 engine model registry，
 * 不改动任何数值引擎代码。本模块仅聚合类型与纯 reducer。
 */
export * from "./definition";
export * from "./evidence";
export * from "./gates";
export * from "./reducer";
