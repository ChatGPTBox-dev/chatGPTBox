# Sign and verify data with WebCrypto

Use the Web Cryptography API (`crypto.subtle`) to sign and verify messages, tokens, or artifacts in the browser using quantum-resistant (ML-DSA) or classical (`'ECDSA'`, `'Ed25519'`) asymmetric keys when verifiers must validate authenticity without holding a shared secret. For same-party tokens or signed session cookies, use opaque random session IDs or server-side symmetric `'HMAC'` (`'SHA-256'`) instead—symmetric MACs are already quantum-resistant and compact, whereas ML-DSA signatures (2.4–4.6 KB raw; ~3.2–6.2 KB Base64url-encoded—4.4 KB for `'ML-DSA-65'` alone) approach or exceed RFC 6265's 4,096-byte cookie limit. For establishing shared secrets and encrypting confidential payloads, see `client-side-encryption` (via `npx -y modern-web-guidance@latest retrieve "client-side-encryption"`).

## 1. Choose an algorithm and generate a key pair

ML-DSA (Module-Lattice-Based Digital Signature Algorithm, standardized in NIST FIPS 204) provides post-quantum lattice-based digital signatures resistant to attacks by both classical and quantum computers.

Use **`'ML-DSA-65'`** by default for general-purpose signing. Choose `'ML-DSA-44'` when you need smaller public keys and signatures over bandwidth-constrained channels and 128-bit security is sufficient, or `'ML-DSA-87'` when a security policy requires NIST Category 5 (CNSA 2.0) compliance.

| Algorithm name | Security level & use case | Public key (`'raw-public'`) | Signature size |
|---|---|---|---|
| `'ML-DSA-44'` | NIST Category 2 (~128-bit security); smallest keys and signatures | 1312 bytes | 2420 bytes |
| **`'ML-DSA-65'`** | **NIST Category 3 (~192-bit security); recommended default** | 1952 bytes | 3309 bytes |
| `'ML-DSA-87'` | NIST Category 5 (~256-bit security); highest security margin | 2592 bytes | 4627 bytes |

- Pass `'ML-DSA-44'`, `'ML-DSA-65'`, or `'ML-DSA-87'` as the algorithm name (pre-standardization names such as `'Dilithium'` or `'CRYSTALS-Dilithium'` throw `NotSupportedError`). WebCrypto does not define composite hybrid signature algorithms (use `SubtleCrypto.supports()` to check availability for other draft algorithms such as SLH-DSA / FIPS 205). For general web applications, deploy standalone ML-DSA directly rather than blocking on composite hybrid signatures unless a regional regulatory profile (such as BSI or ANSSI) requires dual-signing.
- ML-DSA takes no `hash` parameter (unlike `'ECDSA'`, which requires a `hash` parameter, such as `{ name: 'ECDSA', hash: 'SHA-384' }` for `'P-384'`, on `sign()` and `verify()`).
- Pass `['sign', 'verify']` when generating a key pair with `generateKey()`:

```javascript
const signerKeyPair = await crypto.subtle.generateKey(
  'ML-DSA-65',
  false,
  ['sign', 'verify'],
);
```

## 2. Export and import keys

`'ML-DSA-44'`, `'ML-DSA-65'`, and `'ML-DSA-87'` **reject the legacy `'raw'` format** in `importKey()` and `exportKey()` with a `NotSupportedError`. Always export or import keys using an explicit format:

- **`'raw-public'`**: Public key bytes (`1312`, `1952`, or `2592` bytes). Pass `['verify']` as the key usage when importing a public key.
- **`'raw-seed'`**: 32-byte private key seed for all three ML-DSA algorithms. Both `'raw'` and `'raw-private'` throw `NotSupportedError` on ML-DSA—store or transmit private keys using `'raw-seed'`, `'pkcs8'` (54 bytes), or `'jwk'` (`kty: 'AKP'`). Pass `['sign']` as the key usage when importing a private key (passing `['sign', 'verify']` to `importKey()` throws `SyntaxError`).
- **`'spki'`, `'pkcs8'`, and `'jwk'`**: Supported for all three ML-DSA algorithms.

