# Encrypt data client-side with WebCrypto

Use the Web Cryptography API (`crypto.subtle`) for client-side or end-to-end encryption (E2EE)—establishing shared secrets over untrusted networks using quantum-resistant Key Encapsulation Mechanisms (KEMs) or classical key agreement, and encrypting payloads with Authenticated Encryption with Associated Data (AEAD). Transport-layer post-quantum key exchange is handled by TLS 1.3 between browsers, CDNs, and origin servers rather than WebCrypto; existing symmetric encryption (`'AES-GCM'`, `'ChaCha20-Poly1305'`, `'SHA-256'`)—including the symmetric cipher layer of password-based encryption—is already quantum-resistant and does not require a KEM. For signing and verifying messages or artifacts without encrypting them, see `digital-signatures` (via `npx -y modern-web-guidance@latest retrieve "digital-signatures"`).

An end-to-end envelope encryption flow splits into two phases:

- **One-time recipient setup (Steps 1–2)**: The recipient generates a key pair, persists the `CryptoKeyPair` in IndexedDB for future sessions, and exports the public key (`'raw-public'`) alongside its suite and key ID to share with senders.
- **Per-message encryption (Steps 3–4)**: For each payload, the sender imports the recipient's public key, calls `encapsulateKey()` to generate a fresh one-time shared key and ciphertext capsule, encrypts the payload with a fresh 12-byte IV and authenticated envelope metadata, and sends `{ protectedHeaderBytes, capsuleBytes, iv, ciphertext }` to the recipient.

## 1. Choose a KEM algorithm and generate a recipient key pair

Unlike Diffie-Hellman key agreement (`deriveKey()`), where both parties combine their keys, a Key Encapsulation Mechanism (KEM) uses the recipient's public key to generate both a random shared secret and a ciphertext capsule in a single `encapsulateKey()` call. The recipient recovers the same shared key from the ciphertext capsule using `decapsulateKey()`.

Use **`'MLKEM768-X25519'`** by default: it combines post-quantum ML-KEM (standardized in NIST FIPS 203) with classical `'X25519'` so the shared secret remains secure as long as either algorithm holds. Choose standalone `'ML-KEM-768'` when a policy requires pure FIPS 203 output without a hybrid component, or `'ML-KEM-1024'` paired with 256-bit `'AES-GCM'` and `'SHA-384'`/`'SHA-512'` when a policy mandates CNSA 2.0. (CNSA 2.0 requires those larger symmetric and hash parameters as a uniform compliance profile—128-bit symmetric keys and `'SHA-256'` remain quantum-resistant.)

| Algorithm name | Security level & use case | Public key (`'raw-public'`) | Private seed (`'raw-seed'`) | Ciphertext size |
|---|---|---|---|---|
| **`'MLKEM768-X25519'`** | **Hybrid post-quantum (`'ML-KEM-768'`) + classical (`'X25519'`); recommended default** | 1216 bytes | 32 bytes | 1120 bytes |
| `'ML-KEM-768'` | NIST Category 3 (~192-bit security); standalone post-quantum KEM | 1184 bytes | 64 bytes | 1088 bytes |
| `'ML-KEM-1024'` | NIST Category 5 (~256-bit security); highest security margin | 1568 bytes | 64 bytes | 1568 bytes |

- Pass `'MLKEM768-X25519'`, `'ML-KEM-768'`, or `'ML-KEM-1024'` as the algorithm name (aliases such as `'X-Wing'` or `'X25519MLKEM768'`, as well as `'ML-KEM-512'`, throw `NotSupportedError`).
- Pass `extractable: false` and `['encapsulateKey', 'decapsulateKey']` (or `['encapsulateBits', 'decapsulateBits']`) when generating a KEM key pair. Non-extractable `CryptoKey` and `CryptoKeyPair` objects can be persisted across sessions directly in IndexedDB via structured cloning (`objectStore.put(recipientKeyPair, 'recipient-kem-key')`) without ever exporting the private key bytes:

