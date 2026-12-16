import type { RoutingDecision, RoutingRequest } from "./routing.types.js";

/**
 * Provider-independent interface for selecting an LLM provider and model.
 */
export interface RouterInterface {
  selectRoute(request: RoutingRequest): RoutingDecision;
  selectRankedCandidates?(request: RoutingRequest): RoutingDecision[];
}
