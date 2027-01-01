// Thin, fully typed REST client for the Rust backend.
//
// The backend is a plain REST service (Axum), not a tRPC/Node server, so there
// is no router to infer types from. Instead the request/response types are
// generated from the Rust models by ts-rs (see `lib/generated/` and the
// backend `cargo test export_bindings`). This client wraps `fetch` and uses
// those generated types end to end, so there is no `any` in the contract.

import type {
  ActiveBean,
  BeanUsageRecord,
  BrewResultRequest,
  BrewingSession,
  CatalogueProduct,
  CoffeeBean,
  CreateBrewingSessionRequest,
  CreateCoffeeBeanRequest,
  CreateGrinderRequest,
  Grinder,
  MethodRecipe,
  PaginatedResponse,
  SessionListItem,
} from '../api/types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

/** Discriminated result wrapper returned by every client call. */
export type ApiResponse<T> = {
  data?: T;
  error?: string;
  details?: string[];
};

/** Query parameters accepted by the list endpoints. */
export interface ListParams {
  page?: number;
  limit?: number;
}

/** Extra filters accepted by the session list endpoint (ticket #146). */
export interface SessionListParams extends ListParams {
  offset?: number;
  beanOrigin?: string;
  roastDateFrom?: string;
  roastDateTo?: string;
  grinderType?: string;
  brewingMethod?: string;
  ratingMin?: number;
  beanId?: string;
  /** ISO instant; brews at or after it. */
  brewedFrom?: string;
  /** ISO instant; brews strictly before it. */
  brewedBefore?: string;
  inProgress?: boolean;
  /** Free-text search across bean name, origin, grinder brand, tasting notes. */
  q?: string;
}

function buildQuery(params?: Record<string, string | number | boolean | undefined>): string {
  /* v8 ignore start -- coverage: defensive guard. Every caller (the `list`
     methods) passes an explicit object, so `buildQuery()` with no argument is
     unreachable through the public client; the guard only protects a future
     caller. */
  if (!params) {
    return '';
  }
  /* v8 ignore stop */
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

/**
 * Perform a typed request against the backend. The caller declares the success
 * payload type `T`; errors are surfaced through the `error`/`details` fields
 * rather than thrown.
 */
export async function apiFetch<T>(
  endpoint: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  try {
    const url = `${API_BASE_URL}${endpoint}`;
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
    });

    if (!response.ok) {
      const rawBody: unknown = await response.json().catch(() => undefined);
      const isPlainObject = (v: unknown): v is Record<string, unknown> =>
        typeof v === 'object' && v !== null && !Array.isArray(v);
      const hasValidError =
        isPlainObject(rawBody) && typeof rawBody['error'] === 'string';
      // null details counts as absent (valid); only a non-null non-array or an
      // array with non-string elements is a malformed envelope.
      const rawDetails = isPlainObject(rawBody) ? rawBody['details'] : undefined;
      const detailsPresent = rawDetails !== undefined && rawDetails !== null;
      const hasValidDetails =
        detailsPresent &&
        Array.isArray(rawDetails) &&
        (rawDetails as unknown[]).every((d) => typeof d === 'string');
      // If details are present but malformed, reject the entire envelope.
      const envelopeValid = hasValidError && (!detailsPresent || hasValidDetails);
      const errorString = envelopeValid
        ? (rawBody as Record<string, unknown>)['error'] as string
        : `HTTP ${response.status}: ${response.statusText}`;
      const details = envelopeValid && hasValidDetails
        ? (rawDetails as string[])
        : undefined;
      return { error: errorString, details };
    }

    // 204 No Content (e.g. DELETE) has no body to parse.
    if (response.status === 204) {
      return { data: undefined };
    }

    // The response types are generated from the Rust models by ts-rs. This is
    // therefore an explicit compile-time trust boundary, not runtime schema
    // validation: a generic object/null check cannot prove a value is T, while
    // duplicating every Rust response schema here would create a second contract
    // that can drift. Invalid JSON still rejects response.json() and is converted
    // by the outer catch into the client's resolve-never-reject error shape.
    const data = (await response.json()) as T;
    return { data };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/** Typed client grouped by resource. Mirrors the backend REST routes. */
export const coffeeBrewerClient = {
  methods: {
    list: () => apiFetch<MethodRecipe[]>('/methods'),
  },

  catalogue: {
    find: (barcode: string) => apiFetch<CatalogueProduct>(`/catalogue/${barcode}`),
  },

  beans: {
    list: (params?: ListParams) =>
      apiFetch<PaginatedResponse<CoffeeBean>>(
        `/beans${buildQuery({ page: params?.page, limit: params?.limit })}`
      ),

    get: (id: string) => apiFetch<CoffeeBean>(`/beans/${id}`),

    create: (data: CreateCoffeeBeanRequest) =>
      apiFetch<CoffeeBean>('/beans', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: CreateCoffeeBeanRequest) =>
      apiFetch<CoffeeBean>(`/beans/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      apiFetch<void>(`/beans/${id}`, {
        method: 'DELETE',
      }),

    getActive: () => apiFetch<ActiveBean[]>('/beans/active'),

    getUsage: (id: string) => apiFetch<BeanUsageRecord[]>(`/beans/${id}/usage`),
  },

  grinders: {
    list: (params?: ListParams) =>
      apiFetch<PaginatedResponse<Grinder>>(
        `/grinders${buildQuery({ page: params?.page, limit: params?.limit })}`
      ),

    get: (id: string) => apiFetch<Grinder>(`/grinders/${id}`),

    create: (data: CreateGrinderRequest) =>
      apiFetch<Grinder>('/grinders', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: CreateGrinderRequest) =>
      apiFetch<Grinder>(`/grinders/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      apiFetch<void>(`/grinders/${id}`, {
        method: 'DELETE',
      }),
  },

  sessions: {
    list: (params?: SessionListParams) =>
      apiFetch<PaginatedResponse<SessionListItem>>(
        `/sessions${buildQuery({
          page: params?.page,
          limit: params?.limit,
          offset: params?.offset,
          beanOrigin: params?.beanOrigin,
          roastDateFrom: params?.roastDateFrom,
          roastDateTo: params?.roastDateTo,
          grinderType: params?.grinderType,
          brewingMethod: params?.brewingMethod,
          ratingMin: params?.ratingMin,
          beanId: params?.beanId,
          brewedFrom: params?.brewedFrom,
          brewedBefore: params?.brewedBefore,
          inProgress: params?.inProgress,
          q: params?.q,
        })}`
      ),

    create: (data: CreateBrewingSessionRequest) =>
      apiFetch<BrewingSession>('/sessions', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    /** Record or revise the result of a brew; closes it if it was in progress. */
    recordResult: (id: string, data: BrewResultRequest) =>
      apiFetch<BrewingSession>(`/sessions/${id}/result`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    /** Remove a brew and return its coffee to the bean. */
    delete: (id: string) =>
      apiFetch<void>(`/sessions/${id}`, {
        method: 'DELETE',
      }),

    duplicate: (id: string) =>
      apiFetch<BrewingSession>(`/sessions/${id}/duplicate`, {
        method: 'POST',
      }),
  },
};