```javascript
const recipientKeyPair = await crypto.subtle.generateKey(
  'MLKEM768-X25519',
  false,
  ['encapsulateKey', 'decapsulateKey'],
);
```

## 2. Export and import keys

Modern WebCrypto algorithms (`'MLKEM768-X25519'`, `'ML-KEM-768'`, `'ML-KEM-1024'`, and `'ChaCha20-Poly1305'`) **reject the legacy `'raw'` format** in `importKey()` and `exportKey()` with a `NotSupportedError`. Always specify the explicit key format:

- **`'raw-public'`**: Public key bytes (`1216`, `1184`, or `1568` bytes). Pass `['encapsulateKey']` (or `['encapsulateBits']`) when importing a KEM public key.
- **`'raw-seed'`**: Private key seed bytes (`32` bytes for `'MLKEM768-X25519'`; `64` bytes for `'ML-KEM-768'` and `'ML-KEM-1024'`). Pass `['decapsulateKey']` (or `['decapsulateBits']`) when importing a KEM private key (passing `['encapsulateKey', 'decapsulateKey']` to `importKey()` or `getPublicKey()` throws `SyntaxError`). Both `'raw'` and `'raw-private'` throw `NotSupportedError` on KEM private keys. Note that `'MLKEM768-X25519'` only supports `'raw-public'`, `'raw-seed'`, and `'jwk'`—it does **not** support `'spki'` or `'pkcs8'`.
- **`'raw-secret'`**: Symmetric secret key bytes (`'ChaCha20-Poly1305'`, and accepted on `'AES-GCM'` and `'HKDF'`).

Export the recipient's public key with `'raw-public'` so the public key bytes can be serialized (for example, as Base64 via `new Uint8Array(recipientPublicKeyBytes).toBase64()` or hex) and shared with senders:

```javascript
// Export the recipient's public key bytes
const recipientPublicKeyBytes = await crypto.subtle.exportKey(
  'raw-public',
  recipientKeyPair.publicKey,
);

// Import the recipient's public key on the sender (usage must be ['encapsulateKey'])
const importedPublicKey = await crypto.subtle.importKey(
  'raw-public',
  recipientPublicKeyBytes,
  'MLKEM768-X25519',
  true,
  ['encapsulateKey'],
);
```

If you only hold a private `CryptoKey` (even with `extractable: false`) and need its corresponding public `CryptoKey`, call `crypto.subtle.getPublicKey()`:

```javascript
const publicKey = await crypto.subtle.getPublicKey(
  recipientKeyPair.privateKey,
  ['encapsulateKey'],
);
```

## 3. Encapsulate and decapsulate a shared key

`encapsulateKey()` and `decapsulateKey()` import the 32-byte (256-bit) KEM shared secret into a `CryptoKey` using the algorithm specified in `sharedKeyAlgorithm` (with `'raw-secret'` format). Pass `'ChaCha20-Poly1305'` or `'AES-GCM'` directly to produce an AEAD encryption key:

```javascript
// Sender encapsulates a 256-bit AEAD key and produces a ciphertext capsule
const { sharedKey: senderKey, ciphertext: encapsulatedCiphertext } =
  await crypto.subtle.encapsulateKey(
    'MLKEM768-X25519',
    importedPublicKey,
    'ChaCha20-Poly1305', // Or 'AES-GCM'
    false,
    ['encrypt', 'decrypt'],
  );

// Recipient decapsulates the ciphertext capsule to recover the identical AEAD key
const recipientKey = await crypto.subtle.decapsulateKey(
  'MLKEM768-X25519',
  recipientKeyPair.privateKey,
  encapsulatedCiphertext,
  'ChaCha20-Poly1305',
  false,
  ['encrypt', 'decrypt'],
);
```

### Domain separation with `'HKDF'`

To bind the shared key to a specific protocol context (`info` and `salt`) or derive multiple subkeys from a single encapsulation, pass `'HKDF'` as `sharedKeyAlgorithm` with `['deriveKey']` usage, then call `crypto.subtle.deriveKey()`:

