import { healthResponseSchema, type HealthResponse } from '@librarypilot/shared';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export async function fetchApiHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE}/health`, {
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  const json: unknown = await response.json();
  return healthResponseSchema.parse(json);
}