Always export the verification public key with `'raw-public'` so the public key bytes can be serialized or shared with verifiers:

```javascript
// Export the public key bytes on the signer
const publicKeyBytes = await crypto.subtle.exportKey(
  'raw-public',
  signerKeyPair.publicKey,
);

// Import the public key bytes on the verifier (usage must be ['verify'] only)
const verifierPublicKey = await crypto.subtle.importKey(
  'raw-public',
  publicKeyBytes,
  'ML-DSA-65',
  true,
  ['verify'],
);
```

If you only hold a private signing `CryptoKey` (even with `extractable: false`) and need its corresponding public `CryptoKey`, call `crypto.subtle.getPublicKey()` with `['verify']`:

```javascript
const publicKey = await crypto.subtle.getPublicKey(
  signerKeyPair.privateKey,
  ['verify'],
);
```

## 3. Sign and verify payloads

Call `crypto.subtle.sign()` with the private key to produce a signature, and `crypto.subtle.verify()` with the public key to check it:

```javascript
const payloadBytes = new TextEncoder().encode(
  '{"artifact":"release-v2.4.0.tar.gz","sha256":"9f86d08..."}',
);

const signatureBuffer = await crypto.subtle.sign(
  'ML-DSA-65',
  signerKeyPair.privateKey,
  payloadBytes,
);

const isValid = await crypto.subtle.verify(
  'ML-DSA-65',
  verifierPublicKey,
  signatureBuffer,
  payloadBytes,
);
```

### Domain separation with `ContextParams`

To prevent a signature created for one purpose from being replayed in another part of your application or protocol that shares the same key pair, bind the signature to a domain-separation `context`.

Instead of a bare algorithm name string, pass a `ContextParams` dictionary (`{ name, context }`) to `sign()` and `verify()`, where `context` is a `BufferSource` (`Uint8Array` or `ArrayBuffer`):

```javascript
const contextBytes = new TextEncoder().encode('release-manifest-v1');

const signatureBuffer = await crypto.subtle.sign(
  {
    name: 'ML-DSA-65',
    context: contextBytes,
  },
  signerKeyPair.privateKey,
  payloadBytes,
);

const isValid = await crypto.subtle.verify(
  {
    name: 'ML-DSA-65',
    context: contextBytes,
  },
  verifierPublicKey,
  signatureBuffer,
  payloadBytes,
);
```

- **255-byte limit**: `context` accepts `0` to `255` bytes (omitting `context` is equivalent to passing an empty `new Uint8Array(0)`). Passing more than `255` bytes rejects with `OperationError`. Keep `context` for short, fixed application/protocol labels—never serialize variable-length headers or key IDs into `context`.
- **JOSE / COSE interoperability (RFC 9964)**: When emitting or verifying standard JWS or COSE ML-DSA signatures, omit `context` (or pass `new Uint8Array(0)`), because RFC 9964 mandates an empty FIPS 204 `ctx` and authenticates all metadata in the signed protected header.
- **Exact match required**: `crypto.subtle.verify()` returns `true` only when the verifier passes the exact same `context` bytes used during `crypto.subtle.sign()`.

### Authenticate envelope metadata and pin keys

Never infer the signature algorithm from public-key byte length, and never trust an unpinned wire `suite` or `alg` header:

- **Transmit raw header bytes**: Serialize `{ version, suite, keyId }` as UTF-8 `protectedHeaderBytes` and send those exact bytes alongside the signature so peers avoid cross-language JSON re-serialization mismatches.
- **Pin verification to the trusted key**: Parse `protectedHeaderBytes` and look up `header.keyId` in the verifier's trust store, verifying `header.suite` matches the pinned suite and allowlist:

  ```javascript
  // Allowlisted suites; add policy-specific suites (e.g. ML-DSA-87 for CNSA 2.0) here.
  export const SIGNATURE_SUITES = new Map([['ml-dsa-65', { mlDsa: 'ML-DSA-65', fmt: 'raw-public' }]]);

  export function resolvePinnedKey(trustedKeys, protectedHeaderBytes) {
    let header;
    try { header = JSON.parse(new TextDecoder().decode(protectedHeaderBytes)); } catch { return null; }
    const trusted = header?.version === 1 ? trustedKeys.get(header.keyId) : undefined;
    const cfg = trusted && trusted.suite === header.suite ? SIGNATURE_SUITES.get(trusted.suite) : undefined;
    return cfg ? { header, trusted, cfg } : null;
  }
  ```