```javascript
const { sharedKey: hkdfBaseKey, ciphertext } = await crypto.subtle.encapsulateKey(
  'MLKEM768-X25519',
  importedPublicKey,
  'HKDF',
  false,
  ['deriveKey'],
);

const aeadKey = await crypto.subtle.deriveKey(
  {
    name: 'HKDF',
    hash: 'SHA-384', // Matches CNSA 2.0 and P-384 fallback; existing SHA-256 apps remain PQ-safe
    salt: new Uint8Array(0), // Empty salt expands to HashLen zeros per RFC 5869 §2.2
    info: new TextEncoder().encode('envelope-v1'),
  },
  hkdfBaseKey,
  { name: 'AES-GCM', length: 256 }, // Or 'ChaCha20-Poly1305'
  false,
  ['encrypt', 'decrypt'],
);
```

## 4. Encrypt and decrypt payloads (`'ChaCha20-Poly1305'` and `'AES-GCM'`)

Encrypt payload data with an AEAD algorithm (`'ChaCha20-Poly1305'` or `'AES-GCM'`) using a fresh, cryptographically random **12-byte (96-bit) initialization vector (`iv`)** for every encryption operation. Never reuse an `(iv, key)` pair. Choose `'ChaCha20-Poly1305'` for consistent constant-time performance across devices without dedicated AES hardware acceleration, or `'AES-GCM'` when interoperating with existing WebCrypto, FIPS 140, or CNSA 2.0 deployments.

- **`'ChaCha20-Poly1305'`**: Uses a fixed 256-bit (32-byte) key (`generateKey('ChaCha20-Poly1305', extractable, ['encrypt', 'decrypt'])` takes a string or `{ name: 'ChaCha20-Poly1305' }` with **no `length` property**). The `iv` must be exactly 12 bytes, and the 128-bit Poly1305 authentication tag is appended to the ciphertext.
- **`'AES-GCM'`**: Pass `{ name: 'AES-GCM', length: 256 }` when calling `generateKey()` or `deriveKey()`, and a 12-byte `iv` when calling `encrypt()` and `decrypt()`.
- **`additionalData` (AAD)**: Bind unencrypted metadata (the serialized protected `{ version, suite, keyId }` header, capsule bytes, and any caller metadata such as record ID or recipient ID) to the authentication tag via `additionalData` so tampering with the ciphertext, capsule, or metadata causes `decrypt()` to reject with `OperationError`.

```javascript
/**
 * Encrypts UTF-8 text with an AEAD CryptoKey ('ChaCha20-Poly1305' or 'AES-GCM').
 * @param {CryptoKey} key
 * @param {string} plaintext
 * @param {Uint8Array} [additionalData]
 */
export async function encryptMessage(key, plaintext, additionalData = new Uint8Array(0)) {
  // Always generate a fresh 12-byte (96-bit) IV per message
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: key.algorithm.name,
      iv,
      additionalData,
    },
    key,
    encoded,
  );

  return { iv, ciphertext: new Uint8Array(ciphertextBuffer) };
}

/**
 * Decrypts and authenticates an AEAD payload. Throws OperationError if tampered.
 * @param {CryptoKey} key
 * @param {Uint8Array} iv
 * @param {Uint8Array} ciphertext
 * @param {Uint8Array} [additionalData]
 */
export async function decryptMessage(key, iv, ciphertext, additionalData = new Uint8Array(0)) {
  const plaintextBuffer = await crypto.subtle.decrypt(
    {
      name: key.algorithm.name,
      iv,
      additionalData,
    },
    key,
    ciphertext,
  );

  return new TextDecoder().decode(plaintextBuffer);
}
```

### Authenticate envelope headers and pin suites

Never infer the KEM algorithm from public-key byte length, and never trust an unpinned wire `suite` field:

