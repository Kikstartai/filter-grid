"use client";

import { PostgrestClient } from "@supabase/postgrest-js";

import type { PostgrestClient as GridPostgrestClient } from "@kikstart/filter-grid-postgrest";

const TOKEN_ROUTE = "/api/data-token";
const REFRESH_BEFORE_MS = 60_000;

interface TokenAnswer {
  token: string;
  expiresAt: number;
}

async function requestToken(): Promise<TokenAnswer> {
  const response = await fetch(TOKEN_ROUTE, { method: "POST" });
  if (!response.ok) {
    throw new Error(`the token route answered ${response.status}`);
  }
  return (await response.json()) as TokenAnswer;
}

// Every request carries a fresh anonymous token from the demo's own route, asked for once and again shortly before it expires.
type Fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function createTokenFetch(): Fetch {
  let pending: Promise<TokenAnswer> | null = null;
  const fetchToken = () => {
    const request = requestToken();
    pending = request;
    request.catch(() => {
      if (pending === request) {
        pending = null;
      }
    });
    return request;
  };
  const readToken = async () => {
    const request = pending ?? fetchToken();
    const answer = await request;
    if (answer.expiresAt - Date.now() > REFRESH_BEFORE_MS) {
      return answer.token;
    }
    if (pending === request) {
      fetchToken();
    }
    return (await (pending ?? fetchToken())).token;
  };
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${await readToken()}`);
    return fetch(input, { ...init, headers });
  };
}

export function createBrowserDataApiClient(): GridPostgrestClient {
  const url = process.env.NEXT_PUBLIC_FILTER_GRID_DATA_API_URL;
  if (!url) {
    throw new Error("NEXT_PUBLIC_FILTER_GRID_DATA_API_URL is not set");
  }
  // Bun's types add preconnect to the global fetch, which a wrapper has no use for in a browser.
  return new PostgrestClient(url, {
    fetch: createTokenFetch() as typeof fetch,
  });
}
