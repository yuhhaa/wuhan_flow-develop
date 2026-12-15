/** A calculation belongs to one committed query and its versioned inputs. */
export interface EnvironmentContext {
  datasetId: string;
  datasetVersion: string;
  queryId: string;
  policyVersion: string;
  regionVersion: string;
  filterKey: string;
}

export function sameEnvironmentContext(
  result: EnvironmentContext | null,
  current: EnvironmentContext | null,
): boolean {
  return !!result && !!current &&
    result.datasetId === current.datasetId &&
    result.datasetVersion === current.datasetVersion &&
    result.queryId === current.queryId &&
    result.policyVersion === current.policyVersion &&
    result.regionVersion === current.regionVersion &&
    result.filterKey === current.filterKey;
}