- **Transmit raw header bytes**: Serialize `{ version, suite, keyId }` as UTF-8 `protectedHeaderBytes` and send those exact bytes alongside the envelope so peers avoid cross-language JSON re-serialization mismatches.
- **Validate against a pinned allowlist**: Parse `protectedHeaderBytes` and verify its `version`, `suite`, and `keyId` against an explicit allowlist and the recipient's pinned key record before decapsulating:

  ```javascript
  // Allowlisted suites; add policy-specific suites (e.g. ML-KEM-1024 + AES-GCM for CNSA 2.0) here.
  export const ENVELOPE_SUITES = new Map([
    ['mlkem768-x25519-hkdf-sha384-chacha20poly1305', { kem: 'MLKEM768-X25519', aead: 'ChaCha20-Poly1305', fmt: 'raw-public' }],
  ]);

  export function parseAndVerifyHeader(protectedHeaderBytes, recipientRecord) {
    let header;
    try { header = JSON.parse(new TextDecoder().decode(protectedHeaderBytes)); }
    catch { throw new DOMException('Malformed envelope header', 'OperationError'); }
    if (header?.version !== 1 || header.suite !== recipientRecord.suite || header.keyId !== recipientRecord.keyId) {
      throw new DOMException('Envelope header does not match pinned recipient key', 'OperationError');
    }
    const cfg = ENVELOPE_SUITES.get(recipientRecord.suite);
    if (!cfg) throw new DOMException(`Unsupported suite: ${recipientRecord.suite}`, 'NotSupportedError');
    return { header, cfg };
  }
  ```

- **Bind exact wire bytes into AAD and HKDF `info`**: Length-prefix the exact transmitted `protectedHeaderBytes` plus `capsuleBytes` and any caller metadata so suite-downgrade or metadata tampering fails authentication:

  ```javascript
  export function encodeEnvelopeAad(protectedHeaderBytes, capsuleBytes, extraAad = new Uint8Array(0)) {
    // 4-byte big-endian length prefixes prevent boundary ambiguity across wire fields.
    const aad = new Uint8Array(8 + protectedHeaderBytes.byteLength + capsuleBytes.byteLength + extraAad.byteLength);
    const view = new DataView(aad.buffer);
    view.setUint32(0, protectedHeaderBytes.byteLength, false);
    aad.set(protectedHeaderBytes, 4);
    const capOffset = 4 + protectedHeaderBytes.byteLength;
    view.setUint32(capOffset, capsuleBytes.byteLength, false);
    aad.set(capsuleBytes, capOffset + 4);
    aad.set(extraAad, capOffset + 4 + capsuleBytes.byteLength);
    return aad;
  }
  ```

## Upgrading existing implementations

When migrating an existing client-side encryption system to post-quantum KEMs:

