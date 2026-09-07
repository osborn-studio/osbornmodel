import { FINANCE_LAB_MODELS } from '@/lib/runs/finance-lab-routing';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
export type UsageEventKind = "page_view" | "feature_request";

export interface UsageEventInput {
  event_kind: UsageEventKind;
  route: string;
  http_method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  resource_type: string;
  resource_id: string;
}

const ROUTE_RE = /^\/[A-Za-z0-9._/-]*$/;
const PUBLIC_PAGES = ["/login", "/register", "/recover", "/reset", "/pending", "/auth/callback"];
const EXCLUDED_API_PREFIXES = ["/api/auth/", "/api/admin/", "/api/activity"];
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function assertRoute(route: string): string {
  if (!route || route.length > 240 || !ROUTE_RE.test(route)) throw new Error("INVALID_ACTIVITY_ROUTE");
  return route;
}

export function isTrackablePage(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname.startsWith("/api/")) return false;
  return !PUBLIC_PAGES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function normalizePageView(pathname: string): UsageEventInput {
  const route = assertRoute(pathname);
  if (!isTrackablePage(route)) throw new Error("INVALID_ACTIVITY_ROUTE");
  return {
    event_kind: "page_view",
    route,
    http_method: "GET",
    resource_type: "page",
    resource_id: route === "/" ? "home" : route.slice(1, 121),
  };
}

/** Skill navigation is separate from generic pathname views; never retain query strings or inputs. */
export function normalizeFinanceLabPageView(route: unknown, skillId: unknown): UsageEventInput {
  if (route !== '/finance/lab' || typeof skillId !== 'string' || !LAB_SKILLS.some(skill => skill.id === skillId)) throw new Error('INVALID_ACTIVITY_ROUTE');
  return { event_kind: 'page_view', route, http_method: 'GET', resource_type: 'skill', resource_id: skillId };
}

export function classifyFeatureRequest(method: string, pathname: string, query?: URLSearchParams): UsageEventInput | null {
  // This candidate records a verified successful use in its authorized handler.
  // Do not double-count the proxy's best-effort pre-handler request event.
  if (pathname === '/api/finance/earnings-quality') return null;
  const normalizedMethod = method.toUpperCase();
  if (!WRITE_METHODS.has(normalizedMethod)) return null;
  if (!pathname.startsWith("/api/") || EXCLUDED_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null;
  const route = assertRoute(pathname);
  const candidate = query?.getAll('skillId').length === 1 ? FINANCE_LAB_MODELS.find(model => model.skillId === query.get('skillId')) : undefined;
  if (candidate && route === `/api/finance/lab/${candidate.kind === 'research' ? 'research' : 'calculations'}`) {
    return { event_kind: 'feature_request', route, http_method: normalizedMethod as UsageEventInput['http_method'], resource_type: 'skill', resource_id: candidate.skillId };
  }
  const parts = route.split("/").filter(Boolean);
  const area = parts[1] ?? "unknown";
  if (area === "models" && parts[2]) {
    return {
      event_kind: "feature_request",
      route,
      http_method: normalizedMethod as UsageEventInput["http_method"],
      resource_type: "model",
      resource_id: parts[2],
    };
  }
  const resourceType = area === "research" || area === "diligence" ? "research" : area === "dcf" ? "model" : "tool";
  return {
    event_kind: "feature_request",
    route,
    http_method: normalizedMethod as UsageEventInput["http_method"],
    resource_type: resourceType,
    resource_id: area,
  };
}

export async function recordUsageEventWith(client: any, userId: string, event: UsageEventInput): Promise<void> {
  const { error } = await client.from("usage_events").insert({ user_id: userId, ...event });
  if (error) throw new Error("USAGE_EVENT_WRITE_FAILED");
}
