const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGNING = { name: "ECDSA", hash: "SHA-256" } as const;
const TOKEN_SECONDS = 3600;
const ANONYMOUS_ROLE = "anonymous";

export interface PublicJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  kid: string;
  alg: string;
  use: "sig";
}

export interface DataApiToken {
  token: string;
  expiresAt: number;
}

interface PrivateJwk extends JsonWebKey {
  kid: string;
}

function readPrivateJwk(): PrivateJwk {
  const raw = process.env.FILTER_GRID_JWT_PRIVATE_KEY;
  if (!raw) {
    throw new Error("FILTER_GRID_JWT_PRIVATE_KEY is not set");
  }
  const jwk = JSON.parse(raw) as PrivateJwk;
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.kid) {
    throw new Error("FILTER_GRID_JWT_PRIVATE_KEY is not a P-256 private JWK");
  }
  if (jwk.kid !== DATA_API_PUBLIC_JWK.kid || jwk.x !== DATA_API_PUBLIC_JWK.x) {
    throw new Error(
      "FILTER_GRID_JWT_PRIVATE_KEY does not match DATA_API_PUBLIC_JWK",
    );
  }
  return jwk;
}

// The public half is committed, so the JWKS route serves it with no secret on the server; the private half signs tokens wherever FILTER_GRID_JWT_PRIVATE_KEY is set.
export const DATA_API_PUBLIC_JWK: PublicJwk = {
  kty: "EC",
  crv: "P-256",
  x: "kz5_ITVIXY60Tv8h4KD6zISrcljCaL3734t7fmL_gDw",
  y: "rs9wd4IMU2_YS8y9IA3ftuu7xazEWb_fH7JTbmtfLWI",
  kid: "f0190441-3dc2-4801-970f-59c1ef8f8a8d",
  alg: "ES256",
  use: "sig",
};

function encodePart(value: object | Uint8Array): string {
  const bytes =
    value instanceof Uint8Array
      ? value
      : new TextEncoder().encode(JSON.stringify(value));
  return Buffer.from(bytes).toString("base64url");
}

interface SigningKey {
  kid: string;
  key: CryptoKey;
}

let keyPromise: Promise<SigningKey> | null = null;

async function importSigningKey(): Promise<SigningKey> {
  const jwk = readPrivateJwk();
  const key = await crypto.subtle.importKey("jwk", jwk, ALGORITHM, false, [
    "sign",
  ]);
  return { kid: jwk.kid, key };
}

export async function signAnonymousToken(
  now: number = Date.now(),
): Promise<DataApiToken> {
  const { kid, key } = await (keyPromise ??= importSigningKey());
  const issuedAt = Math.floor(now / 1000);
  const expiresAt = issuedAt + TOKEN_SECONDS;
  const header = encodePart({ alg: "ES256", typ: "JWT", kid });
  const payload = encodePart({
    role: ANONYMOUS_ROLE,
    sub: ANONYMOUS_ROLE,
    iat: issuedAt,
    exp: expiresAt,
  });
  const signature = await crypto.subtle.sign(
    SIGNING,
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return {
    token: `${header}.${payload}.${encodePart(new Uint8Array(signature))}`,
    expiresAt: expiresAt * 1000,
  };
}