- **Roll out decrypt-legacy / encrypt-PQ first**: Keep decrypting existing legacy ciphertexts (pinned to each stored key's ID and suite) while switching new key generation and new encryptions to `'MLKEM768-X25519'` (or `'ML-KEM-768'`/`'ML-KEM-1024'`). Retire legacy decryption only after stored payloads are re-encrypted.
- **Account for HNDL ("Harvest Now, Decrypt Later") non-retroactivity**: Re-encrypting stored data protects going forward, but does not protect legacy ciphertexts that were already transmitted publicly or recorded. Rotate any underlying exposed secrets.
- **Do not churn symmetric-only encryption**: Existing symmetric encryption (`'AES-GCM'` 128- or 256-bit, `'ChaCha20-Poly1305'`, `'SHA-256'`)—including the symmetric cipher layer of password-based encryption—is already quantum-resistant and does not need migration unless a compliance profile such as CNSA 2.0 mandates 256-bit AES and `'SHA-384'`/`'SHA-512'`.
- **Keep encryption and signing keys separate**: Generate distinct keys for ML-KEM encapsulation and ML-DSA signing; post-quantum encryption and signing keys cannot be converted or reused across purposes.
- **Skip two-hop classical migrations where possible**: When migrating off legacy 256-bit curves (`'P-256'` or `'X25519'`), move directly to `'MLKEM768-X25519'` rather than migrating through `'P-384'` first; reserve `'P-384'` only for environments that cannot yet deploy post-quantum KEMs.

## Fallback strategies

Baseline status for Web Cryptography: Widely available. It's been Baseline since 2017-09-19.
Supported by: Chrome 37 (Aug 2014), Edge 12 (Jul 2015), Firefox 34 (Dec 2014), and Safari 11 (Sep 2017).

If your Baseline target does not yet support `SubtleCrypto.supports()`, `encapsulateKey()`, or `'ChaCha20-Poly1305'`, detect support using the **static** `SubtleCrypto.supports()` method and select a fallback that matches your threat model:

- **Cross-browser post-quantum / HNDL protection today (vetted JS/WASM fallback)**: Keys and capsules produced with native post-quantum WebCrypto throw `NotSupportedError` in runtimes without native support, while silently falling back to classical encryption drops "Harvest Now, Decrypt Later" (HNDL) protection for long-lived secrets. When cross-browser post-quantum confidentiality is required today, use native WebCrypto as the fast path and **conditionally load** (via dynamic `import()`, code-split so supporting runtimes never download it) a vetted JavaScript/WebAssembly ML-KEM implementation when `SubtleCrypto.supports()` is unavailable or returns `false`—or fail closed rather than silently downgrading.
- **Interim classical WebCrypto stopgap (`'ECDH'` `'P-384'` + `'HKDF'` `'SHA-384'` + 256-bit `'AES-GCM'`)**: When a zero-dependency classical fallback is acceptable during transition, fall back to ephemeral-static `'ECDH'` on `'P-384'` (preferring `'P-384'` over 256-bit curves such as `'P-256'` or `'X25519'` as an interim classical stopgap, though it provides **no** post-quantum protection). Generate an ephemeral `'ECDH'` `'P-384'` key pair for the sender, export the 97-byte uncompressed `'raw'` public key as the capsule, derive 384 bits via `deriveBits({ name: 'ECDH', public: peerPublicKey }, privateKey, 384)`, and pass those bits through `'HKDF'` (`'SHA-384'`) to derive a 256-bit `'AES-GCM'` key.
- **Detect support with `SubtleCrypto.supports()` on the `SubtleCrypto` constructor, not on `crypto.subtle`**: Bare algorithm strings work for `'encapsulateKey'`, `'decapsulateKey'`, `'generateKey'`, `'importKey'`, `'exportKey'`, and `'getPublicKey'`, whereas probing `'deriveKey'`, `'encrypt'`, or `'decrypt'` requires full operation parameters—for `'HKDF'`, pass `{ name: 'HKDF', hash: 'SHA-384', salt: new Uint8Array(0), info: new Uint8Array(0) }` (omitting `salt` or `info` silently returns `false`), and for `'encrypt'`/`'decrypt'` pass an `iv` (such as `{ name: 'ChaCha20-Poly1305', iv: new Uint8Array(12) }`).
- **Key format in the fallback (`'raw'`)**: While runtimes supporting Modern WebCrypto also accept `'raw-public'` on `'ECDH'`, use `'raw'` on classical fallback paths for broader compatibility.

```javascript
// Register the interim classical stopgap (non-PQ) alongside the PQ suite from Section 4:
const ECDH_P384 = { name: 'ECDH', namedCurve: 'P-384' };
ENVELOPE_SUITES.set('ecdh-p384-hkdf-sha384-aes256gcm', {
  aead: { name: 'AES-GCM', length: 256 },
  fmt: 'raw',
});

export function supportsPostQuantumEnvelope() {
  // Full HkdfParams (hash, salt, info) are required or supports('deriveKey', ...) returns false.
  const hkdf = { name: 'HKDF', hash: 'SHA-384', salt: new Uint8Array(0), info: new Uint8Array(0) };
  return (
    typeof globalThis.SubtleCrypto?.supports === 'function' &&
    SubtleCrypto.supports('encapsulateKey', 'MLKEM768-X25519', 'HKDF') &&
    SubtleCrypto.supports('deriveKey', hkdf, 'ChaCha20-Poly1305')
  );
}

export async function generateRecipientKeys(keyId = 'recipient-1') {
  const suite = supportsPostQuantumEnvelope()
    ? 'mlkem768-x25519-hkdf-sha384-chacha20poly1305'
    : 'ecdh-p384-hkdf-sha384-aes256gcm';
  const { kem, fmt } = ENVELOPE_SUITES.get(suite);
  const keyPair = await crypto.subtle.generateKey(
    kem ?? ECDH_P384,
    false,
    kem ? ['encapsulateKey', 'decapsulateKey'] : ['deriveBits'],
  );
  const publicKeyBytes = new Uint8Array(await crypto.subtle.exportKey(fmt, keyPair.publicKey));
  return { version: 1, suite, keyId, keyFormat: fmt, keyPair, publicKeyBytes };
}

async function deriveAeadKey(hkdfKey, aead, info) {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-384', salt: new Uint8Array(0), info },
    hkdfKey,
    aead,
    false,
    ['encrypt', 'decrypt'],
  );
}

async function deriveEcdhAeadKey(privateKey, peerPublicKey, aead, info) {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: peerPublicKey }, privateKey, 384);
  const hkdfKey = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return deriveAeadKey(hkdfKey, aead, info);
}

export async function encapsulateEnvelopeKey(recipientPublic, extraAad = new Uint8Array(0)) {
  const cfg = ENVELOPE_SUITES.get(recipientPublic.suite);
  if (!cfg) throw new DOMException(`Unsupported suite: ${recipientPublic.suite}`, 'NotSupportedError');
  const header = { version: recipientPublic.version ?? 1, suite: recipientPublic.suite, keyId: recipientPublic.keyId };
  const protectedHeaderBytes = new TextEncoder().encode(JSON.stringify(header));
  const pubKey = recipientPublic.publicKey ?? await crypto.subtle.importKey(
    cfg.fmt, recipientPublic.publicKeyBytes, cfg.kem ?? ECDH_P384, true, cfg.kem ? ['encapsulateKey'] : [],
  );

  if (cfg.kem) {
    // Route native KEM output through HKDF so both paths bind header + capsule + AAD consistently.
    const { sharedKey: hkdfKey, ciphertext } = await crypto.subtle.encapsulateKey(
      cfg.kem, pubKey, 'HKDF', false, ['deriveKey'],
    );
    const capsuleBytes = new Uint8Array(ciphertext);
    const aadBytes = encodeEnvelopeAad(protectedHeaderBytes, capsuleBytes, extraAad);
    return {
      header,
      protectedHeaderBytes,
      aadBytes,
      sharedKey: await deriveAeadKey(hkdfKey, cfg.aead, aadBytes),
      capsuleBytes,
    };
  }
  // Classical fallback: ephemeral ECDH P-384 key pair; send 97-byte raw public key as capsule
  const eph = await crypto.subtle.generateKey(ECDH_P384, false, ['deriveBits']);
  const capsuleBytes = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const aadBytes = encodeEnvelopeAad(protectedHeaderBytes, capsuleBytes, extraAad);
  return {
    header,
    protectedHeaderBytes,
    aadBytes,
    sharedKey: await deriveEcdhAeadKey(eph.privateKey, pubKey, cfg.aead, aadBytes),
    capsuleBytes,
  };
}

export async function decapsulateEnvelopeKey(
  recipientRecord,
  protectedHeaderBytes,
  capsuleBytes,
  extraAad = new Uint8Array(0),
) {
  const { cfg } = parseAndVerifyHeader(protectedHeaderBytes, recipientRecord);
  const aadBytes = encodeEnvelopeAad(protectedHeaderBytes, capsuleBytes, extraAad);

  if (cfg.kem) {
    const hkdfKey = await crypto.subtle.decapsulateKey(
      cfg.kem, recipientRecord.keyPair.privateKey, capsuleBytes, 'HKDF', false, ['deriveKey'],
    );
    return { sharedKey: await deriveAeadKey(hkdfKey, cfg.aead, aadBytes), aadBytes };
  }
  const ephPub = await crypto.subtle.importKey('raw', capsuleBytes, ECDH_P384, true, []);
  return {
    sharedKey: await deriveEcdhAeadKey(recipientRecord.keyPair.privateKey, ephPub, cfg.aead, aadBytes),
    aadBytes,
  };
}
```