- **Sign exact length-prefixed header bytes with the payload**: Prepend a 4-byte big-endian length prefix to `protectedHeaderBytes` before `payloadBytes` (avoiding FIPS 204's 255-byte `context` cap and boundary ambiguity):

  ```javascript
  export function encodeSigningInput(protectedHeaderBytes, payloadBytes) {
    const input = new Uint8Array(4 + protectedHeaderBytes.byteLength + payloadBytes.byteLength);
    new DataView(input.buffer).setUint32(0, protectedHeaderBytes.byteLength, false);
    input.set(protectedHeaderBytes, 4);
    input.set(payloadBytes, 4 + protectedHeaderBytes.byteLength);
    return input;
  }
  ```

## Upgrading existing implementations

When migrating an existing asymmetric signing system to ML-DSA:

- **Pin algorithms to keys during dual-verify**: Map each trusted `keyId` in the verifier's trust store to its expected algorithm/suite—never trust a caller-supplied `alg` or `suite` header to choose the verification algorithm—while transitioning signers to ML-DSA.
- **Retire legacy trust anchors promptly**: Retaining legacy 256-bit (`'P-256'` or `'Ed25519'`) signing keys in a verifier's trust store lets an attacker who compromises a legacy key forge valid signatures until those trust anchors are rotated out and removed.
- **Keep signing and encryption keys separate**: Generate distinct keys for ML-DSA signing and ML-KEM encapsulation; post-quantum signing and encryption keys cannot be converted or reused across purposes.
- **Skip two-hop classical migrations where possible**: Move directly from legacy 256-bit curves to ML-DSA where your deployment supports it rather than doing an intermediate `'P-384'` migration; reserve `'P-384'` for environments that cannot yet deploy ML-DSA.

## Fallback strategies

Baseline status for Web Cryptography: Widely available. It's been Baseline since 2017-09-19.
Supported by: Chrome 37 (Aug 2014), Edge 12 (Jul 2015), Firefox 34 (Dec 2014), and Safari 11 (Sep 2017).

If your Baseline target does not yet support `SubtleCrypto.supports()` or ML-DSA, detect support using the **static** `SubtleCrypto.supports()` method and select a fallback that matches your interoperability and security requirements:

- **Cross-browser post-quantum signing and verification today (vetted JS/WASM fallback)**: ML-DSA keys and signatures throw `NotSupportedError` in runtimes without native support. When cross-browser post-quantum verification is required today, use native WebCrypto as the fast path and **conditionally load** (via dynamic `import()`, code-split so supporting runtimes never download it) a vetted JavaScript/WebAssembly ML-DSA implementation when `SubtleCrypto.supports()` is unavailable or returns `false`.
- **Interim classical WebCrypto stopgap (`'ECDSA'` with `'P-384'` and `'SHA-384'`)**: When a zero-dependency classical fallback is acceptable during transition, fall back to `'ECDSA'` on `'P-384'` with `'SHA-384'` (preferring `'P-384'` over 256-bit curves such as `'P-256'` or `'Ed25519'` as an interim classical stopgap, though it provides **no** post-quantum protection). WebCrypto `'ECDSA'` produces 96-byte raw `r || s` (IEEE P1363) signatures and 97-byte uncompressed `'raw'` public keys.
- **Domain separation in the fallback**: Classical `'ECDSA'` silently ignores `context` in `EcdsaParams` (WebIDL drops unknown dictionary properties). Prepend a 1-byte length-prefixed `context` (0–255 bytes) ahead of the signing input in the fallback path so domain separation behaves identically across suites.
- **Detect support with `SubtleCrypto.supports()` on the `SubtleCrypto` constructor, not on `crypto.subtle`**: Probe `'sign'`, `'verify'`, `'generateKey'`, `'importKey'`, `'exportKey'`, or `'getPublicKey'` (or pass a `ContextParams` dictionary such as `SubtleCrypto.supports('sign', { name: 'ML-DSA-65', context })`).
- **Key format in the fallback (`'raw'`)**: While runtimes supporting Modern WebCrypto also accept `'raw-public'` on `'ECDSA'`, use `'raw'` on classical fallback paths for broader compatibility.

```javascript
// Register the interim classical stopgap (non-PQ) alongside ML-DSA from Section 3:
const ECDSA_P384 = { name: 'ECDSA', namedCurve: 'P-384' };
SIGNATURE_SUITES.set('ecdsa-p384-sha384', { hash: 'SHA-384', fmt: 'raw' });

function frameFallbackInput(signingInput, contextBytes) {
  if (contextBytes.byteLength > 255) {
    throw new DOMException('Context must not exceed 255 bytes', 'OperationError');
  }
  const framed = new Uint8Array(1 + contextBytes.byteLength + signingInput.byteLength);
  framed[0] = contextBytes.byteLength;
  framed.set(contextBytes, 1);
  framed.set(signingInput, 1 + contextBytes.byteLength);
  return framed;
}

export function supportsPostQuantumSignatures() {
  return typeof globalThis.SubtleCrypto?.supports === 'function' && SubtleCrypto.supports('sign', 'ML-DSA-65');
}

export async function generateSigningKeyPair(keyId = 'signer-1') {
  const suite = supportsPostQuantumSignatures() ? 'ml-dsa-65' : 'ecdsa-p384-sha384';
  const { mlDsa, fmt } = SIGNATURE_SUITES.get(suite);
  const keyPair = await crypto.subtle.generateKey(mlDsa ?? ECDSA_P384, false, ['sign', 'verify']);
  const publicKeyBytes = new Uint8Array(await crypto.subtle.exportKey(fmt, keyPair.publicKey));
  return { version: 1, suite, keyId, keyFormat: fmt, keyPair, publicKeyBytes };
}

export async function signPayload(signerRecord, payloadBytes, contextBytes = new Uint8Array(0)) {
  const cfg = SIGNATURE_SUITES.get(signerRecord.suite);
  if (!cfg) throw new DOMException(`Unsupported suite: ${signerRecord.suite}`, 'NotSupportedError');
  const header = { version: signerRecord.version ?? 1, suite: signerRecord.suite, keyId: signerRecord.keyId };
  const protectedHeaderBytes = new TextEncoder().encode(JSON.stringify(header));
  const signingInput = encodeSigningInput(protectedHeaderBytes, payloadBytes);
  const sig = cfg.mlDsa
    ? await crypto.subtle.sign({ name: cfg.mlDsa, context: contextBytes }, signerRecord.keyPair.privateKey, signingInput)
    : await crypto.subtle.sign(
        { name: 'ECDSA', hash: cfg.hash },
        signerRecord.keyPair.privateKey,
        frameFallbackInput(signingInput, contextBytes),
      );
  return { header, protectedHeaderBytes, signatureBytes: new Uint8Array(sig) };
}

export async function verifyPayload(
  trustedKeys, // Map<keyId, { suite, publicKeyBytes | publicKey }>
  envelope,    // { protectedHeaderBytes, signatureBytes }
  payloadBytes,
  contextBytes = new Uint8Array(0),
) {
  const { protectedHeaderBytes, signatureBytes } = envelope ?? {};
  const pinned = protectedHeaderBytes && signatureBytes ? resolvePinnedKey(trustedKeys, protectedHeaderBytes) : null;
  if (!pinned) return false;

  const { trusted, cfg } = pinned;
  const signingInput = encodeSigningInput(protectedHeaderBytes, payloadBytes);
  const publicKey = trusted.publicKey ?? await crypto.subtle.importKey(
    cfg.fmt, trusted.publicKeyBytes, cfg.mlDsa ?? ECDSA_P384, true, ['verify'],
  );
  return cfg.mlDsa
    ? crypto.subtle.verify({ name: cfg.mlDsa, context: contextBytes }, publicKey, signatureBytes, signingInput)
    : crypto.subtle.verify(
        { name: 'ECDSA', hash: cfg.hash },
        publicKey,
        signatureBytes,
        frameFallbackInput(signingInput, contextBytes),
      );
}
```
