"use client";

import { useState } from "react";

import { PostgrestClient } from "@supabase/postgrest-js";

import type { PostgrestClient as GridPostgrestClient } from "@/lib/grid-postgrest";

import { readDataApiUrl } from "./data-api";
import type { DataApiToken } from "./data-api-token";

const TOKEN_ROUTE = "/api/data-token";
const REFRESH_BEFORE_MS = 60_000;

let pending: Promise<DataApiToken> | null = null;

async function requestToken(): Promise<DataApiToken> {
  const response = await fetch(TOKEN_ROUTE, { method: "POST" });
  if (!response.ok) {
    throw new Error(`the token route answered ${response.status}`);
  }
  return (await response.json()) as DataApiToken;
}

function startFetch(): Promise<DataApiToken> {
  const request = requestToken();
  request.catch(() => {
    if (pending === request) {
      pending = null;
    }
  });
  return request;
}

async function readToken(): Promise<string> {
  const current = (pending ??= startFetch());
  const answer = await current;
  if (answer.expiresAt - Date.now() > REFRESH_BEFORE_MS) {
    return answer.token;
  }
  if (pending === current) {
    pending = null;
  }
  return (await (pending ??= startFetch())).token;
}

async function fetchWithToken(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${await readToken()}`);
  return fetch(input, { ...init, headers });
}

export function createBrowserDataApiClient(): GridPostgrestClient {
  const url = readDataApiUrl();
  // A client component also renders on the server, where the token route has no origin to resolve against.
  if (typeof window !== "undefined") {
    pending ??= startFetch();
  }
  // Bun's types add preconnect to the global fetch, which a wrapper has no use for in a browser.
  return new PostgrestClient(url, { fetch: fetchWithToken as typeof fetch });
}

export function useDataApi(): GridPostgrestClient {
  const [dataApi] = useState(createBrowserDataApiClient);
  return dataApi;
}
